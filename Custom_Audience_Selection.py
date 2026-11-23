import collections.abc
import logging
import re
from datetime import datetime, date, timedelta
from pathlib import Path
from typing import Dict, Any, List, Tuple, Optional

import pyspark.sql.functions as F
from pyspark.sql import DataFrame as SparkDataFrame

from hyperflow.core.definitions import context
from persoflow.libs.utils.IO_HELPER import ioobjectadvanced
from persoflow.libs.utils.helpers import get_corpDMZ_server_config, sftpFileTransfer
from persoflow.settings import get_variable

# Configure logging
logger = logging.getLogger(__name__)


class AudienceValidationError(ValueError):
    """Audience request failed pre-flight validation; no output files are generated."""


def _log_pipeline_step(
    audience_name: str,
    step: str,
    detail: str,
    *,
    level: int = logging.INFO,
) -> None:
    logger.log(level, "Custom audience | audience=%s | step=%s | %s", audience_name, step, detail)


def _summarize_params_for_log(params: Dict[str, Any]) -> Dict[str, Any]:
    """Compact, log-safe snapshot of resolved audience parameters."""
    filter_keys = (
        "vendor", "unified_vendor_name", "brand", "department", "dept",
        "sku_list", "skus", "corp_department_ids", "primary_category", "category",
        "division", "class_name", "class_num", "has_eco_id", "eco_id_values",
        "product_category", "vertical_market", "industry",
    )
    summary: Dict[str, Any] = {
        "audience_type": params.get("audience_type"),
        "channel": params.get("channel"),
        "buyer_strategy": params.get("buyer_strategy"),
        "lookback_months": params.get("lookback_months"),
        "lapsed_inner_months": params.get("lapsed_inner_months"),
        "lapsed_outer_months": params.get("lapsed_outer_months"),
    }
    filters = {key: params[key] for key in filter_keys if params.get(key) is not None}
    if params.get("brand_exclude"):
        filters["brand_exclude"] = params["brand_exclude"]
    if filters:
        summary["filters"] = filters
    if params.get("sku_list"):
        sku_count = len(_as_list(params["sku_list"]))
        summary["sku_count"] = sku_count
    if params.get("master_customer_list"):
        summary["master_customer_count"] = len(_as_list(params["master_customer_list"]))
    return summary


def _get_context_config(*keys: str, required: bool = False) -> Any:
    """
    Read nested values from context.config.

    Uses the same bracket access as prediction_SA.py / prediction_DOTCOM.py, with
    Hyperflow Config.get() fallback when bracket indexing is unavailable.
    """
    if not keys:
        return context.config
    if context.config is None:
        if required:
            raise ValueError("context.config is None")
        return None
    try:
        node = context.config
        for key in keys:
            node = node[key]
        return node
    except (KeyError, TypeError, AttributeError):
        pass
    get_fn = getattr(context.config, "get", None)
    if callable(get_fn):
        try:
            value = get_fn(*keys, default=None)
            if value is not None:
                return value
        except TypeError:
            pass
    node: Any = context.config.to_dict() if hasattr(context.config, "to_dict") else context.config
    for key in keys:
        if not isinstance(node, collections.abc.Mapping):
            node = None
            break
        node = node.get(key)
    if node is None and required:
        raise ValueError(f"context.config missing: {'.'.join(keys)}")
    return node


def _get_prediction_data_fetch_query(config_root: str, query_name: str) -> str:
    """SQL from context.config[root].data_fetch_query (prediction_SA / prediction_DOTCOM pattern)."""
    query = _get_context_config(config_root, "data_fetch_query", query_name)
    if not query or not str(query).strip():
        logger.warning(
            "SQL not found at context.config[%s][data_fetch_query][%s]",
            config_root,
            query_name,
        )
        return ""
    return _qualify_edh_sql(str(query).rstrip().rstrip(";").strip())


def _get_bubu_email_list_query(*, hashed: bool = False) -> str:
    """
    Privacy suppression SQL from context.config (same as prediction_SA / prediction_DOTCOM).

    SA:  context.config["prediction_sa"]["data_fetch_query"]["bubu_email_list"]
    DOTCOM: context.config["prediction_dotcom"]["data_fetch_query"]["bubu_email_list"]
    """
    cfg_root = "prediction_dotcom" if hashed else "prediction_sa"
    return _get_prediction_data_fetch_query(cfg_root, "bubu_email_list")


def _get_custom_audience_sql(*keys: str) -> str:
    """SQL template from context.config['custom_audience'][...] (base_query, email_mapping, etc.)."""
    template = _get_context_config("custom_audience", *keys, required=True)
    if not template or not str(template).strip():
        raise ValueError(f"context.config custom_audience.{'.'.join(keys)} is empty")
    return str(template)


def _get_channel_sql_template(channel: str, template_key: str) -> str:
    """Load SA/DOTCOM SQL fragment from context.config custom_audience channel section."""
    return _get_custom_audience_sql(channel.lower(), template_key)


def _get_plain_suppression_subquery() -> str:
    """Plain-email suppression subquery for SQL NOT IN LOWER(email) checks."""
    base = _get_bubu_email_list_query(hashed=False)
    if not base:
        return ""
    return f"SELECT LOWER(match_email) AS EMAIL FROM ({base}) sup"


def _apply_spark_email_suppression(df: SparkDataFrame, handler_type: str) -> SparkDataFrame:
    """Apply privacy suppression in Spark (avoids nested NOT IN in complex DOTCOM SQL)."""
    base = _get_bubu_email_list_query(hashed=False)
    if not base:
        return df
    supp_sql = f"SELECT DISTINCT LOWER(match_email) AS SUPPRESS_EMAIL FROM ({base}) sup"
    supp_df = _execute_sql_query(handler_type, supp_sql)
    columns = {c.upper(): c for c in df.columns}
    email_col = columns.get("EMAIL") or columns.get("EMAIL_ADDRESS")
    if not email_col:
        raise ValueError(f"Cannot apply suppression; no EMAIL column in {df.columns}")
    return df.join(
        supp_df,
        F.lower(F.col(email_col)) == F.col("SUPPRESS_EMAIL"),
        "left_anti",
    ).distinct()


def _get_suppression_query() -> str:
    """Hashed-email suppression (prediction_dotcom bubu_email_list)."""
    return _get_bubu_email_list_query(hashed=True)


def _format_sql_parameters(sql_template: str, params: Dict[str, Any]) -> str:
    """
    Format SQL template with parameters.
    
    Args:
        sql_template: SQL query template with placeholders
        params: Dictionary of parameters to substitute
        
    Returns:
        Formatted SQL query string
        
    Raises:
        ValueError: If required placeholders are missing or extra parameters provided
    """
    try:
        return sql_template.format(**params)
    except KeyError as e:
        raise ValueError(f"Missing required SQL parameter: {e}. Provided params: {list(params.keys())}")
    except Exception as e:
        raise ValueError(f"Error formatting SQL template: {e}")


def _qualify_edh_sql(sql: str) -> str:
    """
    Use database.schema.table for EDH customer objects.

    With Snowflake default database CAP, unqualified edh.customer.* resolves to
    CAP.EDH.* and fails; EDH.CUSTOMER.* matches product_master (EDH.PRODUCT.*).
    """
    if not sql:
        return sql
    return re.sub(r"\bedh\.customer\.", "EDH.CUSTOMER.", sql, flags=re.IGNORECASE)


def _assert_custom_audience_runtime() -> None:
    """Fail fast when the cluster is on a stale persoflow wheel or YAML."""
    sample = _qualify_edh_sql("SELECT 1 FROM edh.customer.foo")
    if "EDH.CUSTOMER" not in sample:
        raise RuntimeError(
            "Custom audience runtime is stale: _qualify_edh_sql is missing or broken. "
            "Reinstall staplesrm-fabriq from feature/custom_audience_automation "
            "or run from git src/ on PYTHONPATH."
        )
    shared = _get_context_config("custom_audience", "shared") or {}
    if shared.get("marketing_suppression_table"):
        raise RuntimeError(
            "Stale custom_audience_source.yml: remove shared.marketing_suppression_table "
            "(EDH.EMAIL_SUPPRESSION resolves to CAP.EDH in Snowflake)."
        )
    if not _get_bubu_email_list_query(hashed=False):
        raise RuntimeError(
            "Privacy suppression SQL not available. "
            "Ensure context.config loads prediction_sa.data_fetch_query.bubu_email_list "
            "(customer_dna_sa.yml), same as prediction_SA email mapping."
        )
    logger.info("Custom audience runtime checks passed")


def _execute_sql_query(handler_type: str, sql_query: str) -> SparkDataFrame:
    """
    Execute SQL query and return DataFrame.
    
    Args:
        handler_type: Handler type (e.g., 'snowflake')
        sql_query: SQL query string
        
    Returns:
        SparkDataFrame with query results
        
    Raises:
        RuntimeError: If SQL execution fails
    """
    try:
        sql_query = _qualify_edh_sql(sql_query)
        df = ioobjectadvanced.read(
            file_name=None,
            handler=handler_type,
            query=sql_query
        )
        logger.info("SQL execution completed successfully")
        return df
    except Exception as e:
        logger.error(f"Failed to execute SQL query: {e}")
        raise RuntimeError(f"SQL execution failed: {e}") from e


def _normalize_audience_email_output(df: SparkDataFrame) -> SparkDataFrame:
    """
    Audience CSV export: single EMAIL column containing SHA-256 hash (hex).

    Plain addresses are hashed as SHA2(LOWER(TRIM(email)), 256).
    Pre-hashed HASHED_EMAIL values are renamed to EMAIL without re-hashing.
    """
    columns = {c.upper(): c for c in df.columns}
    if "HASHED_EMAIL" in columns:
        return df.select(F.col(columns["HASHED_EMAIL"]).alias("EMAIL")).distinct()
    if "EMAIL" in columns:
        return df.select(
            F.sha2(F.lower(F.trim(F.col(columns["EMAIL"]))), 256).alias("EMAIL")
        ).distinct()
    if "EMAIL_ADDRESS" in columns:
        return df.select(
            F.sha2(F.lower(F.trim(F.col(columns["EMAIL_ADDRESS"]))), 256).alias("EMAIL")
        ).distinct()
    raise ValueError(
        f"Audience export requires EMAIL, HASHED_EMAIL, or EMAIL_ADDRESS column. "
        f"Available: {df.columns}"
    )


def _write_audience_csv(df: SparkDataFrame, output_path: str) -> int:
    """Write a one-column hashed EMAIL audience file."""
    return _write_dataframe_to_file(_normalize_audience_email_output(df), output_path)


def _write_dataframe_to_file(df: SparkDataFrame, output_path: str) -> int:
    """
    Write DataFrame to file.
    
    Args:
        df: DataFrame to write
        output_path: Full path to output file
        
    Returns:
        Number of records written (1 if non-empty write succeeded without a full recount;
        0 if empty). Avoids df.count() before write — Snowflake audience SQL is expensive
        and count()/write would each trigger a full query.
        
    Raises:
        RuntimeError: If file write fails
        ValueError: If DataFrame is empty or path is invalid
    """
    if df is None:
        raise ValueError("DataFrame is None, cannot write to file")
    
    # Validate output path
    if not output_path or not isinstance(output_path, str):
        raise ValueError(f"Invalid output path: {output_path}")
    
    # Normalize path (remove trailing slashes)
    output_path = output_path.rstrip('/')
    
    try:
        # take(1) can push LIMIT and is far cheaper than a full COUNT on Snowflake SQL.
        if not df.take(1):
            logger.warning("Audience query returned 0 rows; skipping file write: %s", output_path)
            return 0

        logger.info("Writing audience file (non-empty probe passed): %s", output_path)
        ioobjectadvanced.write_data_to_file(
            df,
            output_path,
            overwrite=True,
            verbose=True
        )
        # Do not call df.count() here — it re-executes the full Snowflake audience query.
        logger.info("Successfully wrote audience file to: %s", output_path)
        return 1
    except Exception as e:
        logger.error(f"Failed to write output file {output_path}: {e}")
        raise RuntimeError(f"File write failed: {e}") from e


def _normalize_file_path(file_path: str) -> str:
    """
    Normalize file path for SFTP transfer (handle DBFS paths).
    
    Args:
        file_path: Original file path
        
    Returns:
        Normalized file path for SFTP
    """
    # Convert dbfs path to local path if needed
    normalized = file_path.replace('dbfs:', '') if file_path.startswith('dbfs:') else file_path
    # Ensure /dbfs/mnt prefix if it's a /mnt path
    if normalized.startswith('/mnt/') and not normalized.startswith('/dbfs'):
        normalized = normalized.replace('/mnt/', '/dbfs/mnt/')
    return normalized


def _transfer_file_to_liveramp(
    file_path: str,
    sftp_config: Dict[str, Any],
    filename: Optional[str] = None
) -> bool:
    """
    Transfer file to LiveRamp via SFTP.
    
    Args:
        file_path: Path to file to transfer
        sftp_config: SFTP configuration dictionary
        filename: Optional filename for logging
        
    Returns:
        True if transfer successful, False otherwise
    """
    try:
        host, username, password = get_corpDMZ_server_config()
        local_file_path = _normalize_file_path(file_path)
        
        if not filename:
            filename = file_path.split('/')[-1]
        
        sftpFileTransfer(
            host=host,
            username=username,
            password=password,
            port=sftp_config.get("port", 22),
            from_filepath=local_file_path,
            to_directory=sftp_config.get("to_directory", "files"),
            known_hosts=sftp_config.get("known_hosts", "known_hosts"),
        )
        logger.info(f"Successfully transferred {filename} to LiveRamp via SFTP")
        return True
    except Exception as e:
        logger.error(f"SFTP transfer failed for {file_path}: {e}")
        return False


def _transfer_files_to_liveramp(
    file_paths: List[Tuple[str, str, str]],
    sftp_config: Dict[str, Any],
    sf_env_override: Optional[str] = None
) -> None:
    """
    Transfer multiple files to LiveRamp via SFTP.
    
    Args:
        file_paths: List of tuples (file_path, audience_type, visit_type_code)
        sftp_config: SFTP configuration dictionary
        sf_env_override: If set, use this for prod check; else use get_variable('sf_env', 'default_dev').
                         Only when 'prod' in this value (case-insensitive) are files sent to LiveRamp.
    """
    if sf_env_override is not None:
        effective_env = str(sf_env_override).lower()
    else:
        effective_env = get_variable(variable_name='sf_env', default_value='default_dev').lower()
    if 'prod' not in effective_env:
        logger.info(f"Skipping SFTP transfer (environment: {effective_env}, not production)")
        return
    
    logger.info(f"Production environment detected ({effective_env}). Sending files to LiveRamp via SFTP...")
    try:
        for file_path, audience_type, visit_type_code in file_paths:
            success = _transfer_file_to_liveramp(file_path, sftp_config)
            if not success:
                logger.warning(f"Continuing despite SFTP transfer failure for {audience_type} {visit_type_code}")
    except Exception as e:
        logger.error(f"SFTP configuration error: {e}")
        logger.warning("Continuing despite SFTP configuration failure")


def _get_custom_audience_config() -> Dict[str, Any]:
    """Load merged custom_audience config from context.config (source + requests YAML)."""
    return _get_context_config("custom_audience", required=True)


# Keys excluded when passing YAML row params to legacy handlers
_REQUEST_SKIP_KEYS = frozenset({
    "filters", "dates", "flags", "lapsed_window", "params", "output", "file_name",
    "business_unit", "label", "_prepared",
})

_REFRESH_FREQUENCIES = frozenset({"daily", "weekly", "biweekly", "monthly", "quarterly", "yearly"})
_REFRESH_FLAG_KEYS = (
    "active", "automatic_refresh", "onetime", "force_refresh",
    "refresh_frequency", "refresh_day", "refresh_day_of_week", "refresh_weekday",
)
_WEEKDAY_NAMES = {
    "monday": 0, "mon": 0,
    "tuesday": 1, "tue": 1, "tues": 1,
    "wednesday": 2, "wed": 2,
    "thursday": 3, "thu": 3, "thur": 3, "thurs": 3,
    "friday": 4, "fri": 4,
    "saturday": 5, "sat": 5,
    "sunday": 6, "sun": 6,
}
_QUARTER_START_MONTHS = frozenset({1, 4, 7, 10})

_TACTIC_BY_STRATEGY = {
    "lapsed": "LAPSEDBUYER",
    "active": "ACTIVEBUYER",
    "new": "NEWBUYER",
    "new_and_young": "NEWYOUNGBUYER",
    "master_customer_list": "CUSTOM",
    "vertical_market": "CUSTOM",
}

# Legacy aliases: selection_mode falls back to strategy name when not set in YAML.
_SELECTION_MODE_ALIASES = {
    "active": "distinct",
    "lapsed": "lapsed_except",
    "new": "first_purchase",
}

# Strip generic audience-name suffixes when deriving SMN taxonomy tokens.
_AUDIENCE_NAME_SKIP_PARTS = frozenset({
    "lapsed", "purchasers", "purchaser", "buyers", "buyer", "shoppers", "shopper",
    "sku", "skus", "printer", "printers", "new", "and", "young", "eol",
})

# Product descriptors after the vendor token (e.g. Canon + Ink + Toner -> CANON / INKTONER).
_PRODUCT_DESCRIPTOR_PARTS = frozenset({
    "ink", "toner", "projector", "printer", "printers", "cartridge", "cartridges",
    "supplies", "supply",
})

_CHANNEL_ALIASES = {
    "DOTCOM": "DOTCOM",
    "DOTCOM_RETAIL": "DOTCOM",
    "DOTCOM_AND_RETAIL": "DOTCOM",
    "DOTCOM+RETAIL": "DOTCOM",
    "ONLINE_RETAIL": "DOTCOM",
    "OMNI": "DOTCOM",
    "SA": "SA",
    "RETAIL": "SA",
    "CONTRACT": "SA",
    "BOTH": "BOTH",
    "SA_DOTCOM": "BOTH",
    "ALL_CHANNELS": "BOTH",
}

_BUSINESS_UNIT_CHANNEL = {
    "DOTCOM_RETAIL": "DOTCOM",
    "DOTCOM_AND_RETAIL": "DOTCOM",
    "DOTCOM+RETAIL": "DOTCOM",
    "ONLINE_RETAIL": "DOTCOM",
    "SA_DOTCOM": "BOTH",
    "ALL_CHANNELS": "BOTH",
}

_VISIT_CHANNEL_LABELS = {"D": "Online", "R": "Retail", "D-R": "Omni"}
_OMNI_VISIT_VALUES = ("D-R", "D and R")

_FILTER_FIELD_MAP = {
    "vendor": "vendor",
    "dept": "department",
    "brand": "brand",
    "brad": "brand",
    "primary_category": "primary_category",
    "category": "primary_category",
    "division": "division",
    "product_category": "product_category",
}

_SKU_ALIASES = frozenset({"sku", "sku_number", "skus", "sku_list"})
_DEPT_ID_ALIASES = frozenset({
    "dept_id", "corp_department_id", "department_id", "hierarchy_corp_department_id",
})
_MASTER_CUSTOMER_ALIASES = frozenset({
    "master_customer_num",
    "master_customer_nums",
    "mstr_cust_nmb",
    "mstr_cust_num",
    "master_customer",
    "master_customers",
    "customer_list",
})
_VERTICAL_MARKET_ALIASES = frozenset({
    "vertical_market",
    "vertical_markets",
    "vertical",
    "sub_vertical",
    "ultmt_cmpy_vertical_mkt_dscr",
})
_INDUSTRY_ALIASES = frozenset({
    "industry",
    "spls_indus_nm",
    "industry_name",
})


_AUDIENCE_TYPE_ALIASES = {
    "rule": "active_purchasers",
    "active_purchaser": "active_purchasers",
}


def _normalize_audience_type(audience_type: Optional[str]) -> Optional[str]:
    if audience_type is None:
        return None
    key = str(audience_type).strip().lower().replace(" ", "_").replace("-", "_")
    return _AUDIENCE_TYPE_ALIASES.get(key, key)


def _normalize_audience_key(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", name.strip().lower()).strip("_")


def _sanitize_taxonomy_token(value: Any, max_len: int = 48) -> str:
    """Uppercase alphanumeric token for SMN file naming (no spaces/special chars)."""
    if value is None:
        return ""
    text = str(value).strip().upper()
    text = re.sub(r"[^A-Z0-9]+", "", text)
    return text[:max_len]


def _audience_name_tokens(name: Any) -> List[str]:
    """Normalize audience name into lowercase tokens, dropping generic suffix words."""
    if name is None or not str(name).strip():
        return []
    return [
        token
        for token in re.split(r"[^a-z0-9]+", str(name).strip().lower())
        if token and token not in _AUDIENCE_NAME_SKIP_PARTS
    ]


def _derive_vendor_brand_from_audience_name(
    params: Dict[str, Any],
) -> Tuple[Optional[str], Optional[str]]:
    """
    Derive vendor/brand taxonomy tokens from audience name when YAML file_name is omitted.

    Examples:
      Canon-Ink-Toner-Lapsed-Purchasers -> CANON / INKTONER
      Xerox-Lexmark-Lapsed-Printer-Buyers -> None / XEROXLEXMARK
      HP-EOL-SKU-Buyers -> None / HP
    """
    tokens = _audience_name_tokens(params.get("audience_name") or params.get("name"))
    if not tokens:
        return None, None
    if len(tokens) == 1:
        return None, _sanitize_taxonomy_token(tokens[0])
    if any(token in _PRODUCT_DESCRIPTOR_PARTS for token in tokens[1:]):
        return (
            _sanitize_taxonomy_token(tokens[0]),
            _sanitize_taxonomy_token("".join(tokens[1:])),
        )
    return None, _sanitize_taxonomy_token("".join(tokens))


def _flatten_taxonomy_block(flat: Dict[str, Any], block: Dict[str, Any]) -> None:
    """Merge output/file_name dict into flat params for SMN taxonomy + visit split flags."""
    if _is_yes_flag(block.get("split_by_visit_type"), default=False):
        flat["output_split_visit_type"] = True
    visit_codes = block.get("visit_type_codes") or block.get("visit_types")
    if visit_codes:
        flat["visit_type_codes"] = visit_codes
    exact = block.get("exact") or block.get("filename") or block.get("name")
    if exact is not None and str(exact).strip():
        # Exact output basename override (preserves caller casing / underscores).
        flat["taxonomy_exact_filename"] = str(exact).strip()
    tax_map = {
        "bu": "taxonomy_bu",
        "vendor": "taxonomy_vendor",
        "brand": "taxonomy_brand",
        "tactic": "taxonomy_tactic",
        "line_item_id": "taxonomy_line_item_id",
        "lineitemid": "taxonomy_line_item_id",
    }
    for src, dest in tax_map.items():
        if src in block and block[src] is not None:
            flat[dest] = block[src]
    if block.get("include_timestamp") is not None:
        flat["taxonomy_include_timestamp"] = block["include_timestamp"]


def _derive_taxonomy_bu(params: Dict[str, Any], channel: Optional[str] = None) -> str:
    if params.get("taxonomy_bu"):
        bu = _sanitize_taxonomy_token(params["taxonomy_bu"])
        # SA and SB are the same business unit; DOTCOM is separate.
        if bu == "SB":
            return "SA"
        return bu
    ch = (channel or params.get("channel") or "").upper()
    if not ch:
        ch = _resolve_channel_key(params)
    if ch == "DOTCOM":
        return "DOTCOM"
    return "SA"


def _derive_taxonomy_vendor(params: Dict[str, Any]) -> str:
    if params.get("taxonomy_vendor"):
        return _sanitize_taxonomy_token(params["taxonomy_vendor"])
    for key in ("vendor", "unified_vendor_name"):
        if params.get(key) and str(params[key]).upper() != "ALL":
            return _sanitize_taxonomy_token(params[key])
    name_vendor, _ = _derive_vendor_brand_from_audience_name(params)
    if name_vendor:
        return name_vendor
    if params.get("brand"):
        return _sanitize_taxonomy_token(params["brand"])
    if _is_yes_flag(params.get("has_eco_id"), default=False) or params.get("eco_id_values"):
        return "ECO"
    return "ALL"


def _derive_taxonomy_brand(params: Dict[str, Any]) -> str:
    if params.get("taxonomy_brand"):
        return _sanitize_taxonomy_token(params["taxonomy_brand"])
    for key in ("brand", "class_name", "primary_category"):
        val = params.get(key)
        if val and str(val).upper() != "ALL":
            return _sanitize_taxonomy_token(val)
    _, name_brand = _derive_vendor_brand_from_audience_name(params)
    if name_brand:
        return name_brand
    for key in ("department", "product_category"):
        val = params.get(key)
        if val and str(val).upper() != "ALL":
            return _sanitize_taxonomy_token(val)
    if params.get("corp_department_ids"):
        ids = _as_list(params["corp_department_ids"])
        return "DEPT" + "".join(ids)[:20]
    if _is_yes_flag(params.get("has_eco_id"), default=False):
        return "ECOID"
    return "ALL"


def _derive_taxonomy_tactic(params: Dict[str, Any], config: Dict[str, Any]) -> str:
    if params.get("taxonomy_tactic"):
        return _sanitize_taxonomy_token(params["taxonomy_tactic"])
    if params.get("tactic"):
        return _sanitize_taxonomy_token(params["tactic"])
    strategy = _normalize_buyer_strategy(params, config)
    strategy_cfg = config.get("buyer_strategies", {}).get(strategy, {})
    if strategy_cfg.get("tactic"):
        return _sanitize_taxonomy_token(strategy_cfg["tactic"])
    return _TACTIC_BY_STRATEGY.get(strategy, f"{strategy.upper()}BUYER")


def _build_taxonomy_filename(
    params: Dict[str, Any],
    config: Dict[str, Any],
    channel: Optional[str] = None,
    visit_type_code: Optional[str] = None,
) -> str:
    """
    SMN file naming: SMN_{BU}_{VENDOR}_{BRAND}_{TACTIC}[_VISIT]_AUDIENCE[_{LINEITEMID}].csv

    Examples:
      SMN_SA_CANON_INKTONER_LAPSEDBUYER_AUDIENCE.csv
      SMN_DOTCOM_ALL_HP_EOLBUYER_AUDIENCE.csv

    Optional file_name.exact / filename / name overrides the full basename as-is.
    """
    exact = params.get("taxonomy_exact_filename")
    if exact is not None and str(exact).strip():
        name = str(exact).strip()
        if not name.lower().endswith(".csv"):
            name = f"{name}.csv"
        return name

    file_cfg = config.get("parameters", {}).get("file_name", {})
    prefix = file_cfg.get("prefix", "SMN")
    audience_suffix = file_cfg.get("audience_suffix", "AUDIENCE")
    include_ts = _is_yes_flag(
        params.get("taxonomy_include_timestamp"),
        default=_is_yes_flag(file_cfg.get("include_timestamp"), default=False),
    )

    parts = [
        _sanitize_taxonomy_token(prefix),
        _derive_taxonomy_bu(params, channel=channel),
        _derive_taxonomy_vendor(params),
        _derive_taxonomy_brand(params),
        _derive_taxonomy_tactic(params, config),
    ]
    if visit_type_code:
        visit_token = _TAXONOMY_VISIT_TOKENS.get(visit_type_code)
        if visit_token:
            parts.append(visit_token)
    parts.append(_sanitize_taxonomy_token(audience_suffix))

    line_item = params.get("taxonomy_line_item_id")
    if line_item:
        parts.append(_sanitize_taxonomy_token(line_item))

    name = "_".join(p for p in parts if p)
    if include_ts:
        name = f"{name}_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
    return f"{name}.csv"


def _escape_sql(value: str) -> str:
    return str(value).replace("'", "''")


def _is_yes_flag(value: Any, default: bool = True) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    return str(value).strip().upper() in ("Y", "YES", "TRUE", "1")


def _as_list(value: Any) -> List[str]:
    """Normalize scalar, list, or delimited string to a list of strings."""
    if value is None:
        return []
    if isinstance(value, list):
        return [str(v).strip() for v in value if str(v).strip()]
    if isinstance(value, (int, float)):
        return [str(int(value))]
    text = str(value).strip()
    if not text:
        return []
    if any(sep in text for sep in ("|", ",", " ")):
        return [p for p in re.split(r"[\s,|]+", text) if p]
    return [text]


def _to_pipe_upper(values: List[str]) -> str:
    return "|".join(values).upper() if values else "ALL"


def _to_pipe_num(values: List[str]) -> str:
    return "|".join(values) if values else "ALL"


def _extract_dict_value(spec: Any) -> Any:
    """Read {value: X} or {values: [..]} from a filter dict; pass through scalars."""
    if not isinstance(spec, dict):
        return spec
    if "values" in spec:
        return spec["values"]
    return spec.get("value")


def _parse_class_filter(spec: Any) -> Dict[str, Any]:
    if isinstance(spec, dict):
        class_type = str(spec.get("type", "name")).strip().lower()
        raw = spec.get("values") or spec.get("value")
        values = _as_list(raw)
        if class_type in ("num", "number", "id", "class_num"):
            return {"class_num": _to_pipe_num(values)}
        if values:
            return {"class_name": values[0]}
        return {}
    values = _as_list(spec)
    if not values:
        return {}
    joined = "".join(values)
    if joined.isdigit() or all(v.isdigit() for v in values):
        return {"class_num": _to_pipe_num(values)}
    return {"class_name": values[0]}


def _parse_sku_filter(spec: Any) -> Dict[str, Any]:
    """
    Parse sku filter into sku_list.

    YAML examples:
      sku: "123,456"
      sku: {values: [123, 456]}
      sku: {file: hp_crm_custom_ink_and_toner.txt}  # under configs/offer_build/sku_lists/
    """
    if isinstance(spec, dict) and spec.get("file") is not None:
        values = _load_token_list_from_file(spec.get("file"), subdir="sku_lists", label="sku")
        return {"sku_list": values} if values else {}
    values = _as_list(_extract_dict_value(spec) if isinstance(spec, dict) else spec)
    return {"sku_list": values} if values else {}


def _config_lists_dir(subdir: str) -> Path:
    """configs/offer_build/<subdir> next to custom_audience_request.yml."""
    return Path(__file__).resolve().parents[2] / "configs" / "offer_build" / subdir


def _load_token_list_from_file(file_spec: Any, *, subdir: str, label: str) -> List[str]:
    """Load one-token-per-line (or delimited) values from a packaged config list file."""
    rel = str(file_spec).strip()
    if not rel:
        raise ValueError(f"{label}.file must be a non-empty path")
    path = Path(rel)
    if not path.is_absolute():
        path = _config_lists_dir(subdir) / path
    if not path.is_file():
        raise ValueError(f"{label} file not found: {path}")
    tokens: List[str] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        token = line.strip()
        if not token or token.startswith("#"):
            continue
        parts = [p.strip() for p in re.split(r"[/,|;]+", token) if p.strip()]
        tokens.extend(parts if parts else [token])
    if not tokens:
        raise ValueError(f"{label} file has no values: {path}")
    return tokens


def _get_eco_id_config(config: Dict[str, Any]) -> Tuple[str, List[str]]:
    """Eco SKU filter settings from custom_audience.shared (PRODUCT_MASTER.ECO_ID_IND)."""
    shared = config.get("shared", {})
    column = shared.get("product_master_eco_id_column", "ECO_ID_IND")
    active = shared.get("product_master_eco_id_active_values", ["Y"])
    active_upper = [str(v).strip().upper() for v in active if str(v).strip()]
    return column, active_upper or ["Y"]


def _parse_eco_id_filter(spec: Any) -> Dict[str, Any]:
    """
    Parse eco_id filter — PRODUCT_MASTER.ECO_ID_IND (Y = has eco ID; N/U excluded).

    YAML examples:
      eco_id: {type: any}     — all SKUs where ECO_ID_IND in active values (default Y)
      eco_id: {value: Y}      — explicit indicator value(s)
    """
    if isinstance(spec, dict):
        eco_type = str(spec.get("type", "")).strip().lower()
        if eco_type in ("any", "present", "not_null", "associated", "y", "yes"):
            return {"has_eco_id": True}
        values = _as_list(spec.get("values") or spec.get("value"))
        if values:
            return {"eco_id_values": [v.upper() for v in values]}
        if not eco_type:
            return {"has_eco_id": True}
        return {}
    if _is_yes_flag(spec, default=False):
        return {"has_eco_id": True}
    values = _as_list(spec)
    return {"eco_id_values": [v.upper() for v in values]} if values else {}


def _format_master_customer_values(ids: List[str]) -> str:
    """Build Snowflake VALUES rows for MASTER_CUSTOMER_NUM, e.g. (1621279),(70104006)."""
    rows: List[str] = []
    for raw in ids:
        token = str(raw).strip()
        if not token:
            continue
        if not token.isdigit():
            raise ValueError(
                f"master_customer_num must be numeric; got '{token}'. "
                "Provide comma-separated MASTER_CUSTOMER_NUM values."
            )
        rows.append(f"({token})")
    if not rows:
        raise ValueError("master_customer_num filter requires at least one MASTER_CUSTOMER_NUM")
    return ",".join(rows)


def _master_customer_lists_dir() -> Path:
    """configs/offer_build/master_customer_lists (sibling of custom_audience_request.yml)."""
    return _config_lists_dir("master_customer_lists")


def _load_master_customer_ids_from_file(file_spec: Any) -> List[str]:
    """
    Load MASTER_CUSTOMER_NUM values from a text file (one ID per line, or delimited).

    Relative paths resolve under configs/offer_build/master_customer_lists/.
    """
    return _load_token_list_from_file(
        file_spec, subdir="master_customer_lists", label="master_customer_num"
    )


def _parse_master_customer_filter(spec: Any) -> Dict[str, Any]:
    """
    Parse master_customer_num filter into list + Snowflake VALUES placeholder.

    YAML examples:
      master_customer_num: "1621279,70104006"
      master_customer_num: {values: [1621279, 70104006]}
      master_customer_num: "1825981/1843891/1858880"  # slash cells expand to individuals
      master_customer_num: {file: full_master_customer_list.txt}  # one ID per line
    """
    if isinstance(spec, dict) and spec.get("file") is not None:
        expanded = _load_master_customer_ids_from_file(spec.get("file"))
    else:
        raw = _extract_dict_value(spec) if isinstance(spec, dict) else spec
        ids = _as_list(raw)
        # Expand spreadsheet-style multi-account cells (e.g. 27414859/27466828)
        expanded = []
        for token in ids:
            parts = [p.strip() for p in re.split(r"[/,|;]+", token) if p.strip()]
            expanded.extend(parts if parts else [token])
    if not expanded:
        return {}
    return {
        "master_customer_list": expanded,
        "master_customer_values": _format_master_customer_values(expanded),
    }


def _parse_dept_filter(spec: Any, force_id: bool = False) -> Dict[str, Any]:
    """Route dept to department name or corp_department_ids (PRODUCT_MASTER lookup)."""
    if isinstance(spec, dict):
        dept_type = str(spec.get("type", "id" if force_id else "name")).strip().lower()
        raw = spec.get("values") or spec.get("value")
        values = _as_list(raw)
        if dept_type in ("num", "number", "id", "department_id", "corp_department_id", "dept_id"):
            return {"corp_department_ids": values} if values else {}
        if values:
            return {"department": values[0] if len(values) == 1 else _to_pipe_upper(values)}
        return {}
    values = _as_list(spec)
    if not values:
        return {}
    if force_id or all(v.isdigit() for v in values):
        return {"corp_department_ids": values}
    return {"department": values[0] if len(values) == 1 else _to_pipe_upper(values)}


def _parse_brand_exclude_filter(spec: Any) -> Dict[str, Any]:
    """
    Parse brand exclusion list (NOT IN unified/brand name).

    YAML examples:
      brand_exclude: [Sharpie, Expo, Papermate]
      brand_exclude: {values: [Sharpie, Expo, Papermate]}
      brand: {exclude: [Sharpie, Expo, Papermate]}
    """
    if isinstance(spec, dict):
        raw = (
            spec.get("exclude")
            or spec.get("exclude_values")
            or spec.get("values")
            or spec.get("value")
        )
    else:
        raw = spec
    values = [str(v).strip() for v in _as_list(raw) if str(v).strip()]
    if not values:
        return {}
    return {"brand_exclude": _to_pipe_upper(values)}


def _parse_vendor_exclude_filter(spec: Any) -> Dict[str, Any]:
    """
    Parse vendor exclusion list — a customer-level "has not purchased this
    vendor" check, evaluated across the customer's purchase history for the
    channel (any department), independent of this audience's other product
    filters. See _build_vendor_exclude_filter for the lookback window used.

    Unlike brand_exclude (which only removes matching rows from THIS
    audience's own product query — a customer can still qualify via other
    rows), vendor_exclude removes the customer entirely if they show up
    anywhere in a NOT EXISTS lookup against the excluded vendor(s).

    YAML examples:
      vendor_exclude: "Kimberly-Clark Professional"
      vendor_exclude: {values: [Kimberly-Clark Professional]}
      vendor: {exclude: [Kimberly-Clark Professional]}
    """
    if isinstance(spec, dict) and (
        spec.get("exclude") is not None or spec.get("exclude_values") is not None
    ):
        spec = spec.get("exclude") if spec.get("exclude") is not None else spec.get("exclude_values")
    values = [v.strip().upper() for v in _parse_phrase_list(spec) if v.strip()]
    if not values:
        return {}
    return {"vendor_exclude": "|".join(values)}


def _parse_phrase_list(spec: Any) -> List[str]:
    """
    Parse a list of labels that may contain commas/spaces (vertical market, industry).

    Splits on pipe only. YAML list items are kept whole.
    """
    if spec is None:
        return []
    if isinstance(spec, dict):
        spec = spec.get("values") if spec.get("values") is not None else spec.get("value")
    if spec is None:
        return []
    if isinstance(spec, list):
        return [str(v).strip() for v in spec if str(v).strip()]
    text = str(spec).strip()
    if not text:
        return []
    if "|" in text:
        return [p.strip() for p in text.split("|") if p.strip()]
    return [text]


def _parse_vertical_market_filter(spec: Any) -> Dict[str, Any]:
    """Parse vertical market (ULTMT_CMPY_VERTICAL_MKT_DSCR) into SQL IN list."""
    values = _parse_phrase_list(spec)
    if not values:
        return {}
    sql_in = ", ".join(f"'{_escape_sql(v.upper())}'" for v in values)
    return {
        "vertical_market": values[0],
        "vertical_market_values": sql_in,
    }


def _parse_industry_filter(spec: Any) -> Dict[str, Any]:
    """Parse SPLS_INDUS_NM into an optional AND clause for firmographic SQL."""
    values = _parse_phrase_list(spec)
    if not values:
        return {"industry_filter": ""}
    sql_in = ", ".join(f"'{_escape_sql(v.upper())}'" for v in values)
    return {
        "industry": values[0],
        "industry_filter": f"AND UPPER(TRIM(firmo.SPLS_INDUS_NM)) IN ({sql_in})",
    }


def _build_vendor_purchase_filter(params: Dict[str, Any]) -> str:
    """
    Optional AND EXISTS clause: master must have purchased unified_vendor_name SKUs.

    Used by vertical_market firmographic audiences (e.g. P&G + lodging).
    Lookback from params.lookback_months / vendor_lookback_months (default 24).
    """
    # Phrase-aware: unified vendor names can contain spaces / & (do not use _as_list).
    vendors = [
        v.strip().upper()
        for v in _parse_phrase_list(
            params.get("vendor")
            or params.get("unified_vendor_name")
            or params.get("unified_vendor")
        )
        if v.strip() and v.strip().upper() != "ALL"
    ]
    if not vendors:
        return ""
    lookback_raw = (
        params.get("vendor_lookback_months")
        or params.get("lookback_months")
        or 24
    )
    try:
        lookback = int(lookback_raw)
    except (TypeError, ValueError) as exc:
        raise ValueError(
            f"lookback_months must be an integer for vendor purchase filter; got {lookback_raw!r}"
        ) from exc
    if lookback < 1:
        raise ValueError(f"lookback_months must be >= 1; got {lookback}")
    sql_in = ", ".join(f"'{_escape_sql(v)}'" for v in vendors)
    return f"""
        AND EXISTS (
            SELECT 1
            FROM CAP.PRD_CONTR_DMV.F_SHIP_LN_ALL_V txn
            INNER JOIN (
                SELECT sku, unified_vendor_name
                FROM (
                    SELECT sku, unified_vendor_name,
                        ROW_NUMBER() OVER (
                            PARTITION BY sku
                            ORDER BY unified_vendor_name, brand_name
                        ) AS rn
                    FROM CAP.PRD_USD_OPV.PYRAMID_PDT_CORE_V
                    WHERE sku IS NOT NULL AND unified_vendor_name IS NOT NULL
                ) WHERE rn = 1
            ) core
                ON core.SKU = TRIM(REGEXP_REPLACE(txn.SKU_NUMBER::VARCHAR, '^0+', ''))
            WHERE TRY_TO_NUMBER(TRIM(txn.MSTR_CUST_NMB::VARCHAR))
                = TRY_TO_NUMBER(TRIM(cust.MSTR_CUST_NMB::VARCHAR))
              AND txn.SRC_SYS_CD IN ('08', '16')
              AND txn.STD_FINL_FILTER_IND = 'N'
              AND txn.TRN_TYP_CD = 'SALE'
              AND UPPER(COALESCE(txn.PRMRY_PDT_CAT_DSCR, '')) <> 'PROMO'
              AND txn.ORD_TMS >= DATEADD(MONTH, -{lookback}, CURRENT_DATE())
              AND UPPER(COALESCE(core.UNIFIED_VENDOR_NAME, 'Unknown')) IN ({sql_in})
        )"""


def _build_decision_maker_filter(params: Dict[str, Any]) -> str:
    """
    Optional AND EXISTS clause: master account has a contact flagged as a
    decision maker on NEXT_GEN_SLS_CONTACTS_MSTR_V.AREAS_OF_INFLUENCE.

    AREAS_OF_INFLUENCE tags are Staples PRODUCT-CATEGORY purchasing areas
    (OP, Facilities, Safety, Furniture, Technology, ...) paired with a
    "<Area> - DM" decision-maker flag per area — NOT job-title categories.
    A "Director, Facilities" title and a "General Manager" title can both
    carry "OP - DM"; what distinguishes them is which category tag(s) they
    hold decision power over.

    params.decision_maker_areas (pipe-delimited or list, e.g. "Facilities|Safety")
    narrows to specific "<Area> - DM" tags. Omitted/empty falls back to the
    blanket AREAS_OF_INFLUENCE ILIKE '%DM%' check (any category) used by the
    offshelf pipeline's sa_decision_makers dataset.

    params.decision_maker_titles (pipe-delimited or list, e.g. "Facilities
    Manager|Procurement Director") matches against TITLE instead, and takes
    priority over decision_maker_areas when both are set. AREAS_OF_INFLUENCE
    is sparsely populated for many real decision-maker titles (a large share
    of contacts with titles like "Facilities Manager" or "Operations
    Director" carry no area tag at all, or a non-DM tag) — TITLE text
    matching captures that population where the "<Area> - DM" tag check
    would silently miss it.
    """
    if not _is_yes_flag(params.get("decision_maker"), default=False):
        return ""
    titles = [t.strip().upper() for t in _parse_phrase_list(params.get("decision_maker_titles")) if t.strip()]
    if titles:
        title_sql = ", ".join(f"'%{_escape_sql(t)}%'" for t in titles)
        dm_condition = f"UPPER(dm.TITLE) LIKE ANY ({title_sql})"
    else:
        areas = [
            a.strip().upper()
            for a in _parse_phrase_list(params.get("decision_maker_areas"))
            if a.strip()
        ]
        if areas:
            conditions = " OR ".join(
                f"UPPER(dm.AREAS_OF_INFLUENCE) LIKE '%{_escape_sql(area)} - DM%'"
                for area in areas
            )
            dm_condition = f"({conditions})"
        else:
            dm_condition = "UPPER(dm.AREAS_OF_INFLUENCE) LIKE '%DM%'"
    return f"""
        AND EXISTS (
            SELECT 1
            FROM CAP.PRD_USD_OPV.NEXT_GEN_SLS_CONTACTS_MSTR_V dm
            WHERE TRY_TO_NUMBER(TRIM(dm.mstr_cust_nmb::VARCHAR))
                = TRY_TO_NUMBER(TRIM(cust.MSTR_CUST_NMB::VARCHAR))
              AND {dm_condition}
        )"""


def _ensure_vertical_market_sql_params(params: Dict[str, Any]) -> None:
    """Fill industry_filter / vendor_purchase_filter / decision_maker_filter placeholders for vertical_market SQL."""
    params.setdefault("industry_filter", "")
    if not str(params.get("vendor_purchase_filter") or "").strip():
        params["vendor_purchase_filter"] = _build_vendor_purchase_filter(params)
    else:
        params.setdefault("vendor_purchase_filter", "")
    if not str(params.get("decision_maker_filter") or "").strip():
        params["decision_maker_filter"] = _build_decision_maker_filter(params)
    else:
        params.setdefault("decision_maker_filter", "")


def _parse_filters_block(filters: Dict[str, Any]) -> Dict[str, Any]:
    """Parse filters dict from YAML into flat internal parameter names."""
    parsed: Dict[str, Any] = {}
    for key, spec in filters.items():
        key_lower = key.lower()
        if key_lower in _SKU_ALIASES:
            parsed.update(_parse_sku_filter(spec))
            continue
        if key_lower == "class":
            parsed.update(_parse_class_filter(spec))
            continue
        if key_lower == "dept":
            parsed.update(_parse_dept_filter(spec))
            continue
        if key_lower in _DEPT_ID_ALIASES:
            parsed.update(_parse_dept_filter(spec, force_id=True))
            continue
        if key_lower in ("eco_id", "eco", "has_eco_id"):
            parsed.update(_parse_eco_id_filter(spec))
            continue
        if key_lower in _MASTER_CUSTOMER_ALIASES:
            parsed.update(_parse_master_customer_filter(spec))
            continue
        if key_lower in _VERTICAL_MARKET_ALIASES:
            parsed.update(_parse_vertical_market_filter(spec))
            continue
        if key_lower in _INDUSTRY_ALIASES:
            parsed.update(_parse_industry_filter(spec))
            continue
        if key_lower in ("decision_maker", "is_decision_maker", "dm"):
            raw = _extract_dict_value(spec) if isinstance(spec, dict) else spec
            parsed["decision_maker"] = "Y" if _is_yes_flag(raw, default=True) else "N"
            continue
        if key_lower in ("decision_maker_areas", "decision_maker_area", "dm_areas"):
            areas = [a.strip() for a in _parse_phrase_list(spec) if a.strip()]
            if areas:
                parsed["decision_maker_areas"] = "|".join(areas)
            continue
        if key_lower in ("decision_maker_titles", "decision_maker_title", "dm_titles"):
            titles = [t.strip() for t in _parse_phrase_list(spec) if t.strip()]
            if titles:
                parsed["decision_maker_titles"] = "|".join(titles)
            continue
        if key_lower in ("vendor_exclude", "exclude_vendor", "vendors_exclude", "excluded_vendors"):
            parsed.update(_parse_vendor_exclude_filter(spec))
            continue
        if key_lower in ("vendor", "unified_vendor_name", "unified_vendor") and isinstance(spec, dict) and (
            spec.get("exclude") is not None or spec.get("exclude_values") is not None
        ):
            parsed.update(_parse_vendor_exclude_filter(spec))
            include_raw = spec.get("value") or spec.get("values") or spec.get("include")
            include_phrases = _parse_phrase_list(include_raw) if include_raw is not None else []
            if include_phrases:
                parsed["vendor"] = (
                    include_phrases[0] if len(include_phrases) == 1 else "|".join(include_phrases)
                )
            continue
        if key_lower in ("vendor", "unified_vendor_name", "unified_vendor"):
            # Keep multi-word vendors intact (e.g. PROCTER & GAMBLE DISTRIBUTING LLC)
            phrases = _parse_phrase_list(spec)
            if phrases:
                parsed["vendor"] = (
                    phrases[0] if len(phrases) == 1 else "|".join(phrases)
                )
            continue
        if key_lower in ("brand_exclude", "exclude_brand", "brands_exclude", "excluded_brands"):
            parsed.update(_parse_brand_exclude_filter(spec))
            continue
        if key_lower in ("brand", "brad") and isinstance(spec, dict) and (
            spec.get("exclude") is not None or spec.get("exclude_values") is not None
        ):
            parsed.update(_parse_brand_exclude_filter(spec))
            include_raw = spec.get("value") or spec.get("values") or spec.get("include")
            include_vals = _as_list(include_raw)
            if include_vals:
                parsed["brand"] = (
                    include_vals[0] if len(include_vals) == 1 else _to_pipe_upper(include_vals)
                )
            continue
        if key_lower == "product_category":
            raw = _extract_dict_value(spec) if isinstance(spec, dict) else spec
            if raw is not None and str(raw).strip():
                parsed["product_category"] = str(raw).strip()
            continue
        field = _FILTER_FIELD_MAP.get(key_lower, key_lower)
        raw = _extract_dict_value(spec)
        values = _as_list(raw)
        if values:
            parsed[field] = values[0] if len(values) == 1 else _to_pipe_upper(values)
    return parsed


def _get_row_section(row: Dict[str, Any], section: str, *keys: str) -> Any:
    """Read from nested section dict first, then flat row keys."""
    block = row.get(section)
    if isinstance(block, dict):
        for key in keys:
            if key in block:
                return block[key]
    for key in keys:
        if key in row:
            return row[key]
    return None


def _flatten_request_row(row: Dict[str, Any]) -> Dict[str, Any]:
    """Expand nested filters/dates/flags/lapsed_window/params into flat kwargs."""
    flat = {k: v for k, v in row.items() if k not in _REQUEST_SKIP_KEYS}

    filters = row.get("filters")
    if isinstance(filters, dict):
        flat.update(_parse_filters_block(filters))

    # Legacy flat filter fields (backward compatible)
    for legacy_key, field in _FILTER_FIELD_MAP.items():
        if legacy_key in row and field not in flat:
            flat[field] = row[legacy_key]
    if "class" in row and "class_name" not in flat and "class_num" not in flat:
        flat.update(_parse_class_filter(row["class"]))
    if "dept" in row and "department" not in flat and "corp_department_ids" not in flat:
        flat.update(_parse_dept_filter(row["dept"]))
    for dept_id_key in _DEPT_ID_ALIASES:
        if dept_id_key in row and "corp_department_ids" not in flat:
            flat.update(_parse_dept_filter(row[dept_id_key], force_id=True))
            break
    for sku_key in _SKU_ALIASES:
        if sku_key in row and "sku_list" not in flat:
            flat.update(_parse_sku_filter(row[sku_key]))
            break
    if "eco_id" in row and "has_eco_id" not in flat and "eco_id_values" not in flat:
        flat.update(_parse_eco_id_filter(row["eco_id"]))
    for mcn_key in _MASTER_CUSTOMER_ALIASES:
        if mcn_key in row and "master_customer_values" not in flat:
            flat.update(_parse_master_customer_filter(row[mcn_key]))
            break
    for vm_key in _VERTICAL_MARKET_ALIASES:
        if vm_key in row and "vertical_market_values" not in flat:
            flat.update(_parse_vertical_market_filter(row[vm_key]))
            break
    for ind_key in _INDUSTRY_ALIASES:
        if ind_key in row and "industry_filter" not in flat:
            flat.update(_parse_industry_filter(row[ind_key]))
            break
    if row.get("has_eco_id") is not None and "has_eco_id" not in flat:
        flat["has_eco_id"] = row["has_eco_id"]

    date_from = _get_row_section(row, "dates", "from", "date_from")
    date_to = _get_row_section(row, "dates", "to", "date_to")
    if date_from:
        flat["date_from"] = flat["start_dt"] = date_from
    if date_to:
        flat["date_to"] = flat["end_dt"] = date_to
    date_mode = _get_row_section(row, "dates", "mode", "date_mode")
    if date_mode is not None:
        flat["date_mode"] = date_mode

    txn_start = _get_row_section(row, "dates", "txn_start", "txn_start_date")
    if txn_start:
        flat["txn_start_date"] = txn_start
    min_ym = _get_row_section(row, "dates", "min_txn_yearmonth", "min_txn_start_yearmonth")
    if min_ym:
        flat["min_txn_start_yearmonth"] = min_ym

    for flag in _REFRESH_FLAG_KEYS:
        val = _get_row_section(row, "flags", flag)
        if val is not None:
            flat[flag] = val

    inner_m = _get_row_section(row, "lapsed_window", "inner_months", "lapsed_inner_months")
    outer_m = _get_row_section(row, "lapsed_window", "outer_months", "lapsed_outer_months")
    if inner_m is not None:
        flat["lapsed_inner_months"] = inner_m
    if outer_m is not None:
        flat["lapsed_outer_months"] = outer_m

    inner_y = _get_row_section(row, "lapsed_window", "inner_years", "lapsed_inner_years")
    outer_y = _get_row_section(row, "lapsed_window", "outer_years", "lapsed_outer_years")
    lapsed_unit = _get_row_section(row, "lapsed_window", "unit")
    if lapsed_unit and str(lapsed_unit).strip().lower() in ("year", "years"):
        inner_generic = _get_row_section(row, "lapsed_window", "inner")
        outer_generic = _get_row_section(row, "lapsed_window", "outer")
        if inner_generic is not None:
            inner_y = inner_generic
        if outer_generic is not None:
            outer_y = outer_generic
    if inner_y is not None:
        flat["lapsed_inner_years"] = inner_y
        flat["_lapsed_unit"] = "years"
    if outer_y is not None:
        flat["lapsed_outer_years"] = outer_y
        flat["_lapsed_unit"] = "years"

    anchor = _get_row_section(row, "lapsed_window", "anchor_date")
    if anchor is not None:
        flat["anchor_date"] = anchor

    for tax_block_key in ("output", "file_name"):
        tax_block = row.get(tax_block_key)
        if isinstance(tax_block, dict):
            _flatten_taxonomy_block(flat, tax_block)

    business_unit = row.get("business_unit") or _get_row_section(row, "params", "business_unit")
    if business_unit is not None:
        flat["business_unit"] = business_unit

    extra = row.get("params")
    if isinstance(extra, dict):
        flat.update(extra)

    return flat


_NESTED_REQUEST_SECTIONS = frozenset({
    "params", "flags", "dates", "lapsed_window", "filters", "file_name", "output",
})


def _merge_request_section_defaults(
    defaults: Dict[str, Any],
    row: Dict[str, Any],
) -> Dict[str, Any]:
    """Merge section-level defaults into a request row (row values win)."""
    merged = dict(defaults)
    for key, value in row.items():
        if key in _NESTED_REQUEST_SECTIONS and isinstance(value, dict):
            base = merged.get(key)
            if isinstance(base, dict):
                merged[key] = {**base, **value}
            else:
                merged[key] = dict(value)
        else:
            merged[key] = value
    return merged


def _expand_audience_type_defaults(type_defaults: Dict[str, Any]) -> Dict[str, Any]:
    """Flatten audience_type_defaults params/flags/lapsed_window into runtime kwargs."""
    if not isinstance(type_defaults, dict):
        return {}
    nested = {
        key: type_defaults[key]
        for key in _NESTED_REQUEST_SECTIONS
        if key in type_defaults and isinstance(type_defaults[key], dict)
    }
    flat = {
        key: value
        for key, value in type_defaults.items()
        if key not in _NESTED_REQUEST_SECTIONS
    }
    if nested:
        flat.update(_flatten_request_row(nested))
    return flat


def _prepare_request_params(
    audience_type: str,
    row: Dict[str, Any],
    config: Dict[str, Any],
    overrides: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Single normalization path: global + type defaults + flattened row + overrides."""
    type_defaults = _expand_audience_type_defaults(
        config.get("audience_type_defaults", {}).get(audience_type, {})
    )
    global_defaults = config.get("parameters", {}).get("defaults", {})
    merged = {**global_defaults, **type_defaults, **_flatten_request_row(row), **(overrides or {})}
    merged["audience_type"] = audience_type
    merged["_prepared"] = True

    name = merged.get("name") or merged.get("label")
    if name:
        merged["audience_name"] = name

    if not merged.get("buyer_strategy"):
        merged["buyer_strategy"] = type_defaults.get("buyer_strategy", audience_type)
    if audience_type == "offshelf" and not merged.get("audience_handler"):
        merged["audience_handler"] = type_defaults.get(
            "audience_handler", "off_shelf_all_retails_online_omni"
        )
    if merged.get("master_customer_list") and not merged.get("master_customer_values"):
        merged["master_customer_values"] = _format_master_customer_values(
            _as_list(merged["master_customer_list"])
        )
    return merged


class _AudienceRequestIndex:
    """Cached index of audience_requests for O(1) name lookup per job run."""

    def __init__(self, config: Dict[str, Any]):
        self._rows = _iter_audience_requests(config)
        self._by_name: Dict[str, Tuple[str, Dict[str, Any]]] = {}
        for audience_type, row in self._rows:
            name = row.get("name") or row.get("label")
            if name:
                self._by_name[_normalize_audience_key(name)] = (audience_type, row)

    def iter_rows(self) -> List[Tuple[str, Dict[str, Any]]]:
        return self._rows

    def get(self, audience_name: str) -> Optional[Tuple[str, Dict[str, Any]]]:
        return self._by_name.get(_normalize_audience_key(audience_name))


def _build_request_index(config: Dict[str, Any]) -> _AudienceRequestIndex:
    return _AudienceRequestIndex(config)


def _iter_audience_requests(config: Dict[str, Any]) -> List[Tuple[str, Dict[str, Any]]]:
    items: List[Tuple[str, Dict[str, Any]]] = []
    for audience_type, section in config.get("audience_requests", {}).items():
        if isinstance(section, list):
            rows = section
        elif isinstance(section, dict):
            defaults = section.get("defaults") or {}
            if not isinstance(defaults, dict):
                logger.warning("audience_requests.%s.defaults must be a dict; ignoring", audience_type)
                defaults = {}
            rows = section.get("requests") or section.get("rows") or []
            if not isinstance(rows, list):
                logger.warning(
                    "audience_requests.%s must be a list or {defaults, requests}; skipping",
                    audience_type,
                )
                continue
            rows = [
                _merge_request_section_defaults(defaults, row)
                for row in rows
                if isinstance(row, dict)
            ]
        else:
            logger.warning("audience_requests.%s has unsupported type; skipping", audience_type)
            continue

        for row in rows:
            if isinstance(row, dict):
                items.append((audience_type, row))
    return items


def _parse_execution_date(value: Any) -> date:
    """Parse job trigger / execution date from common Databricks and YAML formats."""
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if isinstance(value, datetime):
        return value.date()
    text = str(value).strip()
    if not text:
        raise ValueError("empty execution_date")
    text = re.split(r"[Z+]", text, maxsplit=1)[0]
    for fmt, length in (
        ("%Y-%m-%dT%H:%M:%S", 19),
        ("%Y%m%dT%H%M%S", 15),
        ("%Y-%m-%d", 10),
        ("%Y%m%d", 8),
    ):
        try:
            return datetime.strptime(text[:length], fmt).date()
        except ValueError:
            continue
    raise ValueError(f"Cannot parse execution_date: {value}")


def _resolve_job_execution_date(execution_date: Optional[Any] = None) -> date:
    """Resolve the calendar date used for refresh_frequency due checks."""
    if execution_date is not None:
        try:
            return _parse_execution_date(execution_date)
        except ValueError as exc:
            logger.warning("Invalid execution_date %r (%s); falling back", execution_date, exc)
    try:
        ctx_date = context.execution_date
        if ctx_date:
            return _parse_execution_date(ctx_date)
    except Exception as exc:
        logger.warning("Could not read context.execution_date (%s); using today", exc)
    return date.today()


def _parse_refresh_weekday(value: Any) -> Optional[int]:
    """Parse weekday name or 0-6 integer (Monday=0)."""
    if value is None:
        return None
    if isinstance(value, int):
        if 0 <= value <= 6:
            return value
        raise ValueError(f"refresh weekday must be 0-6, got {value}")
    text = str(value).strip().lower()
    if text.isdigit():
        day = int(text)
        if 0 <= day <= 6:
            return day
        raise ValueError(f"refresh weekday must be 0-6, got {day}")
    if text in _WEEKDAY_NAMES:
        return _WEEKDAY_NAMES[text]
    raise ValueError(
        f"Unsupported refresh weekday '{value}'. "
        f"Use monday-sunday or integer 0-6 (Monday=0)."
    )


def _resolve_refresh_weekday(row: Dict[str, Any], execution_date: date) -> int:
    """Anchor weekday for monthly/quarterly/yearly due checks (defaults to job run day)."""
    for key in ("refresh_day", "refresh_day_of_week", "refresh_weekday"):
        raw = _get_row_section(row, "flags", key)
        if raw is not None:
            return _parse_refresh_weekday(raw)
    return execution_date.weekday()


def _get_refresh_frequency(row: Dict[str, Any], config: Dict[str, Any]) -> str:
    for key in ("refresh_frequency", "automatic_refresh_frequency", "frequency"):
        raw = _get_row_section(row, "flags", key)
        if raw is not None and str(raw).strip():
            return str(raw).strip().lower()
    schedule = config.get("parameters", {}).get("refresh_schedule", {})
    return str(schedule.get("default_frequency", "weekly")).strip().lower()


def _is_refresh_frequency_due(
    execution_date: date,
    frequency: str,
    anchor_weekday: int,
) -> Tuple[bool, str]:
    """
    Return whether an automatic_refresh row is due on execution_date.

    Designed for a recurring Databricks job (e.g. every Monday). Weekly rows run
    each trigger; monthly/quarterly/yearly run on the first anchor weekday of the
    period (e.g. first Monday of the month).
    """
    freq = str(frequency).strip().lower()
    if freq not in _REFRESH_FREQUENCIES:
        supported = ", ".join(sorted(_REFRESH_FREQUENCIES))
        raise ValueError(f"Unsupported refresh_frequency '{frequency}'. Supported: {supported}")

    weekday = execution_date.weekday()
    if freq == "daily":
        return True, "daily"
    if freq == "weekly":
        if weekday == anchor_weekday:
            return True, "weekly"
        return False, f"weekly: expected {_weekday_name(anchor_weekday)}, got {_weekday_name(weekday)}"
    if freq == "biweekly":
        if weekday != anchor_weekday:
            return False, f"biweekly: expected {_weekday_name(anchor_weekday)}, got {_weekday_name(weekday)}"
        if execution_date.isocalendar().week % 2 == 0:
            return True, "biweekly (even ISO week)"
        return False, "biweekly: odd ISO week"
    if freq == "monthly":
        if weekday != anchor_weekday:
            return False, f"monthly: expected {_weekday_name(anchor_weekday)}, got {_weekday_name(weekday)}"
        if execution_date.day <= 7:
            return True, "monthly (first anchor weekday of month)"
        return False, "monthly: not first anchor weekday of month"
    if freq == "quarterly":
        if execution_date.month not in _QUARTER_START_MONTHS:
            return False, "quarterly: not a quarter-start month (Jan/Apr/Jul/Oct)"
        if weekday != anchor_weekday:
            return False, f"quarterly: expected {_weekday_name(anchor_weekday)}, got {_weekday_name(weekday)}"
        if execution_date.day <= 7:
            return True, "quarterly (first anchor weekday of quarter month)"
        return False, "quarterly: not first anchor weekday of quarter month"
    if freq == "yearly":
        if execution_date.month != 1:
            return False, "yearly: not January"
        if weekday != anchor_weekday:
            return False, f"yearly: expected {_weekday_name(anchor_weekday)}, got {_weekday_name(weekday)}"
        if execution_date.day <= 7:
            return True, "yearly (first anchor weekday of year)"
        return False, "yearly: not first anchor weekday of year"
    return False, f"unsupported frequency {freq}"


def _weekday_name(weekday: int) -> str:
    names = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
    return names[weekday] if 0 <= weekday <= 6 else str(weekday)


def _should_run_request(
    row: Dict[str, Any],
    run_mode: str = "all",
    execution_date: Optional[date] = None,
    config: Optional[Dict[str, Any]] = None,
    ignore_refresh_frequency: bool = False,
) -> Tuple[bool, str]:
    active = _get_row_section(row, "flags", "active")
    if not _is_yes_flag(active, default=False):
        return False, "inactive (active=N)"

    mode = str(run_mode).strip().lower()
    auto_refresh = _get_row_section(row, "flags", "automatic_refresh")
    onetime = _get_row_section(row, "flags", "onetime")
    if mode == "automatic_refresh" and not _is_yes_flag(auto_refresh, default=True):
        return False, "automatic_refresh=N"
    if mode == "onetime" and not _is_yes_flag(onetime, default=False):
        return False, "onetime=N"

    if (
        mode == "automatic_refresh"
        and not ignore_refresh_frequency
        and not _is_yes_flag(_get_row_section(row, "flags", "force_refresh"), default=False)
    ):
        cfg = config or _get_custom_audience_config()
        run_date = execution_date or _resolve_job_execution_date()
        frequency = _get_refresh_frequency(row, cfg)
        anchor_weekday = _resolve_refresh_weekday(row, run_date)
        due, due_reason = _is_refresh_frequency_due(run_date, frequency, anchor_weekday)
        if not due:
            return False, f"refresh_frequency={frequency} not due on {run_date} ({due_reason})"
        return True, f"eligible ({frequency}: {due_reason})"

    return True, "eligible"


def _resolve_audience_params(
    config: Dict[str, Any],
    audience_name: Optional[str] = None,
    index: Optional[_AudienceRequestIndex] = None,
    **kwargs: Any,
) -> Dict[str, Any]:
    if kwargs.get("_prepared"):
        return kwargs
    if not audience_name:
        defaults = config.get("parameters", {}).get("defaults", {})
        return {**defaults, **kwargs}

    idx = index or _build_request_index(config)
    found = idx.get(audience_name)
    if not found:
        raise ValueError(
            f"Audience '{audience_name}' not found in audience_requests. "
            f"Add a row under custom_audience.audience_requests in custom_audience_requests.yml"
        )
    audience_type, row = found
    params = _prepare_request_params(audience_type, row, config, kwargs)
    logger.info("Resolved audience_requests row: %s (%s)", audience_name, audience_type)
    return params


def _normalize_filter_value(value: Any) -> str:
    return _to_pipe_upper(_as_list(value))


def _normalize_class_num_value(value: Any) -> str:
    return _to_pipe_num(_as_list(value))


def _format_anchor_date_sql(anchor: Any) -> str:
    """Format anchor date for SQL (CURRENT_DATE() or TO_DATE literal)."""
    if anchor is None:
        return "CURRENT_DATE()"
    text = str(anchor).strip()
    if not text or text.upper() in ("CURRENT_DATE()", "CURRENT_DATE"):
        return "CURRENT_DATE()"
    if "(" in text:
        return text
    return f"TO_DATE('{_escape_sql(text)}')"


def _get_lapsed_window(params: Dict[str, Any], strategy_cfg: Dict[str, Any], defaults: Dict[str, Any]) -> Dict[str, Any]:
    """Resolve lapsed window as months or years with anchor date."""
    anchor_sql = _format_anchor_date_sql(params.get("anchor_date"))
    use_years = (
        params.get("_lapsed_unit") == "years"
        or params.get("lapsed_inner_years") is not None
        or params.get("lapsed_outer_years") is not None
    )
    if use_years:
        window = {
            "unit": "years",
            "inner": int(params.get("lapsed_inner_years", strategy_cfg.get("default_inner_years", 3))),
            "outer": int(params.get("lapsed_outer_years", strategy_cfg.get("default_outer_years", 5))),
            "anchor_date": anchor_sql,
        }
    else:
        window = {
            "unit": "months",
            "inner": int(params.get("lapsed_inner_months", strategy_cfg.get("default_inner_months", 6))),
            "outer": int(params.get("lapsed_outer_months", strategy_cfg.get("default_outer_months", 12))),
            "anchor_date": anchor_sql,
        }
    if window["inner"] >= window["outer"]:
        raise ValueError(
            f"Lapsed inner window ({window['inner']} {window['unit']}) must be less than "
            f"outer window ({window['outer']} {window['unit']})"
        )
    return window


def _uses_explicit_dates(params: Dict[str, Any], selection_mode: str) -> bool:
    """Whether explicit dates.from/to override lapsed window date logic."""
    mode = str(params.get("date_mode", "")).strip().lower()
    if mode in ("explicit", "fixed", "absolute"):
        return bool(params.get("date_from") or params.get("start_dt"))
    if selection_mode == "lapsed_except":
        return False
    return bool(
        (params.get("date_from") or params.get("start_dt"))
        and (params.get("date_to") or params.get("end_dt"))
    )


def _resolve_date_bounds(
    params: Dict[str, Any],
    strategy: str,
    strategy_cfg: Dict[str, Any],
    defaults: Dict[str, Any],
) -> Tuple[str, str]:
    """Resolve SQL start_dt / end_dt for base query bounds."""
    selection_mode = _get_selection_mode(strategy_cfg, strategy)
    lapsed = (
        _get_lapsed_window(params, strategy_cfg, defaults)
        if selection_mode == "lapsed_except"
        else None
    )

    if selection_mode == "lapsed_except" and lapsed and not _uses_explicit_dates(params, selection_mode):
        anchor = lapsed["anchor_date"]
        if lapsed["unit"] == "years":
            return f"DATEADD(YEAR, -{lapsed['outer']}, {anchor})", anchor
        return f"DATEADD(MONTH, -{lapsed['outer']}, {anchor})", anchor

    start_raw = params.get("start_dt") or params.get("date_from")
    end_raw = params.get("end_dt") or params.get("date_to")
    if start_raw and end_raw:
        return f"TO_DATE('{_escape_sql(start_raw)}')", f"TO_DATE('{_escape_sql(end_raw)}')"

    if selection_mode == "lapsed_except" and lapsed:
        anchor = lapsed["anchor_date"]
        if lapsed["unit"] == "years":
            return f"DATEADD(YEAR, -{lapsed['outer']}, {anchor})", anchor
        return f"DATEADD(MONTH, -{lapsed['outer']}, {anchor})", anchor

    months = int(params.get("months_lookback", params.get("lookback_months", defaults.get("lookback_months", 12))))
    return f"DATEADD(MONTH, -{months}, CURRENT_DATE())", "CURRENT_DATE()"


def _resolve_channel_key(params: Dict[str, Any]) -> str:
    """Normalize channel / business_unit to SA, DOTCOM, or BOTH."""
    business_unit = params.get("business_unit")
    if business_unit is not None:
        bu_key = re.sub(r"[^A-Z0-9]+", "_", str(business_unit).upper()).strip("_")
        if bu_key in _BUSINESS_UNIT_CHANNEL:
            return _BUSINESS_UNIT_CHANNEL[bu_key]

    channel = str(params.get("channel", "SA")).upper().strip()
    return _CHANNEL_ALIASES.get(channel, channel)


def _resolve_channels(params: Dict[str, Any]) -> List[str]:
    """Return channel list to execute (one or both of SA, DOTCOM)."""
    key = _resolve_channel_key(params)
    if key == "BOTH":
        return ["SA", "DOTCOM"]
    if key not in ("SA", "DOTCOM"):
        raise ValueError(f"Unsupported channel '{params.get('channel')}'. Use SA, DOTCOM, or BOTH.")
    return [key]


def _build_visit_type_filter(params: Dict[str, Any]) -> str:
    """DOTCOM visit type SQL filter (D=Online, R=Retail). Default both."""
    codes = _as_list(params.get("visit_type_codes") or params.get("visit_types"))
    if not codes:
        return "AND txn.VISIT_TYPE_CODE IN ('D', 'R')"
    codes_sql = ", ".join(f"'{_escape_sql(c)}'" for c in codes)
    return f"AND txn.VISIT_TYPE_CODE IN ({codes_sql})"


def _product_master_base_clause(config: Dict[str, Any]) -> Tuple[str, str]:
    shared = config.get("shared", {})
    table = shared.get("product_master_table", "EDH.PRODUCT.PRODUCT_MASTER")
    exclude = shared.get("product_master_sku_exclude_pattern", "%[a-z0-9]%")
    return table, exclude


def _build_product_master_sku_subquery(config: Dict[str, Any], dept_ids: List[str]) -> str:
    """SKU subquery from EDH PRODUCT_MASTER by HIERARCHY_CORP_DEPARTMENT_ID."""
    table, exclude = _product_master_base_clause(config)
    ids_sql = ", ".join(str(int(d)) for d in dept_ids)
    return (
        f"SELECT CAST(sku_num AS VARCHAR) AS sku FROM {table} "
        f"WHERE HIERARCHY_CORP_DEPARTMENT_ID IN ({ids_sql}) "
        f"AND sku_num NOT LIKE '{_escape_sql(exclude)}'"
    )


def _build_product_master_eco_subquery(
    config: Dict[str, Any],
    has_eco_id: bool = False,
    eco_id_values: Optional[List[str]] = None,
) -> str:
    """
    SKU subquery from EDH PRODUCT_MASTER for eco-associated products.

    Validated: ECO_ID_IND = 'Y' (~46k SKUs); 'N' and 'U' are excluded.
    """
    table, exclude = _product_master_base_clause(config)
    eco_col, active_values = _get_eco_id_config(config)
    clauses = [f"sku_num NOT LIKE '{_escape_sql(exclude)}'"]

    if has_eco_id:
        values_sql = ", ".join(f"'{_escape_sql(v)}'" for v in active_values)
        clauses.append(f"UPPER(TRIM({eco_col}::VARCHAR)) IN ({values_sql})")
    elif eco_id_values:
        values_sql = ", ".join(f"'{_escape_sql(v)}'" for v in eco_id_values)
        clauses.append(f"UPPER(TRIM({eco_col}::VARCHAR)) IN ({values_sql})")
    return f"SELECT CAST(sku_num AS VARCHAR) AS sku FROM {table} WHERE {' AND '.join(clauses)}"


def _dotcom_txn_sku_expr() -> str:
    return "CAST(COALESCE(txn.SKU_NUM, itm.SKU_NUM) AS VARCHAR)"


def _build_dotcom_class_filter_clause(p_class: str, p_class_num: str) -> str:
    """DOTCOM class filter without SPLIT_TO_TABLE subqueries (Snowflake nested-query safe)."""
    if p_class == "ALL" and p_class_num == "ALL":
        return ""
    return """
            AND (
                (p.p_class = 'ALL' AND p.p_class_num = 'ALL')
                OR (p.p_class <> 'ALL' AND ARRAY_CONTAINS(
                    UPPER(COALESCE(itm.CLASS_DESC, 'Unknown'))::VARIANT, SPLIT(p.p_class, '|')))
                OR (p.p_class_num <> 'ALL' AND ARRAY_CONTAINS(
                    TRIM(COALESCE(itm.CLASS_ID::VARCHAR, ''))::VARIANT, SPLIT(p.p_class_num, '|')))
            )""".strip()


def _strip_base_query_terminal_select(base_sql: str) -> str:
    """Drop trailing SELECT so base CTEs can chain into a flat composed query."""
    stripped = base_sql.strip()
    for terminal in (
        "SELECT CUSTOMER_ID, TRANSACTION_DATE FROM base_data WHERE CUSTOMER_ID IS NOT NULL",
        "SELECT CUSTOMER_ID, TRANSACTION_DATE FROM base_data",
    ):
        if terminal in stripped:
            return stripped.rsplit(terminal, 1)[0].rstrip() + ","
    raise ValueError("Cannot flatten base_query (missing terminal SELECT)")


def _build_flat_dotcom_audience_query(
    config: Dict[str, Any],
    params: Dict[str, Any],
    strategy: str,
    strategy_cfg: Dict[str, Any],
    include_visit_type: bool = False,
) -> Optional[str]:
    """
    DOTCOM audience SQL as one WITH block (no nested subqueries).

    Snowflake rejects EDH/CAP joins and SPLIT_TO_TABLE IN-subqueries when the
    transaction query is nested inside email_mapping inside an outer SELECT.
    """
    if _get_selection_mode(strategy_cfg, strategy) != "distinct":
        return None

    sql_params = _build_sql_params(config, {**params, "channel": "DOTCOM"})
    cte_prefix = _strip_base_query_terminal_select(
        _build_base_query("DOTCOM", config, sql_params)
    )
    filtered_cte = (
        "filtered_customers AS (\n"
        "    SELECT DISTINCT CUSTOMER_ID FROM base_data\n"
        "),"
    )
    if include_visit_type:
        tail = """
resolved_emails AS (
    SELECT DISTINCT LOWER(pp.email_address) AS EMAIL, bd.VISIT_TYPE_CODE
    FROM filtered_customers ci
    INNER JOIN base_data bd ON ci.CUSTOMER_ID = bd.CUSTOMER_ID
    INNER JOIN CAP.PRD_MKTG_BIV.PERSON_PROFILE pp
        ON ci.CUSTOMER_ID = pp.person_id::VARCHAR
    WHERE pp.email_address IS NOT NULL
      AND pp.email_address NOT ILIKE '%@staples.%'
      AND pp.email_address NOT ILIKE '%staples.com%'
)
SELECT DISTINCT EMAIL, VISIT_TYPE_CODE FROM resolved_emails WHERE EMAIL IS NOT NULL""".strip()
    else:
        tail = """
resolved_emails AS (
    SELECT DISTINCT LOWER(pp.email_address) AS EMAIL
    FROM filtered_customers ci
    INNER JOIN CAP.PRD_MKTG_BIV.PERSON_PROFILE pp
        ON ci.CUSTOMER_ID = pp.person_id::VARCHAR
    WHERE pp.email_address IS NOT NULL
      AND pp.email_address NOT ILIKE '%@staples.%'
      AND pp.email_address NOT ILIKE '%staples.com%'
)
SELECT DISTINCT EMAIL FROM resolved_emails WHERE EMAIL IS NOT NULL""".strip()

    return _qualify_edh_sql(f"{cte_prefix}\n{filtered_cte}\n{tail}")


def _build_dotcom_sku_master_cte_and_join(
    config: Dict[str, Any], params: Dict[str, Any]
) -> Tuple[str, str]:
    """
    DOTCOM PRODUCT_MASTER filters via direct INNER JOIN (no CTE / IN subquery).

    Snowflake + Spark connector rejects nested subqueries to EDH.PRODUCT inside
  deeply nested audience SQL on full scans (count/write).
    """
    join_clauses: List[str] = [
        f"CAST(pm_sku.sku_num AS VARCHAR) = {_dotcom_txn_sku_expr()}",
        f"pm_sku.sku_num NOT LIKE '{_escape_sql(_product_master_base_clause(config)[1])}'",
    ]
    dept_ids = _as_list(
        params.get("corp_department_ids")
        or params.get("dept_id_list")
        or params.get("hierarchy_corp_department_ids")
    )
    if dept_ids:
        ids_sql = ", ".join(str(int(d)) for d in dept_ids)
        join_clauses.append(f"pm_sku.HIERARCHY_CORP_DEPARTMENT_ID IN ({ids_sql})")

    has_eco_id = _is_yes_flag(params.get("has_eco_id"), default=False)
    eco_id_values = _as_list(params.get("eco_id_values"))
    if has_eco_id or eco_id_values:
        eco_col, active_values = _get_eco_id_config(config)
        if has_eco_id:
            values = active_values
        else:
            values = [v.upper() for v in eco_id_values]
        values_sql = ", ".join(f"'{_escape_sql(v)}'" for v in values)
        join_clauses.append(f"UPPER(TRIM(pm_sku.{eco_col}::VARCHAR)) IN ({values_sql})")

    if len(join_clauses) <= 2:
        return "", ""

    table, _exclude = _product_master_base_clause(config)
    join = (
        f"INNER JOIN {table} pm_sku\n"
        f"              ON {' AND '.join(join_clauses)}"
    )
    return "", join


def _build_sa_base_query_fragments(
    config: Dict[str, Any],
    params: Dict[str, Any],
    sql_params: Dict[str, str],
) -> Dict[str, str]:
    """
    Build optional SA CTEs/joins/filters so unused pyramid/product joins are omitted.

    Class-num-only and dept-id-only audiences previously always scanned pyramid_core
    and product tables even when brand/vendor/dept name filters were ALL.
    """
    p_brand = sql_params["p_brand"]
    p_vendor = sql_params["p_unified_vendor_name"]
    p_dept = sql_params["p_dept"]
    p_class = sql_params["p_class"]
    p_class_num = sql_params["p_class_num"]
    p_division = sql_params["p_division"]
    brand_exclude_vals = [
        str(v).strip().upper()
        for v in _as_list(params.get("brand_exclude"))
        if str(v).strip()
    ]
    # brand_exclude may be stored as pipe-delimited string from YAML flatten
    if len(brand_exclude_vals) == 1 and "|" in brand_exclude_vals[0]:
        brand_exclude_vals = [p for p in brand_exclude_vals[0].split("|") if p.strip()]

    need_core = p_brand != "ALL" or p_vendor != "ALL" or bool(brand_exclude_vals)
    need_hrc = p_class != "ALL" or p_class_num != "ALL" or p_division != "ALL"
    need_prod = p_dept != "ALL"

    ctes: List[str] = []
    joins: List[str] = []

    if need_core:
        ctes.append(
            """
,
pyramid_core_dedup AS (
    SELECT sku, brand_name, unified_brand_name, unified_vendor_name
    FROM (
        SELECT sku, brand_name, unified_brand_name, unified_vendor_name,
            ROW_NUMBER() OVER (
                PARTITION BY sku
                ORDER BY unified_brand_name, unified_vendor_name, brand_name
            ) AS rn
        FROM CAP.PRD_USD_OPV.PYRAMID_PDT_CORE_V
        WHERE sku IS NOT NULL AND unified_vendor_name IS NOT NULL
    ) WHERE rn = 1
)"""
        )
        joins.append(
            """LEFT JOIN pyramid_core_dedup core
              ON core.SKU = TRIM(REGEXP_REPLACE(txn.SKU_NUMBER::VARCHAR, '^0+', ''))"""
        )
        brand_filter = """AND (p.p_brand = 'ALL' OR UPPER(COALESCE(core.UNIFIED_BRAND_NAME, core.BRAND_NAME, 'Unknown')) IN (
                SELECT TRIM(VALUE::STRING) FROM TABLE(SPLIT_TO_TABLE(p.p_brand, '|'))))"""
        if brand_exclude_vals:
            excl_sql = ", ".join(f"'{_escape_sql(v)}'" for v in brand_exclude_vals)
            brand_filter += f"""
            AND UPPER(COALESCE(core.UNIFIED_BRAND_NAME, core.BRAND_NAME, 'Unknown')) NOT IN ({excl_sql})"""
        vendor_filter = """AND (p.p_unified_vendor_name = 'ALL' OR UPPER(COALESCE(core.UNIFIED_VENDOR_NAME, 'Unknown')) IN (
                SELECT TRIM(VALUE::STRING) FROM TABLE(SPLIT_TO_TABLE(p.p_unified_vendor_name, '|'))))"""
    else:
        brand_filter = ""
        vendor_filter = ""

    if need_hrc:
        class_num_prefilter = ""
        if p_class_num != "ALL":
            nums_sql = ", ".join(
                f"'{_escape_sql(n)}'" for n in p_class_num.split("|") if n.strip()
            )
            class_num_prefilter = f"""
          AND (
              TRIM(COALESCE(class_id::VARCHAR, '')) IN ({nums_sql})
              OR TRIM(COALESCE(sa_class_id::VARCHAR, '')) IN ({nums_sql})
              OR TRIM(COALESCE(pph_class_id::VARCHAR, '')) IN ({nums_sql})
          )"""
        ctes.append(
            f"""
,
pyramid_hrc_dedup AS (
    SELECT TRIM(REGEXP_REPLACE(sku::VARCHAR, '^0+', '')) AS sku_num,
        division_name, class_name, pph_class_name,
        class_id, sa_class_id, pph_class_id
    FROM (
        SELECT sku, division_name, class_name, pph_class_name,
            class_id, sa_class_id, pph_class_id,
            ROW_NUMBER() OVER (
                PARTITION BY TRIM(REGEXP_REPLACE(sku::VARCHAR, '^0+', ''))
                ORDER BY class_name, pph_class_name, division_name
            ) AS rn
        FROM CAP.PRD_USD_OPV.PYRAMID_PDT_HRC_V
        WHERE sku IS NOT NULL
        {class_num_prefilter}
    ) WHERE rn = 1
)"""
        )
        join_type = "INNER" if (p_class != "ALL" or p_class_num != "ALL") else "LEFT"
        joins.append(
            f"""{join_type} JOIN pyramid_hrc_dedup hrc
              ON hrc.sku_num = TRIM(REGEXP_REPLACE(txn.SKU_NUMBER::VARCHAR, '^0+', ''))"""
        )
        if p_class_num != "ALL" and p_class == "ALL":
            # Class IDs already constrained in the CTE; no need to re-test on each row.
            class_filter = ""
        else:
            class_filter = """AND (
                (p.p_class = 'ALL' AND p.p_class_num = 'ALL')
                OR (p.p_class <> 'ALL' AND UPPER(COALESCE(hrc.CLASS_NAME, hrc.PPH_CLASS_NAME, 'Unknown')) IN (
                    SELECT TRIM(VALUE::STRING) FROM TABLE(SPLIT_TO_TABLE(p.p_class, '|'))))
                OR (p.p_class_num <> 'ALL' AND (
                    TRIM(COALESCE(hrc.CLASS_ID::VARCHAR, '')) IN (
                        SELECT TRIM(VALUE::STRING) FROM TABLE(SPLIT_TO_TABLE(p.p_class_num, '|')))
                    OR TRIM(COALESCE(hrc.SA_CLASS_ID::VARCHAR, '')) IN (
                        SELECT TRIM(VALUE::STRING) FROM TABLE(SPLIT_TO_TABLE(p.p_class_num, '|')))
                    OR TRIM(COALESCE(hrc.PPH_CLASS_ID::VARCHAR, '')) IN (
                        SELECT TRIM(VALUE::STRING) FROM TABLE(SPLIT_TO_TABLE(p.p_class_num, '|')))
                ))
            )"""
        if p_division != "ALL":
            division_filter = """AND (p.p_division = 'ALL' OR UPPER(COALESCE(hrc.DIVISION_NAME, 'Unknown')) IN (
                SELECT TRIM(VALUE::STRING) FROM TABLE(SPLIT_TO_TABLE(p.p_division, '|'))))"""
        else:
            division_filter = ""
    else:
        class_filter = ""
        division_filter = ""

    if need_prod:
        joins.append(
            """LEFT JOIN CAP.PRD_CONTR_DMV.D_US_CONTR_PDT_A_V prod
              ON txn.ACT_SHIP_PDT_KY = prod.PDT_KY AND prod.SRC_SYS_CD IN ('08', '16')"""
        )
        dept_filter = """AND (p.p_dept = 'ALL' OR UPPER(COALESCE(
                IFF(UPPER(prod.PDT_DPT_SRC_DSCR) = 'FOOD AND BREAKROOM', 'FOOD & BREAKROOM', prod.PDT_DPT_SRC_DSCR),
                'Unknown')) IN (SELECT TRIM(VALUE::STRING) FROM TABLE(SPLIT_TO_TABLE(p.p_dept, '|'))))"""
    else:
        dept_filter = ""

    # Prefer INNER JOIN PRODUCT_MASTER for dept_id filters instead of IN (subquery).
    dept_ids = _as_list(
        params.get("corp_department_ids")
        or params.get("dept_id_list")
        or params.get("hierarchy_corp_department_ids")
    )
    sku_filter = sql_params.get("sku_filter", "")
    if dept_ids:
        table, exclude = _product_master_base_clause(config)
        ids_sql = ", ".join(str(int(d)) for d in dept_ids)
        joins.append(
            f"""INNER JOIN {table} pm_dept
              ON CAST(pm_dept.sku_num AS VARCHAR)
               = CAST(TRIM(REGEXP_REPLACE(txn.SKU_NUMBER::VARCHAR, '^0+', '')) AS VARCHAR)
             AND pm_dept.HIERARCHY_CORP_DEPARTMENT_ID IN ({ids_sql})
             AND pm_dept.sku_num NOT LIKE '{_escape_sql(exclude)}'"""
        )
        # Drop the IN (PRODUCT_MASTER ...) clause — the join replaces it.
        sku_filter = _build_sku_filter_clause(
            config, "SA", params, include_dept_ids=False
        )

    return {
        "sa_extra_ctes": "".join(ctes),
        "sa_joins": ("\n          " + "\n          ".join(joins)) if joins else "",
        "brand_filter": brand_filter,
        "vendor_filter": vendor_filter,
        "dept_filter": dept_filter,
        "division_filter": division_filter,
        "class_filter": class_filter,
        "sku_filter": sku_filter,
    }


def _build_vendor_exclude_filter(channel: str, params: Dict[str, Any]) -> str:
    """
    NOT EXISTS clause implementing the vendor_exclude filter (see
    _parse_vendor_exclude_filter): removes any customer who has purchased a
    SKU from the listed vendor(s), checked across the channel's purchase
    history independent of this audience's other filters (department, class,
    brand, etc.).

    Bound to vendor_exclude_lookback_months when set; otherwise falls back to
    the audience's own lookback_months (same window as the inclusion side);
    unbounded (full history) only if neither is present.
    """
    # Phrase-aware: unified vendor names can contain spaces / & (do not use _as_list,
    # which would split "KIMBERLY CLARK PROFESSIONAL" into three separate tokens).
    vendors = [
        v.strip().upper()
        for v in _parse_phrase_list(params.get("vendor_exclude"))
        if v.strip()
    ]
    if not vendors:
        return ""
    vendor_sql = ", ".join(f"'{_escape_sql(v)}'" for v in vendors)

    lookback_raw = params.get("vendor_exclude_lookback_months") or params.get("lookback_months")
    lookback_months: Optional[int] = None
    if lookback_raw is not None:
        try:
            candidate = int(lookback_raw)
        except (TypeError, ValueError) as exc:
            raise ValueError(
                f"vendor_exclude_lookback_months must be an integer; got {lookback_raw!r}"
            ) from exc
        if candidate > 0:
            lookback_months = candidate

    if channel == "DOTCOM":
        lookback_clause = (
            f"AND vex.SALES_VISIT_DATE >= DATEADD(MONTH, -{lookback_months}, CURRENT_DATE())"
            if lookback_months else ""
        )
        return f"""
            AND NOT EXISTS (
                SELECT 1
                FROM CAP.PRD_MKTG_BIV.SVL_CPN_ALLOC_SUMMARY vex
                INNER JOIN CAP.PRD_MKTG_BIV.ITEM vex_itm ON vex.ITEM_ID = vex_itm.ITEM_ID
                INNER JOIN pyramid_dedup vex_pyr
                    ON vex_pyr.SKU = TRIM(COALESCE(vex.SKU_NUM, vex_itm.SKU_NUM)::VARCHAR)
                WHERE vex.PRIMARY_PERSON_ID = txn.PRIMARY_PERSON_ID
                  AND vex.SRW_ACCOUNT_NUM <> '4919833949'
                  {lookback_clause}
                  AND UPPER(COALESCE(vex_pyr.UNIFIED_VENDOR_NAME, 'Unknown')) IN ({vendor_sql})
            )"""

    lookback_clause = (
        f"AND vex.ORD_TMS >= DATEADD(MONTH, -{lookback_months}, CURRENT_DATE())"
        if lookback_months else ""
    )
    return f"""
        AND NOT EXISTS (
            SELECT 1
            FROM CAP.PRD_CONTR_DMV.F_SHIP_LN_ALL_V vex
            INNER JOIN (
                SELECT sku, unified_vendor_name
                FROM (
                    SELECT sku, unified_vendor_name,
                        ROW_NUMBER() OVER (
                            PARTITION BY sku
                            ORDER BY unified_vendor_name, brand_name
                        ) AS rn
                    FROM CAP.PRD_USD_OPV.PYRAMID_PDT_CORE_V
                    WHERE sku IS NOT NULL AND unified_vendor_name IS NOT NULL
                ) WHERE rn = 1
            ) vex_core
                ON vex_core.SKU = TRIM(REGEXP_REPLACE(vex.SKU_NUMBER::VARCHAR, '^0+', ''))
            WHERE vex.MSTR_CUST_NMB = txn.MSTR_CUST_NMB
              AND vex.SRC_SYS_CD IN ('08', '16')
              AND vex.STD_FINL_FILTER_IND = 'N'
              AND vex.TRN_TYP_CD = 'SALE'
              AND UPPER(COALESCE(vex.PRMRY_PDT_CAT_DSCR, '')) <> 'PROMO'
              {lookback_clause}
              AND UPPER(COALESCE(vex_core.UNIFIED_VENDOR_NAME, 'Unknown')) IN ({vendor_sql})
        )"""


def _build_sku_filter_clause(
    config: Dict[str, Any],
    channel: str,
    params: Dict[str, Any],
    *,
    include_dept_ids: bool = True,
) -> str:
    """Build SKU filter — explicit list and/or corp department IDs via PRODUCT_MASTER."""
    clauses: List[str] = []
    skus = _as_list(params.get("sku_list") or params.get("sku_number") or params.get("skus"))
    if skus:
        sku_values = ", ".join(f"'{_escape_sql(s)}'" for s in skus)
        if channel == "DOTCOM":
            clauses.append(
                f"AND CAST(COALESCE(txn.SKU_NUM, itm.SKU_NUM) AS VARCHAR) IN ({sku_values})"
            )
        else:
            clauses.append(
                f"AND TRIM(REGEXP_REPLACE(txn.SKU_NUMBER::VARCHAR, '^0+', '')) IN ({sku_values})"
            )

    # DOTCOM dept/eco PRODUCT_MASTER filters use sku_master_cte + sku_master_join instead.
    if channel != "DOTCOM":
        dept_ids = _as_list(
            params.get("corp_department_ids")
            or params.get("dept_id_list")
            or params.get("hierarchy_corp_department_ids")
        )
        if include_dept_ids and dept_ids:
            subquery = _build_product_master_sku_subquery(config, dept_ids)
            clauses.append(
                f"AND CAST(TRIM(REGEXP_REPLACE(txn.SKU_NUMBER::VARCHAR, '^0+', '')) AS VARCHAR) IN ({subquery})"
            )

        has_eco_id = _is_yes_flag(params.get("has_eco_id"), default=False)
        eco_id_values = _as_list(params.get("eco_id_values"))
        if has_eco_id or eco_id_values:
            subquery = _build_product_master_eco_subquery(
                config, has_eco_id=has_eco_id, eco_id_values=eco_id_values or None
            )
            clauses.append(
                f"AND CAST(TRIM(REGEXP_REPLACE(txn.SKU_NUMBER::VARCHAR, '^0+', '')) AS VARCHAR) IN ({subquery})"
            )

    return "\n            ".join(clauses)


def _normalize_buyer_strategy(params: Dict[str, Any], config: Dict[str, Any]) -> str:
    """Map buyer_strategy / legacy buyer_type strings to a strategy key."""
    raw = (
        params.get("buyer_strategy")
        or params.get("buyer_type")
        or config.get("parameters", {}).get("defaults", {}).get("buyer_strategy", "active")
    )
    normalized = str(raw).strip().lower().replace(" ", "_").replace("-", "_")
    aliases = {
        "active_buyer": "active",
        "active": "active",
        "lapsed_buyer": "lapsed",
        "lapsed": "lapsed",
        "new_buyer": "new",
        "new": "new",
        "new_and_young": "new_and_young",
        "eol_buyer": "active",
        "eol": "active",
        "active_purchasers": "active",
        "rule": "active",
        "master_customer": "master_customer_list",
        "master_customer_list": "master_customer_list",
        "custom_list": "master_customer_list",
        "vertical_market": "vertical_market",
        "vertical": "vertical_market",
        "firmographic": "vertical_market",
    }
    strategy = aliases.get(normalized, normalized)
    if strategy not in config.get("buyer_strategies", {}):
        supported = ", ".join(config.get("buyer_strategies", {}).keys())
        raise ValueError(f"Unsupported buyer_strategy '{raw}'. Supported: {supported}")
    return strategy


def _build_sql_params(config: Dict[str, Any], params: Dict[str, Any]) -> Dict[str, str]:
    """Build SQL placeholders for the channel base_query template."""
    defaults = config.get("parameters", {}).get("defaults", {})
    channel = str(params.get("channel", "")).upper()
    strategy = _normalize_buyer_strategy(params, config)
    strategy_cfg = config.get("buyer_strategies", {}).get(strategy, {})
    start_dt, end_dt = _resolve_date_bounds(params, strategy, strategy_cfg, defaults)
    sku_master_join = ""
    class_filter = ""
    if channel == "DOTCOM":
        _, sku_master_join = _build_dotcom_sku_master_cte_and_join(config, params)
        class_filter = _build_dotcom_class_filter_clause(
            _normalize_filter_value(
                params.get("class_name") or params.get("class")
                or defaults.get("p_class")
            ),
            _normalize_class_num_value(
                params.get("class_num")
                or params.get("class_numbers")
                or params.get("class_id")
                or params.get("class_ids")
                or defaults.get("p_class_num")
            ),
        )
    sku_filter = _build_sku_filter_clause(config, channel, params)
    visit_type_filter = _build_visit_type_filter(params) if channel == "DOTCOM" else ""
    vendor_exclude_filter = _build_vendor_exclude_filter(channel, params)

    sql_params = {
        "start_dt": start_dt,
        "end_dt": end_dt,
        "grain": str(params.get("grain", defaults.get("grain", "MONTH"))).upper(),
        "p_primary_category": _normalize_filter_value(
            params.get("primary_category") or params.get("category") or defaults.get("p_primary_category")
        ),
        "p_division": _normalize_filter_value(params.get("division") or defaults.get("p_division")),
        "p_brand": _normalize_filter_value(params.get("brand") or defaults.get("p_brand")),
        "p_unified_vendor_name": _normalize_filter_value(
            params.get("vendor") or params.get("unified_vendor_name") or defaults.get("p_unified_vendor_name")
        ),
        "p_dept": _normalize_filter_value(
            params.get("department") or params.get("dept") or defaults.get("p_dept")
        ),
        "p_class": _normalize_filter_value(
            params.get("class_name") or params.get("class") or defaults.get("p_class")
        ),
        "p_class_num": _normalize_class_num_value(
            params.get("class_num")
            or params.get("class_numbers")
            or params.get("class_id")
            or params.get("class_ids")
            or defaults.get("p_class_num")
        ),
        "sku_filter": sku_filter,
        "class_filter": class_filter,
        "sku_master_join": sku_master_join,
        "visit_type_filter": visit_type_filter,
        "vendor_exclude_filter": vendor_exclude_filter,
        "date_filter": "",
        # SA optional-join placeholders (unused by DOTCOM templates).
        "sa_extra_ctes": "",
        "sa_joins": "",
        "brand_filter": "",
        "vendor_filter": "",
        "dept_filter": "",
        "division_filter": "",
    }
    if channel == "SA":
        sql_params.update(_build_sa_base_query_fragments(config, params, sql_params))
    return sql_params


def _build_base_query(channel: str, config: Dict[str, Any], sql_params: Dict[str, str], date_filter: str = "") -> str:
    """Format channel base_query from context.config custom_audience.{sa|dotcom}.base_query."""
    params = {**sql_params, "date_filter": date_filter}
    return _format_sql_parameters(_get_channel_sql_template(channel, "base_query"), params)


def _build_lapsed_date_filters(
    params: Dict[str, Any],
    strategy_cfg: Dict[str, Any],
    defaults: Dict[str, Any],
    channel_key: str,
) -> Tuple[str, str]:
    """Historical and recent date filter clauses for lapsed EXCEPT logic."""
    lapsed = _get_lapsed_window(params, strategy_cfg, defaults)
    anchor = lapsed["anchor_date"]
    if lapsed["unit"] == "years":
        hist_tpl = strategy_cfg["historical_date_filter_years"][channel_key]
        recent_tpl = strategy_cfg["recent_date_filter_years"][channel_key]
        hist_filter = hist_tpl.format(
            lapsed_inner_years=lapsed["inner"],
            lapsed_outer_years=lapsed["outer"],
            anchor_date=anchor,
        )
        recent_filter = recent_tpl.format(
            lapsed_inner_years=lapsed["inner"],
            anchor_date=anchor,
        )
    else:
        hist_filter = strategy_cfg["historical_date_filter"][channel_key].format(
            lapsed_inner_months=lapsed["inner"],
            lapsed_outer_months=lapsed["outer"],
            anchor_date=anchor,
        )
        recent_filter = strategy_cfg["recent_date_filter"][channel_key].format(
            lapsed_inner_months=lapsed["inner"],
            anchor_date=anchor,
        )
    return hist_filter, recent_filter


def _get_selection_mode(strategy_cfg: Dict[str, Any], strategy: str) -> str:
    """Resolve YAML selection_mode for a buyer strategy (config-driven dispatch key)."""
    raw = strategy_cfg.get("selection_mode") or strategy
    mode = str(raw).strip().lower().replace(" ", "_").replace("-", "_")
    return _SELECTION_MODE_ALIASES.get(mode, mode)


def _build_lapsed_except_selection(
    channel_upper: str,
    config: Dict[str, Any],
    params: Dict[str, Any],
    strategy_cfg: Dict[str, Any],
    sql_params: Dict[str, str],
) -> str:
    """Lapsed customers via one base scan: purchased in outer window, not in inner window."""
    defaults = config.get("parameters", {}).get("defaults", {})
    lapsed = _get_lapsed_window(params, strategy_cfg, defaults)
    # sql_params start_dt/end_dt already span the full outer window for lapsed_except.
    base = _build_base_query(channel_upper, config, sql_params, "")
    unit = "YEAR" if lapsed["unit"] == "years" else "MONTH"
    return f"""
SELECT CUSTOMER_ID
FROM ({base}) t
GROUP BY CUSTOMER_ID
HAVING MAX(TRANSACTION_DATE) < DATEADD({unit}, -{lapsed["inner"]}, {lapsed["anchor_date"]})
""".strip()


def _build_first_purchase_selection(
    channel_upper: str,
    config: Dict[str, Any],
    strategy_cfg: Dict[str, Any],
    sql_params: Dict[str, str],
    params: Dict[str, Any],
) -> str:
    """Customers whose first qualifying purchase falls within lookback (first_purchase mode)."""
    lookback_param = strategy_cfg.get("lookback_param", "lookback_months")
    lookback = int(
        params.get(lookback_param, strategy_cfg.get("default_lookback_months", 12))
    )
    new_since = f"DATEADD(MONTH, -{lookback}, CURRENT_DATE())"
    base = _build_base_query(channel_upper, config, sql_params)
    return f"""
SELECT CUSTOMER_ID FROM (
    SELECT CUSTOMER_ID, MIN(TRANSACTION_DATE) AS first_purchase
    FROM ({base}) txns
    GROUP BY CUSTOMER_ID
) fp
WHERE first_purchase >= {new_since}
""".strip()


def _build_template_customer_selection(
    channel_upper: str,
    config: Dict[str, Any],
    params: Dict[str, Any],
    strategy_cfg: Dict[str, Any],
    sql_params: Dict[str, str],
) -> str:
    """Render customer_selection_template from YAML with base_query placeholders."""
    template = strategy_cfg.get("customer_selection_template")
    if not template or not str(template).strip():
        raise ValueError(
            f"selection_mode 'template' requires customer_selection_template in buyer_strategies config"
        )
    defaults = config.get("parameters", {}).get("defaults", {})
    channel_key = channel_upper.lower()
    base = _build_base_query(channel_upper, config, sql_params)
    context: Dict[str, Any] = {
        "base_query": base,
        "historical_query": base,
        "recent_query": base,
    }
    if strategy_cfg.get("historical_date_filter"):
        hist_filter, recent_filter = _build_lapsed_date_filters(
            params, strategy_cfg, defaults, channel_key
        )
        context["historical_query"] = _build_base_query(
            channel_upper, config, sql_params, hist_filter
        )
        context["recent_query"] = _build_base_query(
            channel_upper, config, sql_params, recent_filter
        )
    return _qualify_edh_sql(
        _format_sql_parameters(str(template), {**sql_params, **context, **params})
    )


def _apply_param_resolver(
    config: Dict[str, Any],
    params: Dict[str, Any],
    strategy_cfg: Dict[str, Any],
) -> Dict[str, Any]:
    """Apply YAML-defined param resolver (e.g. rolling_txn_window) before standalone SQL."""
    resolver_key = strategy_cfg.get("param_resolver")
    if not resolver_key:
        return dict(params)

    resolver_cfg = config.get("param_resolvers", {}).get(resolver_key, {})
    if not resolver_cfg:
        raise ValueError(
            f"param_resolver '{resolver_key}' not found in custom_audience.param_resolvers"
        )

    resolved = dict(params)
    if resolver_key == "rolling_txn_window":
        type_key = strategy_cfg.get("param_resolver_audience_type", "new_and_young")
        type_defaults = _expand_audience_type_defaults(
            config.get("audience_type_defaults", {}).get(type_key, {})
        )
        lookback_param = resolver_cfg.get("lookback_months_param", "new_young_lookback_months")
        inner_param = resolver_cfg.get("inner_months_param", "new_customer_months")
        txn_param = resolver_cfg.get("txn_start_date_param", "txn_start_date")
        ym_param = resolver_cfg.get("min_txn_yearmonth_param", "min_txn_start_yearmonth")
        lookback = int(
            resolved.get(lookback_param)
            or type_defaults.get(lookback_param)
            or resolver_cfg.get("default_lookback_months", 24)
        )
        inner_months = int(
            resolved.get(inner_param)
            or type_defaults.get(inner_param)
            or resolver_cfg.get("default_inner_months", 12)
        )
        if not resolved.get(txn_param):
            resolved[txn_param] = _shift_calendar_months(
                date.today(), -lookback
            ).strftime("%Y-%m-%d")
            logger.info(
                "Computed %s from %d-month lookback: %s",
                txn_param, lookback, resolved[txn_param],
            )
        if not resolved.get(ym_param):
            txn_start = datetime.strptime(resolved[txn_param], "%Y-%m-%d").date()
            new_window_start = _shift_calendar_months(txn_start, lookback - inner_months)
            resolved[ym_param] = f"{new_window_start.year}{new_window_start.month:02d}"
            logger.info(
                "Computed %s from txn window (%d/%d mo): %s",
                ym_param, lookback, inner_months, resolved[ym_param],
            )
        return resolved

    raise ValueError(
        f"Unsupported param_resolver '{resolver_key}'. "
        f"Add implementation in _apply_param_resolver or use a supported resolver from param_resolvers."
    )


_PRODUCT_CATEGORY_ALIASES_FALLBACK = {
    "jansan": "JanSan and Facility Supplies",
    "jan_san": "JanSan and Facility Supplies",
    "jan san": "JanSan and Facility Supplies",
    "breakroom": "Breakroom",
    "food_breakroom": "Food & Breakroom",
    "food & breakroom": "Food & Breakroom",
}


def _resolve_product_category(value: str, config: Optional[Dict[str, Any]] = None) -> str:
    """Map short category keys to SA PRMRY_PDT_CAT_DSCR values (YAML-driven)."""
    text = str(value).strip()
    aliases = {}
    if config:
        aliases = config.get("product_category_aliases", {}) or {}
    if not aliases:
        aliases = _PRODUCT_CATEGORY_ALIASES_FALLBACK
    normalized_aliases = {str(k).lower(): v for k, v in aliases.items()}
    return normalized_aliases.get(text.lower(), text)


def _apply_product_category_wildcard(
    sql_params: Dict[str, Any],
    resolved: Dict[str, Any],
    strategy_cfg: Dict[str, Any],
    config: Dict[str, Any],
) -> None:
    """Expand product_category to ILIKE wildcard pattern when configured on the strategy."""
    if not strategy_cfg.get("product_category_wildcard") or not resolved.get("product_category"):
        return
    product_category = _resolve_product_category(resolved["product_category"], config)
    sql_params["product_category"] = (
        product_category if "%" in product_category else f"%{product_category}%"
    )


def _build_standalone_customer_selection(
    config: Dict[str, Any],
    params: Dict[str, Any],
    strategy_cfg: Dict[str, Any],
    *,
    strategy: Optional[str] = None,
) -> str:
    """Build customer_id selection SQL from standalone_queries YAML template."""
    query_key = (
        strategy_cfg.get("customer_selection_key")
        or strategy_cfg.get("standalone_query_key")
        or strategy
    )
    if not query_key:
        raise ValueError(
            "standalone customer selection requires customer_selection_key or "
            "standalone_query_key in buyer_strategies config"
        )
    template = _get_context_config("custom_audience", "standalone_queries", query_key)
    if not template or not str(template).strip():
        raise ValueError(
            f"context.config custom_audience.standalone_queries.{query_key} not found"
        )

    resolved = _apply_param_resolver(config, params, strategy_cfg)
    required = strategy_cfg.get("required_params", [])
    missing = [p for p in required if resolved.get(p) is None]
    if missing:
        raise ValueError(
            f"Missing required parameters for {query_key}: {missing}"
        )

    sql_params: Dict[str, Any] = dict(resolved)
    sql_params.setdefault("industry_filter", "")
    sql_params.setdefault("vendor_purchase_filter", "")
    sql_params.setdefault("decision_maker_filter", "")
    if str(query_key).strip().lower() == "vertical_market":
        _ensure_vertical_market_sql_params(sql_params)
    _apply_product_category_wildcard(sql_params, resolved, strategy_cfg, config)
    query = _format_sql_parameters(str(template), sql_params)
    return _qualify_edh_sql(query)


def _build_dotcom_visit_aware_selection(
    config: Dict[str, Any],
    params: Dict[str, Any],
    strategy: str,
    strategy_cfg: Dict[str, Any],
    sql_params: Dict[str, str],
) -> str:
    """DOTCOM customer selection with Online / Retail / Omni (D-R) visit labels."""
    defaults = config.get("parameters", {}).get("defaults", {})
    channel_key = "dotcom"
    mode = _get_selection_mode(strategy_cfg, strategy)

    if mode == "distinct":
        base = _build_base_query("DOTCOM", config, sql_params)
        return f"""
WITH txns AS ({base}),
flags AS (
    SELECT CUSTOMER_ID,
        MAX(CASE WHEN VISIT_TYPE_CODE = 'D' THEN 1 ELSE 0 END) AS has_d,
        MAX(CASE WHEN VISIT_TYPE_CODE = 'R' THEN 1 ELSE 0 END) AS has_r
    FROM txns
    GROUP BY CUSTOMER_ID
)
SELECT CUSTOMER_ID,
    CASE WHEN has_d = 1 AND has_r = 1 THEN 'D-R'
         WHEN has_d = 1 THEN 'D'
         ELSE 'R' END AS VISIT_TYPE_CODE
FROM flags
""".strip()

    if mode == "lapsed_except":
        hist_filter, recent_filter = _build_lapsed_date_filters(
            params, strategy_cfg, defaults, channel_key
        )
        historical = _build_base_query("DOTCOM", config, sql_params, hist_filter)
        recent = _build_base_query("DOTCOM", config, sql_params, recent_filter)
        return f"""
WITH hist AS ({historical}),
recent AS (SELECT DISTINCT CUSTOMER_ID FROM ({recent}) r),
lapsed AS (
    SELECT DISTINCT h.CUSTOMER_ID FROM hist h
    EXCEPT
    SELECT CUSTOMER_ID FROM recent
),
flags AS (
    SELECT h.CUSTOMER_ID,
        MAX(CASE WHEN h.VISIT_TYPE_CODE = 'D' THEN 1 ELSE 0 END) AS has_d,
        MAX(CASE WHEN h.VISIT_TYPE_CODE = 'R' THEN 1 ELSE 0 END) AS has_r
    FROM hist h
    INNER JOIN lapsed l ON h.CUSTOMER_ID = l.CUSTOMER_ID
    GROUP BY h.CUSTOMER_ID
)
SELECT CUSTOMER_ID,
    CASE WHEN has_d = 1 AND has_r = 1 THEN 'D-R'
         WHEN has_d = 1 THEN 'D'
         ELSE 'R' END AS VISIT_TYPE_CODE
FROM flags
""".strip()

    raise ValueError(f"Visit-type split not supported for selection_mode '{mode}'")


def _build_customer_selection(channel: str, config: Dict[str, Any], params: Dict[str, Any]) -> str:
    """Apply YAML-configured buyer strategy (selection_mode) on top of base transaction query."""
    channel_upper = channel.upper()
    strategy = _normalize_buyer_strategy(params, config)
    strategy_cfg = config["buyer_strategies"][strategy]
    sql_params = _build_sql_params(config, {**params, "channel": channel_upper})
    mode = _get_selection_mode(strategy_cfg, strategy)

    if params.get("output_split_visit_type") and channel_upper == "DOTCOM":
        return _build_dotcom_visit_aware_selection(
            config, params, strategy, strategy_cfg, sql_params
        )

    if mode == "distinct":
        return f"SELECT DISTINCT CUSTOMER_ID FROM ({_build_base_query(channel_upper, config, sql_params)}) b"

    if mode == "lapsed_except":
        return _build_lapsed_except_selection(
            channel_upper, config, params, strategy_cfg, sql_params
        )

    if mode == "first_purchase":
        return _build_first_purchase_selection(
            channel_upper, config, strategy_cfg, sql_params, params
        )

    if mode == "standalone_query":
        return _build_standalone_customer_selection(config, params, strategy_cfg, strategy=strategy)

    if mode == "template":
        return _build_template_customer_selection(
            channel_upper, config, params, strategy_cfg, sql_params
        )

    raise ValueError(
        f"Unsupported selection_mode '{mode}' for buyer_strategy '{strategy}'. "
        f"Add selection_mode to custom_audience_source.yml buyer_strategies.{strategy}"
    )


def _assemble_composed_audience_query(
    channel: str,
    config: Dict[str, Any],
    customer_selection: str,
    include_visit_type: bool = False,
    *,
    sql_suppression: bool = True,
    max_emails: Optional[int] = None,
    max_emails_per_customer: Optional[int] = None,
) -> str:
    """Compose customer selection + email mapping + optional SQL suppression.

    max_emails_per_customer:
        Cap emails per CUSTOMER_ID inside SA email_mapping (default 1000).
    max_emails:
        Optional audience-wide distinct-email cap applied after suppression.
    """
    channel_key = channel.lower()
    per_customer_limit = 1000 if max_emails_per_customer is None else int(max_emails_per_customer)
    if per_customer_limit < 1:
        raise ValueError(f"max_emails_per_customer must be >= 1; got {per_customer_limit}")

    extra_cols = ["CUSTOMER_ID"]
    if include_visit_type and channel.upper() == "DOTCOM":
        extra_cols.append("VISIT_TYPE_CODE")
        email_query = f"""
WITH filtered_customers AS (
    SELECT CUSTOMER_ID, VISIT_TYPE_CODE FROM ({customer_selection}) cs
),
resolved_emails AS (
    SELECT DISTINCT fc.CUSTOMER_ID, LOWER(pp.email_address) AS EMAIL, fc.VISIT_TYPE_CODE
    FROM filtered_customers fc
    INNER JOIN CAP.PRD_MKTG_BIV.PERSON_PROFILE pp
        ON fc.CUSTOMER_ID = pp.person_id::VARCHAR
    WHERE pp.email_address IS NOT NULL
      AND pp.email_address NOT ILIKE '%@staples.%'
      AND pp.email_address NOT ILIKE '%staples.com%'
)
SELECT DISTINCT CUSTOMER_ID, EMAIL, VISIT_TYPE_CODE FROM resolved_emails WHERE EMAIL IS NOT NULL
""".strip()
    else:
        email_query = _get_channel_sql_template(channel, "email_mapping").format(
            customer_selection=customer_selection,
            max_emails_per_customer=per_customer_limit,
        )

    extra_select = "".join(f", e.{col}" for col in extra_cols)
    extra_list = "".join(f", {col}" for col in extra_cols)
    suppression_sql = _get_plain_suppression_subquery() if sql_suppression else ""

    if suppression_sql:
        composed = f"""
SELECT DISTINCT e.EMAIL{extra_select}
FROM ({email_query}) e
WHERE NOT EXISTS (
    SELECT 1 FROM ({suppression_sql}) sup WHERE sup.EMAIL = LOWER(e.EMAIL)
)
""".strip()
    else:
        composed = f"SELECT DISTINCT EMAIL{extra_list} FROM ({email_query}) e WHERE EMAIL IS NOT NULL"

    if max_emails is not None:
        limit = int(max_emails)
        if limit < 1:
            raise ValueError(f"max_emails must be >= 1; got {limit}")
        composed = f"""
SELECT EMAIL{extra_list}
FROM ({composed}) capped
QUALIFY ROW_NUMBER() OVER (ORDER BY EMAIL) <= {limit}
""".strip()

    return _qualify_edh_sql(composed)


_FILTER_PARAM_ALIASES = {
    "sku_list": ("sku_list", "skus", "sku_number"),
    "vendor": ("vendor", "unified_vendor_name"),
    "brand": ("brand",),
    "department": ("department", "dept"),
    "division": ("division",),
    "primary_category": ("primary_category", "category"),
}


def _get_filter_param_value(params: Dict[str, Any], key: str) -> Any:
    """Return a filter param when set to a concrete value (not ALL/empty)."""
    for alias in _FILTER_PARAM_ALIASES.get(key, (key,)):
        value = params.get(alias)
        if value is None:
            continue
        text = str(value).strip()
        if text and text.upper() != "ALL":
            return value
    return None


def _get_filter_tokens(value: Any) -> List[str]:
    """Normalize a filter value to uppercase tokens, dropping ALL."""
    return [
        token.strip().upper()
        for token in _as_list(value)
        if token.strip() and token.strip().upper() != "ALL"
    ]


def _normalize_sku_lookup_key(sku: str) -> str:
    return re.sub(r"^0+", "", str(sku).strip())


def _spark_row_as_dict(row: Any) -> Dict[str, Any]:
    """Normalize a Spark SQL row to a lowercase-key dict (Snowflake may return upper-case columns)."""
    if hasattr(row, "asDict"):
        return {str(k).lower(): v for k, v in row.asDict().items()}
    try:
        return {f"col_{i}": row[i] for i in range(len(row))}
    except TypeError:
        return {"col_0": row}


def _rule_filters_are_active(params: Dict[str, Any], when: List[str]) -> bool:
    return all(_get_filter_param_value(params, key) is not None for key in when)


def _fetch_pyramid_sku_attributes(
    handler_type: str,
    skus: List[str],
    rule_cfg: Dict[str, Any],
) -> Dict[str, str]:
    """Lookup SKU -> attribute from pyramid (deduped by normalized SKU)."""
    if not skus:
        return {}
    table = rule_cfg.get("lookup_table", "CAP.PRD_USD_OPV.PYRAMID_PDT_CORE_V")
    sku_col = rule_cfg.get("sku_column", "sku")
    attr_col = rule_cfg.get("attribute_column", "unified_vendor_name")
    sku_norms = sorted({_normalize_sku_lookup_key(sku) for sku in skus if str(sku).strip()})
    sku_sql = ", ".join(f"'{_escape_sql(s)}'" for s in sku_norms)
    sql = f"""
SELECT sku_norm, attr_val
FROM (
    SELECT TRIM(REGEXP_REPLACE({sku_col}::VARCHAR, '^0+', '')) AS sku_norm,
           UPPER(TRIM({attr_col}::VARCHAR)) AS attr_val,
           ROW_NUMBER() OVER (
               PARTITION BY TRIM(REGEXP_REPLACE({sku_col}::VARCHAR, '^0+', ''))
               ORDER BY {attr_col}
           ) AS rn
    FROM {table}
    WHERE TRIM(REGEXP_REPLACE({sku_col}::VARCHAR, '^0+', '')) IN ({sku_sql})
      AND {attr_col} IS NOT NULL
) dedup
WHERE rn = 1
""".strip()
    df = _execute_sql_query(handler_type, sql)
    mapping: Dict[str, str] = {}
    for row in df.collect():
        row_dict = _spark_row_as_dict(row)
        mapping[str(row_dict["sku_norm"])] = str(row_dict["attr_val"])
    return mapping


def _fetch_pyramid_attribute_values(
    handler_type: str,
    scope_values: List[str],
    rule_cfg: Dict[str, Any],
) -> List[str]:
    """Distinct attribute values for rows matching a scope column (e.g. vendor -> brands)."""
    table = rule_cfg.get("lookup_table", "CAP.PRD_USD_OPV.PYRAMID_PDT_CORE_V")
    scope_col = rule_cfg.get("scope_column", "unified_vendor_name")
    attr_col = rule_cfg.get("attribute_column", "unified_brand_name")
    scope_sql = ", ".join(f"'{_escape_sql(v)}'" for v in scope_values)
    sql = f"""
SELECT DISTINCT UPPER(TRIM({attr_col}::VARCHAR)) AS attr_val
FROM {table}
WHERE UPPER(TRIM({scope_col}::VARCHAR)) IN ({scope_sql})
  AND {attr_col} IS NOT NULL
""".strip()
    df = _execute_sql_query(handler_type, sql)
    values: List[str] = []
    for row in df.collect():
        row_dict = _spark_row_as_dict(row)
        values.append(str(row_dict.get("attr_val") or row_dict.get("col_0")))
    return values


def _validate_sku_attribute_rule(
    config: Dict[str, Any],
    params: Dict[str, Any],
    rule_name: str,
    rule_cfg: Dict[str, Any],
) -> None:
    """Validate every requested SKU maps to the expected pyramid attribute value."""
    filter_param = rule_cfg.get("filter_param")
    if not filter_param:
        return
    expected_values = _get_filter_tokens(_get_filter_param_value(params, filter_param))
    skus = _as_list(_get_filter_param_value(params, "sku_list"))
    if not expected_values or not skus:
        return

    audience = params.get("audience_name") or params.get("name") or "audience"
    handler_type = config.get("HANDLER", "snowflake")
    _log_pipeline_step(
        audience,
        "validate.cross_filter",
        f"rule={rule_name} checking {len(skus)} SKU(s) against {filter_param}={expected_values}",
    )
    sku_attrs = _fetch_pyramid_sku_attributes(handler_type, skus, rule_cfg)
    missing: List[str] = []
    mismatched: List[str] = []
    for sku in skus:
        sku_key = _normalize_sku_lookup_key(sku)
        actual = sku_attrs.get(sku_key)
        if not actual:
            missing.append(str(sku))
            continue
        if actual not in expected_values:
            mismatched.append(f"{sku} -> {actual}")

    if missing:
        msg = (
            f"SKU(s) not found in {rule_cfg.get('lookup_table')}: {missing}"
        )
        _log_pipeline_step(audience, "validate.cross_filter", f"rule={rule_name} FAILED — {msg}", level=logging.ERROR)
        raise AudienceValidationError(f"Validation failed ({rule_name}) for '{audience}': {msg}")
    if mismatched:
        msg = f"expected {filter_param} in {expected_values}, got {mismatched}"
        _log_pipeline_step(audience, "validate.cross_filter", f"rule={rule_name} FAILED — {msg}", level=logging.ERROR)
        raise AudienceValidationError(f"Validation failed ({rule_name}) for '{audience}': {msg}")
    _log_pipeline_step(
        audience,
        "validate.cross_filter",
        f"rule={rule_name} PASSED ({len(skus)} SKU(s) match {filter_param})",
    )


def _validate_vendor_brand_rule(
    config: Dict[str, Any],
    params: Dict[str, Any],
    rule_name: str,
    rule_cfg: Dict[str, Any],
) -> None:
    """Validate brand filter values exist under the vendor in pyramid."""
    scope_param = rule_cfg.get("scope_param", "vendor")
    filter_param = rule_cfg.get("filter_param", "brand")
    scope_values = _get_filter_tokens(_get_filter_param_value(params, scope_param))
    brand_values = _get_filter_tokens(_get_filter_param_value(params, filter_param))
    if not scope_values or not brand_values:
        return

    handler_type = config.get("HANDLER", "snowflake")
    audience = params.get("audience_name") or params.get("name") or "audience"
    _log_pipeline_step(
        audience,
        "validate.cross_filter",
        f"rule={rule_name} checking {filter_param}={brand_values} under {scope_param}={scope_values}",
    )
    allowed = _fetch_pyramid_attribute_values(handler_type, scope_values, rule_cfg)
    if not allowed:
        msg = f"no {rule_cfg.get('attribute_column')} values found for {scope_param}={scope_values}"
        _log_pipeline_step(audience, "validate.cross_filter", f"rule={rule_name} FAILED — {msg}", level=logging.ERROR)
        raise AudienceValidationError(f"Validation failed ({rule_name}) for '{audience}': {msg}")

    invalid = [brand for brand in brand_values if brand not in allowed]
    if invalid:
        msg = (
            f"brand(s) {invalid} not found under {scope_param}={scope_values} "
            f"(allowed sample: {allowed[:10]})"
        )
        _log_pipeline_step(audience, "validate.cross_filter", f"rule={rule_name} FAILED — {msg}", level=logging.ERROR)
        raise AudienceValidationError(f"Validation failed ({rule_name}) for '{audience}': {msg}")
    _log_pipeline_step(
        audience,
        "validate.cross_filter",
        f"rule={rule_name} PASSED ({filter_param} belongs to {scope_param})",
    )


def _validate_cross_filter_rules(config: Dict[str, Any], params: Dict[str, Any]) -> None:
    """Run config-driven cross-filter checks from custom_audience_source.validations."""
    audience = params.get("audience_name") or params.get("name") or "audience"
    validations = config.get("validations", {})
    cross_rules = validations.get("cross_filter", {})
    if not isinstance(cross_rules, dict) or not cross_rules:
        _log_pipeline_step(audience, "validate.cross_filter", "no cross_filter rules configured; skipped")
        return

    for rule_name, rule_cfg in cross_rules.items():
        if not isinstance(rule_cfg, dict):
            continue
        if not _is_yes_flag(rule_cfg.get("enabled"), default=True):
            _log_pipeline_step(audience, "validate.cross_filter", f"rule={rule_name} disabled; skipped")
            continue
        when = rule_cfg.get("when") or []
        if not when or not _rule_filters_are_active(params, when):
            _log_pipeline_step(
                audience,
                "validate.cross_filter",
                f"rule={rule_name} skipped (requires filters: {when})",
            )
            continue
        if "sku_list" in when:
            _validate_sku_attribute_rule(config, params, rule_name, rule_cfg)
        elif rule_cfg.get("scope_param"):
            _validate_vendor_brand_rule(config, params, rule_name, rule_cfg)


def _validate_product_filters(params: Dict[str, Any]) -> None:
    audience = params.get("audience_name") or params.get("name") or "audience"
    has_filter = any([
        params.get("sku_list"), params.get("skus"),
        params.get("corp_department_ids"), params.get("dept_id_list"),
        _is_yes_flag(params.get("has_eco_id"), default=False), params.get("eco_id_values"),
        params.get("vendor"), params.get("unified_vendor_name"),
        params.get("department"), params.get("dept"),
        params.get("class_name"), params.get("class"),
        params.get("class_num"), params.get("class_numbers"),
        params.get("class_id"), params.get("class_ids"),
        params.get("brand"), params.get("primary_category"), params.get("category"),
        params.get("division"),
    ])
    if not has_filter:
        msg = (
            "At least one product filter required: vendor, department, dept_id, eco_id, "
            "class_name, class_num, brand, primary_category, division, or sku_list"
        )
        _log_pipeline_step(audience, "validate.product_filters", f"FAILED — {msg}", level=logging.ERROR)
        raise AudienceValidationError(msg)
    _log_pipeline_step(audience, "validate.product_filters", "PASSED (at least one product filter present)")


def _validate_audience_params(
    config: Dict[str, Any],
    params: Dict[str, Any],
    strategy: str,
    strategy_cfg: Dict[str, Any],
) -> None:
    """Validate parameters for the resolved buyer strategy and channel(s)."""
    audience = params.get("audience_name") or params.get("name") or "audience"
    channels = _resolve_channels(params)
    _log_pipeline_step(
        audience,
        "validate.start",
        f"strategy={strategy} channels={channels}",
    )

    try:
        if strategy_cfg.get("execution") not in ("standalone_query", "composed"):
            product_required = config.get("validations", {}).get("product_filter_required", {})
            if _is_yes_flag(product_required.get("enabled"), default=True):
                _validate_product_filters(params)
            else:
                _log_pipeline_step(audience, "validate.product_filters", "disabled in config; skipped")
            _validate_cross_filter_rules(config, params)

        mode = _get_selection_mode(strategy_cfg, strategy)
        if mode == "lapsed_except":
            defaults = config.get("parameters", {}).get("defaults", {})
            lapsed = _get_lapsed_window(params, strategy_cfg, defaults)
            _log_pipeline_step(
                audience,
                "validate.lapsed_window",
                f"PASSED inner={lapsed['inner']} outer={lapsed['outer']} unit={lapsed.get('unit', 'months')}",
            )

        if params.get("output_split_visit_type"):
            if "DOTCOM" not in channels:
                raise AudienceValidationError(
                    "output.split_by_visit_type requires DOTCOM or dotcom_retail business_unit"
                )
            visit_cfg = config.get("validations", {}).get("visit_split", {})
            supported = visit_cfg.get(
                "supported_selection_modes", ["distinct", "lapsed_except"]
            )
            if mode not in supported:
                raise AudienceValidationError(
                    f"output.split_by_visit_type supports {supported} selection modes, not '{mode}'"
                )

        visit_codes = _as_list(params.get("visit_type_codes") or params.get("visit_types"))
        if visit_codes and "DOTCOM" not in channels:
            raise AudienceValidationError("visit_type_codes applies to DOTCOM channel only")

        if mode == "standalone_query" and strategy_cfg.get("channel_constraint") == "SA":
            if "SA" not in channels and _resolve_channel_key(params) != "SA":
                logger.warning("%s is SA-specific; verify channel configuration", strategy)

        if strategy == "master_customer_list" and not params.get("master_customer_values"):
            raise AudienceValidationError(
                "master_customer_list strategy requires filters.master_customer_num "
                "(comma-separated MASTER_CUSTOMER_NUM values)"
            )
        if strategy == "vertical_market" and not params.get("vertical_market_values"):
            raise AudienceValidationError(
                "vertical_market strategy requires filters.vertical_market "
                "(ULTMT_CMPY_VERTICAL_MKT_DSCR value, e.g. LODGING AND RESTAURANTS)"
            )
    except AudienceValidationError:
        raise
    except ValueError as exc:
        _log_pipeline_step(audience, "validate.failed", str(exc), level=logging.ERROR)
        raise AudienceValidationError(str(exc)) from exc

    _log_pipeline_step(audience, "validate.complete", "all checks passed")


def _shift_calendar_months(anchor: date, delta_months: int) -> date:
    """Shift a date by whole calendar months (negative delta = lookback)."""
    year, month = anchor.year, anchor.month + delta_months
    while month <= 0:
        month += 12
        year -= 1
    while month > 12:
        month -= 12
        year += 1
    return date(year, month, min(anchor.day, 28))


def _wrap_sql_email_suppression(email_query: str) -> str:
    """Wrap a plain-EMAIL subquery with privacy-law NOT EXISTS suppression."""
    suppression_sql = _get_plain_suppression_subquery()
    if not suppression_sql:
        return _qualify_edh_sql(email_query)
    wrapped = f"""
SELECT DISTINCT e.EMAIL
FROM ({email_query}) e
WHERE NOT EXISTS (
    SELECT 1 FROM ({suppression_sql}) sup WHERE sup.EMAIL = LOWER(e.EMAIL)
)
""".strip()
    return _qualify_edh_sql(wrapped)


def _log_sql_row_count(handler_type: str, label: str, sql_query: str) -> None:
    """Log COUNT(*) for a diagnostic subquery (non-fatal)."""
    try:
        cnt_df = _execute_sql_query(
            handler_type, f"SELECT COUNT(*) AS CNT FROM ({sql_query}) diag"
        )
        row = cnt_df.collect()[0]
        count = row["CNT"] if hasattr(row, "__getitem__") and "CNT" in row.asDict() else row[0]
        logger.info("%s: %s rows", label, count)
    except Exception as exc:
        logger.warning("Could not count %s (non-critical): %s", label, exc)


def _row_value(row: Any, key: str, index: int = 0) -> Any:
    """Read a column from a Spark SQL row by name or position."""
    if hasattr(row, "asDict"):
        values = row.asDict()
        for candidate in (key, key.upper(), key.lower()):
            if candidate in values:
                return values[candidate]
    if hasattr(row, "__getitem__"):
        try:
            return row[key]
        except Exception:
            return row[index]
    return None


def _format_log_value(value: Any) -> str:
    """Normalize diagnostic values for structured pipeline logs."""
    if value is None:
        return "null"
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def _log_audience_selection_context(
    audience_name: str,
    channel: str,
    strategy: str,
    strategy_cfg: Dict[str, Any],
    config: Dict[str, Any],
    params: Dict[str, Any],
) -> None:
    """Log resolved selection window, strategy mode, and filter context for an audience."""
    try:
        defaults = config.get("parameters", {}).get("defaults", {})
        selection_mode = _get_selection_mode(strategy_cfg, strategy)
        sql_params = _build_sql_params(config, {**params, "channel": channel.upper()})
        context: Dict[str, Any] = {
            "channel": channel.upper(),
            "buyer_strategy": strategy,
            "selection_mode": selection_mode,
            "query_start_dt": sql_params.get("start_dt"),
            "query_end_dt": sql_params.get("end_dt"),
        }
        if selection_mode == "lapsed_except":
            lapsed = _get_lapsed_window(params, strategy_cfg, defaults)
            context["lapsed_window"] = {
                "unit": lapsed.get("unit"),
                "inner": lapsed.get("inner"),
                "outer": lapsed.get("outer"),
                "anchor_date": lapsed.get("anchor_date"),
            }
        if selection_mode == "first_purchase":
            lookback_param = strategy_cfg.get("lookback_param", "lookback_months")
            context["lookback_months"] = int(
                params.get(lookback_param, strategy_cfg.get("default_lookback_months", 12))
            )
        if strategy_cfg.get("param_resolver"):
            resolved = _apply_param_resolver(config, params, strategy_cfg)
            sql_params_resolved = dict(resolved)
            _apply_product_category_wildcard(
                sql_params_resolved, resolved, strategy_cfg, config
            )
            for key in strategy_cfg.get("required_params", []):
                if sql_params_resolved.get(key) is not None:
                    context[key] = sql_params_resolved[key]
        _log_pipeline_step(audience_name, "execute.context", str(context))
    except Exception as exc:
        logger.warning(
            "Could not log audience context for %s / %s (non-critical): %s",
            audience_name,
            channel,
            exc,
        )


def _build_audience_purchase_detail_sql(
    channel: str,
    config: Dict[str, Any],
    channel_params: Dict[str, Any],
    customer_selection_sql: str,
    *,
    strategy: Optional[str] = None,
    strategy_cfg: Optional[Dict[str, Any]] = None,
) -> str:
    """Per-customer qualifying purchase dates for selected audience members."""
    channel_upper = channel.upper()
    sql_params = _build_sql_params(config, {**channel_params, "channel": channel_upper})
    date_filter = ""
    txn_window = "query_window"
    if strategy_cfg and strategy and _get_selection_mode(strategy_cfg, strategy) == "lapsed_except":
        defaults = config.get("parameters", {}).get("defaults", {})
        channel_key = channel_upper.lower()
        date_filter, _ = _build_lapsed_date_filters(
            channel_params, strategy_cfg, defaults, channel_key
        )
        txn_window = "lapsed_historical_window"
    customer_key_type = _customer_key_type_for_channel(channel_upper)
    base = _build_base_query(channel_upper, config, sql_params, date_filter)
    return f"""
WITH selected_customers AS (
    SELECT DISTINCT CUSTOMER_ID
    FROM ({customer_selection_sql}) sel
    WHERE CUSTOMER_ID IS NOT NULL
),
qualifying_txns AS (
    SELECT bd.CUSTOMER_ID, bd.TRANSACTION_DATE
    FROM ({base}) bd
    INNER JOIN selected_customers sc ON bd.CUSTOMER_ID = sc.CUSTOMER_ID
    WHERE bd.TRANSACTION_DATE IS NOT NULL
),
per_customer AS (
    SELECT
        CUSTOMER_ID,
        MIN(TRANSACTION_DATE) AS min_purchase_date,
        MAX(TRANSACTION_DATE) AS max_purchase_date,
        COUNT(*) AS qualifying_txn_count
    FROM qualifying_txns
    GROUP BY CUSTOMER_ID
)
SELECT
    '{txn_window}' AS txn_window,
    '{customer_key_type}' AS customer_key_type,
    CUSTOMER_ID AS customer_key,
    min_purchase_date,
    max_purchase_date,
    qualifying_txn_count,
    DATEDIFF('day', max_purchase_date, CURRENT_DATE()) AS days_since_last_purchase
FROM per_customer
""".strip()


def _build_sa_ship_line_purchase_detail_sql(
    customer_selection_sql: str,
    resolved_params: Dict[str, Any],
) -> str:
    """Per-customer purchase dates for SA standalone strategies on F_SHIP_LN_V."""
    txn_start_date = resolved_params.get("txn_start_date")
    product_category = resolved_params.get("product_category")
    if not txn_start_date or not product_category:
        raise ValueError("SA ship-line purchase audit requires txn_start_date and product_category")
    category_sql = _escape_sql(
        product_category if "%" in str(product_category) else f"%{product_category}%"
    )
    txn_start_sql = _escape_sql(str(txn_start_date))
    customer_key_type = _customer_key_type_for_channel("SA")
    return f"""
WITH selected_customers AS (
    SELECT DISTINCT CUSTOMER_ID
    FROM ({customer_selection_sql}) sel
    WHERE CUSTOMER_ID IS NOT NULL
),
qualifying_txns AS (
    SELECT
        sc.CUSTOMER_ID,
        txn.ORD_TMS AS TRANSACTION_DATE
    FROM selected_customers sc
    INNER JOIN CAP.PRD_CONTR_DMV.F_SHIP_LN_V txn
        ON TRY_TO_NUMBER(TRIM(sc.CUSTOMER_ID::VARCHAR))
         = TRY_TO_NUMBER(TRIM(txn.MSTR_CUST_NMB::VARCHAR))
    WHERE txn.ORD_TMS >= TO_DATE('{txn_start_sql}')
      AND txn.SRC_SYS_CD IN ('08')
      AND txn.STD_FINL_FILTER_IND = 'N'
      AND txn.TRN_TYP_CD = 'SALE'
      AND txn.TOT_SLS_AMT > '0.01'
      AND UPPER(txn.PRMRY_PDT_CAT_DSCR) NOT IN ('PROMO')
      AND txn.PRMRY_PDT_CAT_DSCR ILIKE '{category_sql}'
),
per_customer AS (
    SELECT
        CUSTOMER_ID,
        MIN(TRANSACTION_DATE) AS min_purchase_date,
        MAX(TRANSACTION_DATE) AS max_purchase_date,
        COUNT(*) AS qualifying_txn_count
    FROM qualifying_txns
    GROUP BY CUSTOMER_ID
)
SELECT
    'sa_ship_line_window' AS txn_window,
    '{customer_key_type}' AS customer_key_type,
    CUSTOMER_ID AS customer_key,
    min_purchase_date,
    max_purchase_date,
    qualifying_txn_count,
    DATEDIFF('day', max_purchase_date, CURRENT_DATE()) AS days_since_last_purchase
FROM per_customer
""".strip()


def _customer_key_type_for_channel(channel: str) -> str:
    """Label for customer identifier column in purchase audit files."""
    return "PERSON_PROFILE_ID" if channel.upper() == "DOTCOM" else "MSTR_CUST_NMB"


def _purchase_audit_config(config: Dict[str, Any], params: Dict[str, Any]) -> Dict[str, Any]:
    """Resolved purchase audit output settings."""
    output_cfg = config.get("parameters", {}).get("output", {})
    audit_cfg = output_cfg.get("purchase_audit", {})
    if isinstance(params.get("purchase_audit"), dict):
        audit_cfg = {**audit_cfg, **params["purchase_audit"]}
    enabled = params.get("purchase_audit_enabled")
    if enabled is not None:
        audit_cfg = {**audit_cfg, "enabled": enabled}
    return audit_cfg if isinstance(audit_cfg, dict) else {}


def _is_purchase_audit_enabled(config: Dict[str, Any], params: Dict[str, Any]) -> bool:
    audit_cfg = _purchase_audit_config(config, params)
    return _is_yes_flag(audit_cfg.get("enabled"), default=True)


def _build_purchase_audit_output_path(
    config: Dict[str, Any],
    params: Dict[str, Any],
    channel: Optional[str] = None,
) -> str:
    """Path for per-customer purchase audit CSV (separate from hashed EMAIL audience file)."""
    audit_cfg = _purchase_audit_config(config, params)
    base_path = config["OUTPUT_PATH"].rstrip("/")
    subfolder = str(audit_cfg.get("subfolder", "audit_logs")).strip("/")
    audience_base = _build_output_filename(params, channel=channel, config=config)
    audience_stem = audience_base.rsplit(".", 1)[0]
    include_ts = _is_yes_flag(audit_cfg.get("include_timestamp"), default=True)
    suffix = f"_{datetime.now().strftime('%Y%m%d_%H%M%S')}" if include_ts else ""
    filename = f"{audience_stem}_PURCHASE_AUDIT{suffix}.csv"
    return f"{base_path}/{subfolder}/{filename}"


def _customer_tracking_config(config: Dict[str, Any], params: Dict[str, Any]) -> Dict[str, Any]:
    """Resolved customer-number tracking CSV settings (not sent to LiveRamp)."""
    output_cfg = config.get("parameters", {}).get("output", {})
    tracking_cfg = output_cfg.get("customer_tracking", {})
    if isinstance(params.get("customer_tracking"), dict):
        tracking_cfg = {**tracking_cfg, **params["customer_tracking"]}
    enabled = params.get("customer_tracking_enabled")
    if enabled is not None:
        tracking_cfg = {**tracking_cfg, "enabled": enabled}
    return tracking_cfg if isinstance(tracking_cfg, dict) else {}


def _is_customer_tracking_enabled(config: Dict[str, Any], params: Dict[str, Any]) -> bool:
    tracking_cfg = _customer_tracking_config(config, params)
    return _is_yes_flag(tracking_cfg.get("enabled"), default=True)


def _build_customer_tracking_output_path(
    config: Dict[str, Any],
    params: Dict[str, Any],
    channel: Optional[str] = None,
) -> str:
    """Path for distinct customer-number CSV (separate from hashed EMAIL LiveRamp file)."""
    tracking_cfg = _customer_tracking_config(config, params)
    base_path = config["OUTPUT_PATH"].rstrip("/")
    subfolder = str(tracking_cfg.get("subfolder", "audit_logs")).strip("/")
    audience_base = _build_output_filename(params, channel=channel, config=config)
    audience_stem = audience_base.rsplit(".", 1)[0]
    include_ts = _is_yes_flag(tracking_cfg.get("include_timestamp"), default=True)
    suffix = f"_{datetime.now().strftime('%Y%m%d_%H%M%S')}" if include_ts else ""
    filename = f"{audience_stem}_CUSTOMERS{suffix}.csv"
    return f"{base_path}/{subfolder}/{filename}"


def _build_export_metrics_output_path(
    config: Dict[str, Any],
    params: Dict[str, Any],
    channel: Optional[str] = None,
) -> str:
    """Path for one-row audience metrics CSV (not sent to LiveRamp)."""
    tracking_cfg = _customer_tracking_config(config, params)
    base_path = config["OUTPUT_PATH"].rstrip("/")
    subfolder = str(tracking_cfg.get("subfolder", "audit_logs")).strip("/")
    audience_base = _build_output_filename(params, channel=channel, config=config)
    audience_stem = audience_base.rsplit(".", 1)[0]
    include_ts = _is_yes_flag(tracking_cfg.get("include_timestamp"), default=True)
    suffix = f"_{datetime.now().strftime('%Y%m%d_%H%M%S')}" if include_ts else ""
    filename = f"{audience_stem}_METRICS{suffix}.csv"
    return f"{base_path}/{subfolder}/{filename}"


def _write_export_metrics_csv(
    config: Dict[str, Any],
    params: Dict[str, Any],
    metrics: Dict[str, Any],
    *,
    audience_name: str,
    channel: str,
) -> None:
    """Write a one-row metrics CSV from already-computed Spark totals (no extra query)."""
    try:
        spark = getattr(context, "spark", None)
        if spark is None:
            from pyspark.sql import SparkSession
            spark = SparkSession.builder.getOrCreate()
        def _cell(value: Any) -> str:
            return "" if value is None else str(value)

        row = {
            "audience_name": audience_name,
            "channel": channel.upper(),
            "buyer_strategy": _cell(metrics.get("buyer_strategy")),
            "run_timestamp": _cell(metrics.get("run_timestamp")),
            "input_master_accounts": _cell(metrics.get("input_master_accounts")),
            "exported_master_accounts": _cell(metrics.get("exported_master_accounts")),
            "hashed_emails": _cell(metrics.get("hashed_emails")),
            "min_emails_per_master_account": _cell(metrics.get("min_emails_per_master_account")),
            "max_emails_per_master_account": _cell(metrics.get("max_emails_per_master_account")),
            "avg_emails_per_master_account": _cell(metrics.get("avg_emails_per_master_account")),
            "master_accounts_without_email": _cell(metrics.get("master_accounts_without_email")),
        }
        metrics_df = spark.createDataFrame([row])
        metrics_path = _build_export_metrics_output_path(config, params, channel=channel)
        written = _write_dataframe_to_file(metrics_df, metrics_path)
        if written > 0:
            _log_pipeline_step(
                audience_name,
                "write.metrics",
                f"channel={channel} wrote audience metrics to {metrics_path}",
            )
    except Exception as exc:
        logger.warning(
            "Could not write metrics CSV for %s / %s (non-critical): %s",
            audience_name,
            channel,
            exc,
        )


def _log_export_metrics_and_write_customers(
    df: SparkDataFrame,
    config: Dict[str, Any],
    params: Dict[str, Any],
    *,
    audience_name: str,
    channel: str,
    strategy: str,
) -> None:
    """
    Log email/customer counts and write a customer-number CSV from a persisted audience DF.

    Runs on the cached Spark result of the LiveRamp query — no extra Snowflake round-trip.
    Tracking file is not included in LiveRamp SFTP.
    """
    email_col = _pick_spark_column(df, "EMAIL", "EMAIL_ADDRESS", "HASHED_EMAIL")
    cust_col = _pick_spark_column(df, "CUSTOMER_ID", "MSTR_CUST_NMB", "MASTER_CUSTOMER_NUM")
    if not email_col:
        _log_pipeline_step(
            audience_name,
            "metrics.export",
            f"channel={channel} skipped — no EMAIL column in {df.columns}",
            level=logging.WARNING,
        )
        return

    try:
        if cust_col:
            run_timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            tracking_df = (
                df.groupBy(F.col(cust_col).cast("string").alias("CUSTOMER_ID"))
                .agg(F.countDistinct(F.col(email_col)).alias("email_count"))
                .select(
                    F.lit(audience_name).alias("audience_name"),
                    F.lit(channel.upper()).alias("channel"),
                    F.lit(strategy).alias("buyer_strategy"),
                    F.lit(run_timestamp).alias("run_timestamp"),
                    F.col("CUSTOMER_ID"),
                    F.col("email_count"),
                )
            )
            tracking_df = tracking_df.persist()
            try:
                totals = tracking_df.agg(
                    F.count(F.lit(1)).alias("customer_count"),
                    F.sum("email_count").alias("email_rows"),
                    F.min("email_count").alias("min_emails_per_customer"),
                    F.max("email_count").alias("max_emails_per_customer"),
                    F.round(F.avg("email_count"), 2).alias("avg_emails_per_customer"),
                ).collect()[0]
                hashed_emails = df.select(F.col(email_col)).distinct().count()
                exported_masters = _row_value(totals, "customer_count")
                metrics = {
                    "buyer_strategy": strategy,
                    "run_timestamp": run_timestamp,
                    "hashed_emails": hashed_emails,
                    "exported_master_accounts": exported_masters,
                    "min_emails_per_master_account": _row_value(totals, "min_emails_per_customer"),
                    "max_emails_per_master_account": _row_value(totals, "max_emails_per_customer"),
                    "avg_emails_per_master_account": _row_value(totals, "avg_emails_per_customer"),
                }
                if params.get("master_customer_list"):
                    input_masters = len(_as_list(params["master_customer_list"]))
                    metrics["input_master_accounts"] = input_masters
                    try:
                        metrics["master_accounts_without_email"] = int(input_masters) - int(exported_masters or 0)
                    except (TypeError, ValueError):
                        metrics["master_accounts_without_email"] = None
                _log_pipeline_step(
                    audience_name,
                    "metrics.export",
                    (
                        f"channel={channel} audience={audience_name} "
                        f"input_master_accounts={metrics.get('input_master_accounts', 'n/a')} "
                        f"exported_master_accounts={exported_masters} "
                        f"hashed_emails={hashed_emails} "
                        f"min/max/avg_emails_per_account="
                        f"{metrics['min_emails_per_master_account']}/"
                        f"{metrics['max_emails_per_master_account']}/"
                        f"{metrics['avg_emails_per_master_account']}"
                    ),
                )
                _write_export_metrics_csv(
                    config, params, metrics, audience_name=audience_name, channel=channel
                )

                if _is_customer_tracking_enabled(config, params):
                    tracking_path = _build_customer_tracking_output_path(config, params, channel=channel)
                    written = _write_dataframe_to_file(tracking_df, tracking_path)
                    if written > 0:
                        _log_pipeline_step(
                            audience_name,
                            "write.customers",
                            f"channel={channel} wrote {exported_masters} master-account rows to {tracking_path}",
                        )
                else:
                    _log_pipeline_step(
                        audience_name,
                        "write.customers",
                        f"channel={channel} skipped — customer_tracking.enabled is false",
                    )
            finally:
                tracking_df.unpersist()
        else:
            hashed_emails = df.select(F.col(email_col)).distinct().count()
            metrics = {
                "buyer_strategy": strategy,
                "run_timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                "hashed_emails": hashed_emails,
            }
            _log_pipeline_step(
                audience_name,
                "metrics.export",
                f"channel={channel} audience={audience_name} hashed_emails={hashed_emails} (no CUSTOMER_ID column)",
            )
            _write_export_metrics_csv(
                config, params, metrics, audience_name=audience_name, channel=channel
            )
    except Exception as exc:
        logger.warning(
            "Could not log export metrics / customer tracking for %s / %s (non-critical): %s",
            audience_name,
            channel,
            exc,
        )


def _pick_spark_column(df: SparkDataFrame, *candidates: str) -> Optional[str]:
    """Return actual DataFrame column name matching one of the candidates (case-insensitive)."""
    lookup = {col.upper(): col for col in df.columns}
    for candidate in candidates:
        match = lookup.get(candidate.upper())
        if match:
            return match
    return None


def _standardize_purchase_detail_df(
    df: SparkDataFrame,
    audience_name: str,
    channel: str,
    strategy: str,
    run_timestamp: str,
) -> SparkDataFrame:
    """Normalize Snowflake detail columns and append run metadata for audit export."""
    txn_window_col = _pick_spark_column(df, "txn_window")
    key_type_col = _pick_spark_column(df, "customer_key_type")
    key_col = _pick_spark_column(df, "customer_key")
    min_col = _pick_spark_column(df, "min_purchase_date")
    max_col = _pick_spark_column(df, "max_purchase_date")
    txn_count_col = _pick_spark_column(df, "qualifying_txn_count")
    days_col = _pick_spark_column(df, "days_since_last_purchase")
    if not all([key_col, min_col, max_col]):
        raise ValueError(f"Purchase detail DataFrame missing required columns. Available: {df.columns}")

    select_exprs = [
        F.lit(audience_name).alias("audience_name"),
        F.lit(channel.upper()).alias("channel"),
        F.lit(strategy).alias("buyer_strategy"),
        F.lit(run_timestamp).alias("run_timestamp"),
        F.col(key_type_col).alias("customer_key_type") if key_type_col else F.lit(_customer_key_type_for_channel(channel)).alias("customer_key_type"),
        F.col(key_col).cast("string").alias("customer_key"),
        F.col(min_col).alias("min_purchase_date"),
        F.col(max_col).alias("max_purchase_date"),
    ]
    if txn_window_col:
        select_exprs.append(F.col(txn_window_col).alias("txn_window"))
    else:
        select_exprs.append(F.lit(None).cast("string").alias("txn_window"))
    if txn_count_col:
        select_exprs.append(F.col(txn_count_col).alias("qualifying_txn_count"))
    if days_col:
        select_exprs.append(F.col(days_col).alias("days_since_last_purchase"))
    return df.select(*select_exprs)


def _summarize_purchase_detail_df(df: SparkDataFrame) -> Dict[str, Any]:
    """Audience-level purchase metrics derived from per-customer detail rows."""
    min_col = _pick_spark_column(df, "min_purchase_date")
    max_col = _pick_spark_column(df, "max_purchase_date")
    txn_window_col = _pick_spark_column(df, "txn_window")
    txn_count_col = _pick_spark_column(df, "qualifying_txn_count")
    days_col = _pick_spark_column(df, "days_since_last_purchase")
    if not min_col or not max_col:
        raise ValueError(f"Cannot summarize purchase detail DataFrame: {df.columns}")

    agg_exprs = [
        F.count(F.lit(1)).alias("customer_count"),
        F.min(F.col(min_col)).alias("audience_min_first_purchase_date"),
        F.max(F.col(min_col)).alias("audience_max_first_purchase_date"),
        F.min(F.col(max_col)).alias("audience_min_last_purchase_date"),
        F.max(F.col(max_col)).alias("audience_max_last_purchase_date"),
    ]
    if txn_count_col:
        agg_exprs.extend([
            F.sum(F.col(txn_count_col)).alias("total_qualifying_txns"),
            F.avg(F.col(txn_count_col)).alias("avg_txns_per_customer"),
        ])
    if days_col:
        agg_exprs.append(F.expr(f"percentile_approx(`{days_col}`, 0.5)").alias("median_days_since_last_purchase"))

    row = df.agg(*agg_exprs).collect()[0]
    metrics: Dict[str, Any] = {
        "customer_count": _row_value(row, "customer_count"),
        "audience_min_first_purchase_date": _format_log_value(
            _row_value(row, "audience_min_first_purchase_date")
        ),
        "audience_max_first_purchase_date": _format_log_value(
            _row_value(row, "audience_max_first_purchase_date")
        ),
        "audience_min_last_purchase_date": _format_log_value(
            _row_value(row, "audience_min_last_purchase_date")
        ),
        "audience_max_last_purchase_date": _format_log_value(
            _row_value(row, "audience_max_last_purchase_date")
        ),
    }
    if txn_count_col:
        metrics["total_qualifying_txns"] = _row_value(row, "total_qualifying_txns")
        metrics["avg_txns_per_customer"] = _row_value(row, "avg_txns_per_customer")
    if days_col:
        metrics["median_days_since_last_purchase"] = _row_value(row, "median_days_since_last_purchase")
    if txn_window_col:
        sample = df.select(F.col(txn_window_col)).limit(1).collect()
        if sample:
            metrics["txn_window"] = sample[0][0]
    return metrics


def _write_purchase_audit_file(df: SparkDataFrame, output_path: str) -> int:
    """Write per-customer purchase audit CSV (no email hashing)."""
    return _write_dataframe_to_file(df, output_path)


def _log_audience_purchase_diagnostics(
    handler_type: str,
    audience_name: str,
    channel: str,
    strategy: str,
    strategy_cfg: Dict[str, Any],
    config: Dict[str, Any],
    channel_params: Dict[str, Any],
    customer_selection_sql: Optional[str],
) -> None:
    """Log purchase-date summary and optionally write per-customer audit CSV (non-fatal)."""
    if not _is_purchase_audit_enabled(config, channel_params):
        _log_pipeline_step(
            audience_name,
            "execute.purchase_diagnostics",
            f"channel={channel} skipped — purchase_audit.enabled is false",
        )
        return

    if not customer_selection_sql:
        _log_pipeline_step(
            audience_name,
            "execute.purchase_diagnostics",
            f"channel={channel} skipped — no customer selection SQL available",
        )
        return

    detail_sql: Optional[str] = None
    try:
        if strategy_cfg.get("param_resolver") == "rolling_txn_window" and channel.upper() == "SA":
            resolved = _apply_param_resolver(config, channel_params, strategy_cfg)
            sql_params = dict(resolved)
            _apply_product_category_wildcard(sql_params, resolved, strategy_cfg, config)
            detail_sql = _qualify_edh_sql(
                _build_sa_ship_line_purchase_detail_sql(customer_selection_sql, sql_params)
            )
        else:
            detail_sql = _qualify_edh_sql(
                _build_audience_purchase_detail_sql(
                    channel,
                    config,
                    channel_params,
                    customer_selection_sql,
                    strategy=strategy,
                    strategy_cfg=strategy_cfg,
                )
            )
    except Exception as exc:
        logger.warning(
            "Could not build purchase detail SQL for %s / %s (non-critical): %s",
            audience_name,
            channel,
            exc,
        )
        return

    try:
        detail_df = _execute_sql_query(handler_type, detail_sql)
        # Prefer take(1) over count() — emptiness only; summarize aggregations follow if non-empty.
        if not detail_df.take(1):
            _log_pipeline_step(
                audience_name,
                "execute.purchase_diagnostics",
                f"channel={channel} no qualifying transactions found for selected customers",
            )
            return

        metrics = _summarize_purchase_detail_df(detail_df)
        _log_pipeline_step(
            audience_name,
            "execute.purchase_diagnostics",
            f"channel={channel} strategy={strategy} {metrics}",
        )
        if _get_selection_mode(strategy_cfg, strategy) == "lapsed_except":
            defaults = config.get("parameters", {}).get("defaults", {})
            lapsed = _get_lapsed_window(channel_params, strategy_cfg, defaults)
            inner = lapsed.get("inner")
            unit = lapsed.get("unit", "months")
            _log_pipeline_step(
                audience_name,
                "execute.lapsed_check",
                (
                    f"channel={channel} lapsed_window inner={inner} {unit} outer={lapsed.get('outer')} "
                    f"{unit}; most_recent_last_purchase={metrics['audience_max_last_purchase_date']}"
                ),
            )

        if _is_purchase_audit_enabled(config, channel_params):
            run_timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            audit_df = _standardize_purchase_detail_df(
                detail_df, audience_name, channel, strategy, run_timestamp
            )
            audit_path = _build_purchase_audit_output_path(config, channel_params, channel=channel)
            audit_rows = _write_purchase_audit_file(audit_df, audit_path)
            _log_pipeline_step(
                audience_name,
                "write.audit_file",
                f"channel={channel} wrote {audit_rows} purchase audit rows to {audit_path}",
            )
    except Exception as exc:
        logger.warning(
            "Could not log/write purchase diagnostics for %s / %s (non-critical): %s",
            audience_name,
            channel,
            exc,
        )


def _customer_selection_from_base_query(
    channel: str,
    config: Dict[str, Any],
    channel_params: Dict[str, Any],
) -> str:
    """Distinct customers from the channel base transaction query."""
    channel_upper = channel.upper()
    sql_params = _build_sql_params(config, {**channel_params, "channel": channel_upper})
    base = _build_base_query(channel_upper, config, sql_params)
    return f"SELECT DISTINCT CUSTOMER_ID FROM ({base}) b WHERE CUSTOMER_ID IS NOT NULL"


def _build_standalone_query(config: Dict[str, Any], strategy: str, params: Dict[str, Any]) -> str:
    """Build a standalone query from custom_audience_source.yml standalone_queries."""
    strategy_cfg = config["buyer_strategies"][strategy]
    query_key = strategy_cfg.get("standalone_query_key", strategy)
    template = _get_context_config("custom_audience", "standalone_queries", query_key)
    if not template or not str(template).strip():
        raise ValueError(f"context.config custom_audience.standalone_queries.{query_key} not found")

    resolved = _apply_param_resolver(config, params, strategy_cfg)
    required = strategy_cfg.get("required_params", [])
    missing = [p for p in required if resolved.get(p) is None]
    if missing:
        raise ValueError(f"Missing required parameters for {strategy}: {missing}")

    sql_params: Dict[str, Any] = dict(resolved)
    _apply_product_category_wildcard(sql_params, resolved, strategy_cfg, config)
    if strategy_cfg.get("param_resolver") or strategy_cfg.get("product_category_wildcard"):
        log_keys = [p for p in required if p in sql_params]
        logger.info("%s standalone params: %s", strategy, {k: sql_params[k] for k in log_keys})
    query = _format_sql_parameters(str(template), sql_params)
    if _is_yes_flag(strategy_cfg.get("sql_suppression"), default=False):
        return _wrap_sql_email_suppression(query)
    return _qualify_edh_sql(query)


def _resolve_max_emails(params: Dict[str, Any]) -> Optional[int]:
    """Resolve optional email-cap integer from params.max_emails."""
    raw = params.get("max_emails")
    if raw is None:
        return None
    if isinstance(raw, str) and raw.strip().lower() in ("", "none", "null", "unlimited", "false"):
        return None
    if raw is False:
        return None
    try:
        limit = int(raw)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"max_emails must be an integer; got {raw!r}") from exc
    if limit <= 0:
        return None
    return limit


def _resolve_composed_email_caps(
    strategy: str,
    params: Dict[str, Any],
) -> Tuple[Optional[int], Optional[int]]:
    """
    Return (max_emails_total, max_emails_per_customer) for composed audience SQL.

    For master_customer_list, params.max_emails means per MASTER_CUSTOMER_NUM
    (not an audience-wide total). Other strategies keep max_emails as a global cap.
    """
    limit = _resolve_max_emails(params)
    if strategy in ("master_customer_list", "vertical_market"):
        return None, limit
    per_customer = params.get("max_emails_per_customer")
    if per_customer is None or str(per_customer).strip() == "":
        return limit, None
    try:
        per_customer_limit = int(per_customer)
    except (TypeError, ValueError) as exc:
        raise ValueError(
            f"max_emails_per_customer must be an integer; got {per_customer!r}"
        ) from exc
    if per_customer_limit <= 0:
        raise ValueError(f"max_emails_per_customer must be >= 1; got {per_customer_limit}")
    return limit, per_customer_limit


def _build_output_filename(
    params: Dict[str, Any],
    channel: Optional[str] = None,
    visit_type_code: Optional[str] = None,
    config: Optional[Dict[str, Any]] = None,
) -> str:
    cfg = config or _get_custom_audience_config()
    return _build_taxonomy_filename(params, cfg, channel=channel, visit_type_code=visit_type_code)


def _write_visit_split_files(
    config: Dict[str, Any],
    df: SparkDataFrame,
    params: Dict[str, Any],
    strategy: str,
) -> List[Tuple[str, str, str]]:
    """Split DOTCOM audience DataFrame into Online / Retail / Omni files."""
    if "VISIT_TYPE_CODE" not in df.columns:
        raise ValueError("Visit split requested but VISIT_TYPE_CODE column missing from query result")

    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    base_path = config["OUTPUT_PATH"].rstrip("/")
    subfolder = "Retail vs. Online vs. Omni Audience"
    written: List[Tuple[str, str, str]] = []

    for visit_code, label in _VISIT_CHANNEL_LABELS.items():
        if visit_code == "D-R":
            visit_filter = F.col("VISIT_TYPE_CODE").isin(_OMNI_VISIT_VALUES)
        else:
            visit_filter = F.col("VISIT_TYPE_CODE") == visit_code
        df_segment = df.filter(visit_filter).select("EMAIL").distinct()
        try:
            if df_segment.count() == 0:
                logger.warning("No records for visit segment %s; skipping file", visit_code)
                continue
        except Exception as exc:
            logger.warning("Could not count visit segment %s (non-critical): %s", visit_code, exc)
        filename = _build_output_filename(params, channel="DOTCOM", visit_type_code=visit_code, config=config)
        output_path = f"{base_path}/{subfolder}/{filename}"
        _write_audience_csv(df_segment, output_path)
        written.append((output_path, strategy, visit_code))
    return written


def _execute_channel_audience(
    config: Dict[str, Any],
    params: Dict[str, Any],
    channel: str,
    strategy: str,
    strategy_cfg: Dict[str, Any],
) -> Tuple[SparkDataFrame, List[str]]:
    """Build and execute SQL for one channel; return DataFrame and output columns."""
    channel_params = {**params, "channel": channel}
    visit_split = bool(channel_params.get("output_split_visit_type")) and channel == "DOTCOM"
    audience_name = params.get("audience_name") or params.get("name") or "audience"
    customer_selection_sql: Optional[str] = None

    _log_audience_selection_context(
        audience_name, channel, strategy, strategy_cfg, config, channel_params
    )

    if strategy_cfg.get("execution") == "composed":
        customer_selection_sql = _build_standalone_customer_selection(
            config, channel_params, strategy_cfg, strategy=strategy
        )
        _log_audience_purchase_diagnostics(
            config["HANDLER"],
            audience_name,
            channel,
            strategy,
            strategy_cfg,
            config,
            channel_params,
            customer_selection_sql,
        )
        total_cap, per_customer_cap = _resolve_composed_email_caps(strategy, channel_params)
        sql_query = _assemble_composed_audience_query(
            channel,
            config,
            customer_selection_sql,
            sql_suppression=_is_yes_flag(strategy_cfg.get("sql_suppression"), default=True),
            max_emails=total_cap,
            max_emails_per_customer=per_customer_cap,
        )
    elif strategy_cfg.get("execution") == "standalone_query":
        if strategy_cfg.get("customer_selection_key"):
            customer_selection_sql = _build_standalone_customer_selection(
                config, channel_params, strategy_cfg, strategy=strategy
            )
            _log_audience_purchase_diagnostics(
                config["HANDLER"],
                audience_name,
                channel,
                strategy,
                strategy_cfg,
                config,
                channel_params,
                customer_selection_sql,
            )
        sql_query = _build_standalone_query(config, strategy, channel_params)
    elif channel.upper() == "DOTCOM":
        sql_query = _build_flat_dotcom_audience_query(
            config, channel_params, strategy, strategy_cfg, include_visit_type=visit_split
        )
        if sql_query:
            logger.info("Using flat DOTCOM audience SQL (single WITH chain)")
            customer_selection_sql = _customer_selection_from_base_query(
                channel, config, channel_params
            )
            _log_audience_purchase_diagnostics(
                config["HANDLER"],
                audience_name,
                channel,
                strategy,
                strategy_cfg,
                config,
                channel_params,
                customer_selection_sql,
            )
        else:
            customer_selection_sql = _build_customer_selection(channel, config, channel_params)
            _log_audience_purchase_diagnostics(
                config["HANDLER"],
                audience_name,
                channel,
                strategy,
                strategy_cfg,
                config,
                channel_params,
                customer_selection_sql,
            )
            total_cap, per_customer_cap = _resolve_composed_email_caps(strategy, channel_params)
            sql_query = _assemble_composed_audience_query(
                channel,
                config,
                customer_selection_sql,
                include_visit_type=visit_split,
                sql_suppression=False,
                max_emails=total_cap,
                max_emails_per_customer=per_customer_cap,
            )
    else:
        customer_selection_sql = _build_customer_selection(channel, config, channel_params)
        _log_audience_purchase_diagnostics(
            config["HANDLER"],
            audience_name,
            channel,
            strategy,
            strategy_cfg,
            config,
            channel_params,
            customer_selection_sql,
        )
        total_cap, per_customer_cap = _resolve_composed_email_caps(strategy, channel_params)
        sql_query = _assemble_composed_audience_query(
            channel,
            config,
            customer_selection_sql,
            include_visit_type=visit_split,
            sql_suppression=True,
            max_emails=total_cap,
            max_emails_per_customer=per_customer_cap,
        )

    logger.info("Executing %s / %s audience", channel, strategy)
    logger.debug("SQL: %s", sql_query)
    df = _execute_sql_query(config["HANDLER"], sql_query)
    if strategy_cfg.get("execution") == "standalone_query":
        try:
            # Avoid full count() here (re-runs Snowflake SQL); just confirm rows exist.
            sample_n = len(df.take(1))
            logger.info("%s audience: loaded from Snowflake (non-empty=%s)", strategy, sample_n > 0)
        except Exception as exc:
            logger.warning("Could not count %s rows (non-critical): %s", strategy, exc)
    if _get_bubu_email_list_query(hashed=False) and (
        channel.upper() == "DOTCOM"
        or (
            strategy_cfg.get("execution") == "standalone_query"
            and not _is_yes_flag(strategy_cfg.get("sql_suppression"), default=False)
        )
    ):
        logger.info("Applying privacy suppression in Spark for %s / %s", channel, strategy)
        df = _apply_spark_email_suppression(df, config["HANDLER"])

    col_names = {c.upper() for c in df.columns}
    if not (col_names & {"EMAIL", "HASHED_EMAIL", "EMAIL_ADDRESS"}):
        raise ValueError(
            f"Query result missing email column. Available: {df.columns}"
        )
    if visit_split and "VISIT_TYPE_CODE" not in col_names:
        raise ValueError(
            f"Visit split requested but VISIT_TYPE_CODE missing. Available: {df.columns}"
        )
    return df, ["EMAIL"]


def _process_custom_audience(
    config: Dict[str, Any],
    index: Optional[_AudienceRequestIndex] = None,
    **kwargs: Any,
) -> List[Tuple[str, str, str]]:
    """Generate a custom audience using catalog recipe + buyer strategy."""
    params = _resolve_audience_params(
        config, kwargs.pop("audience_name", None), index=index, **kwargs
    )
    audience_name = params.get("audience_name") or params.get("name") or "audience"
    _log_pipeline_step(audience_name, "resolve.params", f"resolved {_summarize_params_for_log(params)}")

    strategy = _normalize_buyer_strategy(params, config)
    strategy_cfg = config["buyer_strategies"][strategy]

    _validate_audience_params(config, params, strategy, strategy_cfg)

    channels = _resolve_channels(params)
    written_files: List[Tuple[str, str, str]] = []
    _log_pipeline_step(
        audience_name,
        "execute.start",
        f"strategy={strategy} channels={channels} — validation passed, starting SQL",
    )

    for channel in channels:
        _log_pipeline_step(audience_name, "execute.sql", f"channel={channel} building and running query")
        df, _ = _execute_channel_audience(
            config, params, channel, strategy, strategy_cfg
        )
        df = df.persist()
        try:
            if params.get("output_split_visit_type") and channel == "DOTCOM":
                _log_pipeline_step(audience_name, "write.files", f"channel={channel} visit-split export")
                split_files = _write_visit_split_files(config, df, params, strategy)
                written_files.extend(split_files)
                if split_files:
                    _log_export_metrics_and_write_customers(
                        df, config, params,
                        audience_name=audience_name, channel=channel, strategy=strategy,
                    )
                continue

            output_path = f"{config['OUTPUT_PATH'].rstrip('/')}/{_build_output_filename(params, channel=channel, config=config)}"
            _log_pipeline_step(audience_name, "write.file", f"channel={channel} path={output_path}")
            row_count = _write_audience_csv(df, output_path)
            if row_count > 0:
                written_files.append((output_path, strategy, channel))
                _log_pipeline_step(
                    audience_name,
                    "write.file",
                    f"channel={channel} wrote hashed emails to {output_path}",
                )
                _log_export_metrics_and_write_customers(
                    df, config, params,
                    audience_name=audience_name, channel=channel, strategy=strategy,
                )
            else:
                _log_pipeline_step(
                    audience_name,
                    "write.file",
                    f"channel={channel} skipped empty result (0 rows): {output_path}",
                )
        finally:
            df.unpersist()

    _log_pipeline_step(
        audience_name,
        "complete",
        f"generated {len(written_files)} file(s)",
    )
    return written_files


_OFFSHELF_SKIP_KEYS = _REQUEST_SKIP_KEYS | frozenset({
    "audience_handler", "audience_type", "active", "automatic_refresh", "onetime",
    "name", "label", "_prepared",
})


def _run_single_yaml_request(
    config: Dict[str, Any],
    audience_type: str,
    row: Dict[str, Any],
    effective_sf_env: str,
    transfer_to_liveramp: Optional[bool],
    index: Optional[_AudienceRequestIndex] = None,
) -> List[Tuple[str, str, str]]:
    """Execute one audience_requests YAML row."""
    params = _prepare_request_params(audience_type, row, config)
    request_name = params.get("audience_name") or audience_type
    _log_pipeline_step(request_name, "request.start", f"type={audience_type}")

    if audience_type == "offshelf" or params.get("audience_handler"):
        handler = params.get("audience_handler", "off_shelf_all_retails_online_omni")
        _log_pipeline_step(request_name, "offshelf.start", f"handler={handler}")
        export_audience_emails(
            handler,
            sf_env=effective_sf_env,
            transfer_to_liveramp=transfer_to_liveramp,
            **{k: v for k, v in params.items() if k not in _OFFSHELF_SKIP_KEYS},
        )
        _log_pipeline_step(request_name, "offshelf.complete", "legacy offshelf handler finished")
        return []

    try:
        written = _process_custom_audience(config, index=index, **params)
    except AudienceValidationError as exc:
        _log_pipeline_step(
            request_name,
            "request.aborted",
            f"validation failed — no audience files generated: {exc}",
            level=logging.ERROR,
        )
        raise

    _log_pipeline_step(request_name, "request.complete", f"generated {len(written)} file(s)")
    return written


def export_custom_audience(audience_name: Optional[str] = None, **kwargs: Any) -> None:
    """
    Run a single audience — by YAML row name or ad-hoc parameters.

    For batch runs from YAML, use run_custom_audience_jobs() (Databricks job entry point).
    """
    _assert_custom_audience_runtime()
    config = _get_custom_audience_config()
    sf_env_param = kwargs.pop("sf_env", None)
    transfer_to_liveramp = kwargs.pop("transfer_to_liveramp", None)
    effective_sf_env = (
        sf_env_param if sf_env_param is not None
        else get_variable(variable_name="sf_env", default_value="default_dev")
    )

    index = _build_request_index(config)
    try:
        if audience_name:
            found = index.get(audience_name)
            if not found:
                raise ValueError(
                    f"Audience '{audience_name}' not found in audience_requests. "
                    f"Add a row under custom_audience.audience_requests in custom_audience_requests.yml"
                )
            audience_type, row = found
            written_files = _run_single_yaml_request(
                config, audience_type, row, effective_sf_env, transfer_to_liveramp, index=index
            )
        else:
            if kwargs.get("channel") and not kwargs.get("buyer_strategy") and not kwargs.get("buyer_type"):
                kwargs["buyer_strategy"] = config.get("parameters", {}).get("defaults", {}).get("buyer_strategy", "active")
            written_files = _process_custom_audience(config, index=index, **kwargs)
    except AudienceValidationError as exc:
        logger.error(
            "Validation failed for %s — audience files were NOT generated: %s",
            audience_name or "ad-hoc audience",
            exc,
        )
        raise

    if not written_files:
        return

    if transfer_to_liveramp is False:
        logger.info("Skipping LiveRamp SFTP (transfer_to_liveramp=False)")
        return

    sftp_config = config.get("parameters", {}).get("sftp", {"port": 22, "to_directory": "files", "known_hosts": "known_hosts"})
    _transfer_files_to_liveramp(written_files, sftp_config, sf_env_override=effective_sf_env)
    logger.info("Completed custom audience. Generated %d file(s)", len(written_files))


def run_custom_audience_jobs(
    run_mode: str = "all",
    audience_type: Optional[str] = None,
    execution_date: Optional[str] = None,
    ignore_refresh_frequency: bool = False,
    **kwargs: Any,
) -> Dict[str, Any]:
    """
    Databricks job entry point — reads audience_requests from custom_audience_requests.yml.

    Processes every eligible row. Skips rows where active=N.
    Use run_mode to filter scheduled vs one-time jobs:
      - all (default): all active rows (ignores refresh_frequency)
      - automatic_refresh: active=Y, automatic_refresh=Y, and refresh_frequency is due
      - onetime: active=Y and onetime=Y

    Schedule the Databricks job on your cadence (e.g. every Monday). Pass
    execution_date from {{job.trigger.time.iso_datetime}} (via context.run_id) or
    explicitly in func_param. Rows with automatic_refresh=Y also need
    flags.refresh_frequency: daily|weekly|monthly|quarterly|yearly.

    Optional audience_type limits to one section (lapsed, new_and_young, eol, active_purchasers, offshelf).
    """
    _assert_custom_audience_runtime()
    config = _get_custom_audience_config()
    sf_env_param = kwargs.pop("sf_env", None)
    transfer_to_liveramp = kwargs.pop("transfer_to_liveramp", None)
    effective_sf_env = (
        sf_env_param if sf_env_param is not None
        else get_variable(variable_name="sf_env", default_value="default_dev")
    )
    job_date = _resolve_job_execution_date(execution_date)
    logger.info(
        "Custom audience job run_mode=%s execution_date=%s ignore_refresh_frequency=%s",
        run_mode,
        job_date,
        ignore_refresh_frequency,
    )

    summary = {"ran": [], "skipped": [], "failed": [], "validation_failed": [], "execution_date": job_date.isoformat()}
    sftp_config = config.get("parameters", {}).get("sftp", {
        "port": 22, "to_directory": "files", "known_hosts": "known_hosts",
    })
    all_written_files: List[Tuple[str, str, str]] = []
    index = _build_request_index(config)

    for req_type, row in index.iter_rows():
        if audience_type and req_type.lower() != _normalize_audience_type(audience_type):
            continue

        request_name = row.get("name") or row.get("label") or req_type
        should_run, reason = _should_run_request(
            row,
            run_mode=run_mode,
            execution_date=job_date,
            config=config,
            ignore_refresh_frequency=ignore_refresh_frequency or run_mode == "all",
        )
        if not should_run:
            logger.info("Skipping %s: %s", request_name, reason)
            summary["skipped"].append({"name": request_name, "type": req_type, "reason": reason})
            continue

        try:
            _log_pipeline_step(request_name, "job.dispatch", f"type={req_type} run_mode={run_mode}")
            written = _run_single_yaml_request(
                config, req_type, row, effective_sf_env, transfer_to_liveramp, index=index
            )
            all_written_files.extend(written)
            summary["ran"].append({"name": request_name, "type": req_type, "files": len(written)})
        except AudienceValidationError as exc:
            logger.error(
                "Validation failed for %s — audience files were NOT generated: %s",
                request_name,
                exc,
            )
            summary["validation_failed"].append({
                "name": request_name,
                "type": req_type,
                "error": str(exc),
            })
        except Exception as exc:
            logger.error("Failed audience request %s: %s", request_name, exc, exc_info=True)
            summary["failed"].append({"name": request_name, "type": req_type, "error": str(exc)})

    if all_written_files and transfer_to_liveramp is not False:
        _transfer_files_to_liveramp(all_written_files, sftp_config, sf_env_override=effective_sf_env)

    logger.info(
        "Custom audience job complete — ran=%d skipped=%d validation_failed=%d failed=%d",
        len(summary["ran"]),
        len(summary["skipped"]),
        len(summary["validation_failed"]),
        len(summary["failed"]),
    )
    return summary


def export_parameterized_custom_audience(channel: str, **kwargs: Any) -> None:
    """Backward-compatible wrapper — delegates to export_custom_audience."""
    export_custom_audience(channel=channel, **kwargs)


def _get_audience_config(audience_type: str) -> Dict[str, Any]:
    """
    Get configuration for a specific audience type.
    
    Args:
        audience_type: Type of audience (e.g., 'new_and_young', 'off_shelf_all_retails_online_omni')
        
    Returns:
        Configuration dictionary for the audience type
        
    Raises:
        ValueError: If configuration not found or missing required keys
    """
    config = _get_context_config("custom_audience_selection", audience_type)
    if not config:
        raise ValueError(
            f"context.config custom_audience_selection.{audience_type} not found "
            "(see customer_dna.yml)"
        )
    
    # Validate required config keys
    required_keys = ["query", "HANDLER", "OUTPUT_PATH"]
    missing_keys = [key for key in required_keys if key not in config]
    if missing_keys:
        raise ValueError(f"Configuration for '{audience_type}' missing required keys: {missing_keys}")
    
    return config


def _process_new_and_young_audience(config: Dict[str, Any], **kwargs: Any) -> List[Tuple[str, str, str]]:
    """
    Process new_and_young audience type.
    
    Args:
        config: Audience configuration
        **kwargs: Parameters for the query
        
    Returns:
        List of tuples (file_path, audience_type, identifier)
    """
    # Validate required parameters
    required_params = ["txn_start_date", "product_category", "min_txn_start_yearmonth"]
    missing = [p for p in required_params if p not in kwargs]
    if missing:
        raise ValueError(f"Missing required parameters for new_and_young: {missing}")
    
    product_category = kwargs["product_category"]
    product_category_pattern = f"%{product_category}%"
    
    # Build SQL parameters
    sql_params = {
        "txn_start_date": kwargs["txn_start_date"],
        "product_category": product_category_pattern,
        "min_txn_start_yearmonth": kwargs["min_txn_start_yearmonth"],
        "suppression_query": _get_suppression_query()
    }
    
    # Execute query
    sql_query = _format_sql_parameters(config["query"], sql_params)
    logger.debug(f"Generated SQL query: {sql_query}")
    df = _execute_sql_query(config["HANDLER"], sql_query)
    
    col_names = {c.upper() for c in df.columns}
    if not (col_names & {"EMAIL", "HASHED_EMAIL", "EMAIL_ADDRESS"}):
        raise ValueError(f"Missing email column in new_and_young output. Available: {df.columns}")

    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    output_filename = f"custom_audience_email_ids_{product_category}_{timestamp}.csv"
    base_path = config['OUTPUT_PATH'].rstrip('/')
    output_path = f"{base_path}/{output_filename}"

    _write_audience_csv(df, output_path)
    
    return [(output_path, "new_and_young", product_category)]


def _process_off_shelf_audience(config: Dict[str, Any], **kwargs: Any) -> List[Tuple[str, str, str]]:
    """
    Process off_shelf_all_retails_online_omni audience type.
    
    Query returns D, R, D-R (or 'D and R') and B, C. Splits into six files:
    (1) Business: D, R, D-R (3 files)
    (2) Consumer: D, R, D-R (3 files)
    
    Args:
        config: Audience configuration
        **kwargs: Parameters (start_date, end_date, months_lookback, visit_type_codes,
                  business_consumer_codes)
        
    Returns:
        List of tuples (file_path, audience_type, visit_type_code)
        
    Raises:
        ValueError: If parameters are invalid or empty
    """
    parameters = config.get("parameters", {})
    
    # Get parameters from config or kwargs (kwargs take precedence)
    start_date = kwargs.get("start_date", parameters.get("start_date", "2024-01-01"))
    end_date = kwargs.get("end_date", parameters.get("end_date", "CURRENT_DATE()"))
    months_lookback = kwargs.get("months_lookback", parameters.get("months_lookback"))
    visit_type_codes = kwargs.get("visit_type_codes", parameters.get("visit_type_codes", ["D", "R"]))
    business_consumer_codes = kwargs.get("business_consumer_codes", parameters.get("business_consumer_codes", ["B", "C"]))
    
    # Past 12 months: if months_lookback set and start_date not overridden, compute start_date
    if months_lookback is not None and "start_date" not in kwargs:
        try:
            n = int(months_lookback)
            start_date = (date.today() - timedelta(days=n * 30)).strftime("%Y-%m-%d")
            logger.info(f"Computed start_date from months_lookback={n}: {start_date}")
        except (TypeError, ValueError):
            pass
    
    # Validate parameters
    if not start_date:
        raise ValueError("start_date cannot be empty")
    if not end_date:
        raise ValueError("end_date cannot be empty")
    if not visit_type_codes or not isinstance(visit_type_codes, list) or len(visit_type_codes) == 0:
        raise ValueError(f"visit_type_codes must be a non-empty list, got: {visit_type_codes}")
    if not business_consumer_codes or not isinstance(business_consumer_codes, list) or len(business_consumer_codes) == 0:
        raise ValueError(f"business_consumer_codes must be a non-empty list, got: {business_consumer_codes}")
    
    # Validate business_consumer_codes values
    valid_bc_codes = {'B', 'C'}
    invalid_bc_codes = set(business_consumer_codes) - valid_bc_codes
    if invalid_bc_codes:
        raise ValueError(f"Invalid business_consumer_codes: {invalid_bc_codes}. Must be 'B' or 'C'")
    
    logger.info("Using parameters:")
    logger.info(f"  start_date = {start_date}")
    logger.info(f"  end_date = {end_date}")
    logger.info(f"  visit_type_codes = {visit_type_codes}")
    logger.info(f"  business_consumer_codes = {business_consumer_codes}")
    
    # Format parameters for SQL
    visit_type_codes_sql = ", ".join([f"'{code}'" for code in visit_type_codes])
    business_consumer_codes_sql = ", ".join([f"'{code}'" for code in business_consumer_codes])
    
    # Format dates for SQL
    if '(' in str(end_date) and ')' in str(end_date):
        end_date_sql = end_date  # SQL function like CURRENT_DATE()
    else:
        end_date_sql = f"'{end_date}'"  # Date string
    
    start_date_sql = f"'{start_date}'"
    
    # Build SQL parameters (no suppression in query; applied in Python below)
    sql_params = {
        "start_date": start_date_sql,
        "end_date": end_date_sql,
        "visit_type_codes": visit_type_codes_sql,
        "business_consumer_codes": business_consumer_codes_sql
    }
    
    # Execute query
    sql_query = _format_sql_parameters(config["query"], sql_params)
    logger.debug(f"Generated SQL query: {sql_query}")
    df_all = _execute_sql_query(config["HANDLER"], sql_query)
    
    # Filter out rows with invalid MSTR_CUST_NMB values (NULL only for simplified query)
    df_all = df_all.filter(F.col("MSTR_CUST_NMB").isNotNull())
    logger.info("Filtered DataFrame to remove null MSTR_CUST_NMB values")
    
    # Remove suppression emails from the final list (bubu_email_list returns hashed EMAIL)
    suppression_sql = _get_suppression_query()
    if suppression_sql:
        try:
            df_suppression = _execute_sql_query(config["HANDLER"], suppression_sql)
            df_suppression = df_suppression.select(F.col("EMAIL").alias("_sup_email")).distinct()
            df_all = df_all.join(df_suppression, F.col("HASHED_EMAIL") == F.col("_sup_email"), "left_anti")
            logger.info("Excluded suppression emails from off-shelf audience")
        except Exception as e:
            logger.warning(f"Could not apply suppression filter (continuing without): {e}")
    else:
        logger.debug("No suppression query configured; skipping suppression filter")
    
    # Try to get record count (optional - continue if it fails)
    try:
        total_records = df_all.count()
        logger.info(f"Retrieved {total_records} total records")
    except Exception as e:
        logger.warning(f"Could not get record count (this is non-critical): {e}")
        logger.info("Continuing with file generation...")
        total_records = None
    
    # Six files: Business D/R/D-R, Consumer D/R/D-R. Query returns D, R, D-R (or 'D and R') and B, C; just split.
    output_visit_types = ["D", "R", "D-R"]
    combinations: List[Tuple[Optional[str], str, str]] = []
    for bc_code in business_consumer_codes:
        audience_type = "business" if bc_code == "B" else "consumer"
        for visit_code in output_visit_types:
            combinations.append((bc_code, visit_code, audience_type))
    
    logger.info(f"Will generate {len(combinations)} files by splitting query result (B/C x D/R/D-R)")
    
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    base_path = config["OUTPUT_PATH"].rstrip("/")
    output_subfolder = "Retail vs. Online vs. Omni OTS Audience"
    written_files: List[Tuple[str, str, str]] = []
    visit_to_channel = {"D": "Online", "R": "Retail", "D-R": "Omni"}
    # Query may return D-R as 'D-R' or 'D and R'
    omni_visit_values = ("D-R", "D and R")

    for business_consumer_code, visit_type_code, audience_type in combinations:
        try:
            logger.info(f"Processing {audience_type} audience with visit_type_code {visit_type_code}")
            bc_filter = F.col("BUSINESS_CONSUMER_CODE") == business_consumer_code
            if visit_type_code == "D-R":
                visit_filter = F.col("VISIT_TYPE_CODE").isin(omni_visit_values)
            else:
                visit_filter = F.col("VISIT_TYPE_CODE") == visit_type_code
            df_filtered = df_all.filter(bc_filter & visit_filter)
            df_output = df_filtered
            try:
                record_count = _normalize_audience_email_output(df_output).count()
                if record_count == 0:
                    logger.warning(f"No records found for {audience_type} with visit_type_code {visit_type_code}, skipping file generation")
                    continue
                logger.info(f"Found {record_count} records for {audience_type} with visit_type_code {visit_type_code}")
            except Exception as e:
                logger.warning(f"Could not get record count for {audience_type}/{visit_type_code} (non-critical): {e}")
                logger.info("Continuing with file generation...")
            col_names = {c.upper() for c in df_output.columns}
            if not (col_names & {"EMAIL", "HASHED_EMAIL", "EMAIL_ADDRESS"}):
                raise ValueError(f"Missing email column in off-shelf output. Available: {df_output.columns}")
            channel_label = visit_to_channel.get(visit_type_code, visit_type_code.replace("-", "_"))
            audience_label = audience_type.capitalize()
            output_filename = f"{audience_label}_{channel_label}_{timestamp}.csv"
            output_path = f"{base_path}/{output_subfolder}/{output_filename}"
            _write_audience_csv(df_output, output_path)
            written_files.append((output_path, audience_type, visit_type_code))
        except Exception as e:
            logger.error(f"Failed to generate {audience_type} audience with visit_type_code {visit_type_code}: {e}")
            logger.warning("Continuing with remaining files...")
    
    if not written_files:
        logger.warning("No files were generated. Check if data exists for the specified filters.")
    
    return written_files


def export_audience_emails(audience_type: str, **kwargs: Any) -> None:
    """
    Generic function to generate audience email lists from Snowflake.
    
    This function supports multiple audience types:
    - 'new_and_young': New and young customers based on transaction data
    - 'off_shelf_all_retails_online_omni': Off-shelf audiences (past 12 months, parameterized):
        Query returns D, R, D-R and B, C; split into six files: Business/Consumer × D/R/D-R.
    
    Results are exported to CSV files. In production environment (sf_env contains 'prod'),
    files are automatically transferred to LiveRamp via SFTP.
    
    Args:
        audience_type (str): Type of audience - 'new_and_young' or 'off_shelf_all_retails_online_omni'
        **kwargs: Parameters specific to the audience type:
            For 'new_and_young':
                - txn_start_date (str): Transaction start date (YYYY-MM-DD)
                - product_category (str): Product category identifier
                - min_txn_start_yearmonth (str): Minimum transaction year-month (YYYYMM)
            For 'off_shelf_all_retails_online_omni' (all parameterized):
                - start_date (str, optional): Override start date (default from config)
                - end_date (str, optional): Override end date (default from config)
                - months_lookback (int, optional): If set, start_date = today - months_lookback*30 days
                - visit_type_codes (list, optional): ['D','R'] for query only. D-R (Omni) derived from same person_id with both.
                - business_consumer_codes (list, optional): ['B','C'] (Business, Consumer)
            For all audience types:
                - sf_env (str, optional): Environment used to decide LiveRamp transfer.
                  If 'prod' (case-insensitive) in sf_env → send files to LiveRamp; otherwise do not.
                  Example: sf_env='prod' → transfer; sf_env='default_dev' or 'dev' → no transfer.
                  If omitted, uses get_variable('sf_env', 'default_dev') (e.g. from os.environ).
                - transfer_to_liveramp (bool, optional): If False, skip SFTP regardless of sf_env.
                  Default None = use sf_env to decide.
    
    Returns:
        None: Writes results to CSV file(s) and optionally transfers to LiveRamp
        
    Raises:
        ValueError: If audience_type is invalid or required parameters are missing
        RuntimeError: If SQL execution or file write fails
        
    Note:
        SFTP transfer to LiveRamp only occurs in production environment.
        SFTP failures are logged but do not fail the overall job.
    """
    # Validate audience_type
    if not audience_type or not isinstance(audience_type, str):
        raise ValueError(f"audience_type must be a non-empty string, got: {audience_type}")
    
    supported_types = ["new_and_young", "off_shelf_all_retails_online_omni"]
    if audience_type not in supported_types:
        raise ValueError(f"Unsupported audience_type: '{audience_type}'. Supported types: {supported_types}")
    
    logger.info(f"Starting audience generation for type: {audience_type}")
    
    # sf_env: caller can pass to control LiveRamp (prod=send, dev/default_dev=do not send)
    sf_env_param = kwargs.pop("sf_env", None)
    transfer_to_liveramp = kwargs.pop("transfer_to_liveramp", None)
    effective_sf_env = sf_env_param if sf_env_param is not None else get_variable(variable_name='sf_env', default_value='default_dev')
    if sf_env_param is not None:
        logger.info(f"Using sf_env from parameter: {effective_sf_env}")
    if transfer_to_liveramp is False:
        logger.info("transfer_to_liveramp=False: will skip LiveRamp SFTP")
    
    try:
        # Get configuration
        config = _get_audience_config(audience_type)
        
        # Process based on audience type
        if audience_type == "new_and_young":
            written_files = _process_new_and_young_audience(config, **kwargs)
        elif audience_type == "off_shelf_all_retails_online_omni":
            written_files = _process_off_shelf_audience(config, **kwargs)
        else:
            # This should never happen due to validation above, but kept for safety
            raise ValueError(f"Unsupported audience_type: {audience_type}. Supported types: {supported_types}")
        
        # Validate that files were generated
        if not written_files:
            logger.warning(f"No files were generated for audience_type '{audience_type}'")
            return
        
        # Transfer files to LiveRamp when prod (use sf_env param or get_variable); skip if transfer_to_liveramp=False
        if transfer_to_liveramp is False:
            logger.info("Skipping LiveRamp SFTP (transfer_to_liveramp=False)")
        else:
            parameters = config.get("parameters", {})
            sftp_config = parameters.get("sftp", {})
            if sftp_config or audience_type == "new_and_young":  # new_and_young uses default SFTP settings
                if not sftp_config:
                    sftp_config = {"port": 22, "to_directory": "files", "known_hosts": "known_hosts"}
                _transfer_files_to_liveramp(written_files, sftp_config, sf_env_override=effective_sf_env)
        
        logger.info(f"Completed generation of {audience_type} audience. Generated {len(written_files)} file(s)")
        
    except (ValueError, RuntimeError) as e:
        logger.error(f"Failed to generate {audience_type} audience: {e}")
        raise
    except Exception as e:
        logger.error(f"Unexpected error generating {audience_type} audience: {e}", exc_info=True)
        raise RuntimeError(f"Unexpected error: {e}") from e


# Convenience wrapper functions for backward compatibility
def export_custom_audience_emails(**kwargs: Any) -> None:
    """
    Generate custom audience email list from Snowflake (new and young customers).
    
    This is a convenience wrapper for export_audience_emails(audience_type='new_and_young', ...).
    
    Args:
        txn_start_date (str): Transaction start date (YYYY-MM-DD)
        product_category (str): Product category identifier
        min_txn_start_yearmonth (str): Minimum transaction year-month (YYYYMM)
    
    Returns:
        None: Writes results to CSV file and optionally transfers to LiveRamp
    """
    export_audience_emails("new_and_young", **kwargs)


def export_all_off_shelf_audiences(**kwargs: Any) -> None:
    """
    Generate all off-shelf audience email lists using a single query.
    
    This is a convenience wrapper for export_audience_emails(audience_type='off_shelf_all_retails_online_omni', ...).
    
    Args:
        **kwargs: Optional parameters that can override config:
            - start_date (str): Override start date
            - end_date (str): Override end date
            - visit_type_codes (list): Override visit type codes
            - business_consumer_codes (list): Override business/consumer codes
            - sf_env (str): If 'prod' → send files to LiveRamp; if 'dev'/'default_dev' → do not send.
              Omit to use get_variable('sf_env', 'default_dev').
            - transfer_to_liveramp (bool): If False, skip SFTP to LiveRamp regardless of sf_env.
    
    Returns:
        None: Writes results to CSV files and optionally transfers to LiveRamp
    """
    export_audience_emails("off_shelf_all_retails_online_omni", **kwargs)


# Legacy wrapper functions for backward compatibility
def export_business_audience_emails(visit_type_code: str, **kwargs: Any) -> None:
    """
    Generate business off-shelf audience email list.
    
    Note: This function is deprecated. Use export_audience_emails('off_shelf_all_retails_online_omni', ...) instead.
    
    Args:
        visit_type_code (str): Visit type code - 'D', 'R', or 'D-R'
        **kwargs: Additional optional parameters
    """
    logger.warning("export_business_audience_emails() is deprecated. Use export_audience_emails('off_shelf_all_retails_online_omni', ...) instead.")
    export_all_off_shelf_audiences(**kwargs)


def export_consumer_audience_emails(visit_type_code: str, **kwargs: Any) -> None:
    """
    Generate consumer off-shelf audience email list.
    
    Note: This function is deprecated. Use export_audience_emails('off_shelf_all_retails_online_omni', ...) instead.
    
    Args:
        visit_type_code (str): Visit type code - 'D', 'R', or 'D-R'
        **kwargs: Additional optional parameters
    """
    logger.warning("export_consumer_audience_emails() is deprecated. Use export_audience_emails('off_shelf_all_retails_online_omni', ...) instead.")
    export_all_off_shelf_audiences(**kwargs)
