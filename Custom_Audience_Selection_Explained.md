# Staples Custom Audience Automation Engine — Comprehensive Technical & Business Guide

An end-to-end breakdown of how [`Custom_Audience_Selection.py`](file:///c:/Users/BogCh001/Documents/Custom_Audience/Custom_Audience_Selection.py) operates, how YAML configuration files drive runtime SQL generation, and how millions of raw enterprise transactions become privacy-compliant, SHA-256 hashed audience segments ready for LiveRamp activation.

---

## 1. Executive Summary: What Problem Does This Solve?

Staples operates two massive sales engines:
1. **Staples Advantage (SA / Contract):** B2B contract sales serving enterprise accounts, government entities, healthcare systems, schools, and commercial organizations.
2. **Staples.com & Retail (DOTCOM):** Consumer and small business retail stores plus the e-commerce website.

Brand partners (such as **3M, HP, Canon, Clorox, Kimberly-Clark, Newell, Reckitt Benckiser**) regularly invest advertising dollars through **Staples Media Network (SMN)** to reach relevant customers. For example:
- *"Find all businesses who bought commercial printers 1 to 2 years ago, but haven't bought ink/toner in the past 6 months."*
- *"Find healthcare facilities managers who buy cleaning supplies but have never purchased Reckitt disinfectant wipes."*
- *"Find retail consumers who buy high-volume breakroom coffee online and in-store."*

### Why an Automated Engine is Needed
Traditionally, building these lists required a data engineer to write bespoke SQL queries for every request, manually export CSVs, hash emails, run suppression lists, and SFTP the files to LiveRamp. 

[`Custom_Audience_Selection.py`](file:///c:/Users/BogCh001/Documents/Custom_Audience/Custom_Audience_Selection.py) transforms this into a **fully declarative, YAML-driven data pipeline**:
- Marketers and analysts define *what* they want in [`custom_audience_request.yml`](file:///c:/Users/BogCh001/Documents/Custom_Audience/custom_audience_request.yml).
- The engine figures out *how* to build it: validating parameters, querying Snowflake, applying deduplication and privacy suppression, hashing emails via SHA-256, formatting standard SMN filenames, and securely uploading to LiveRamp via SFTP.

---

## 2. End-to-End System Architecture

The following diagram illustrates how the system moves from business rules to live digital campaigns:

```mermaid
flowchart TD
    subgraph CONFIG["1. Declarative Configuration"]
        REQ["custom_audience_request.yml<br/>(Campaign rows, filters, cadences)"]
        SRC["custom_audience_source.yml<br/>(SQL templates, defaults, schemas)"]
    end

    subgraph ENGINE["2. Databricks Processing Engine (Custom_Audience_Selection.py)"]
        INIT["Job Entry Point<br/>run_custom_audience_jobs()"]
        MERGE["Multi-Layer Parameter Inheritance"]
        SCHED{"Schedule Due Check<br/>(daily/weekly/monthly)"}
        VAL["Pre-Flight Cross-Filter Validation"]
        SQLGEN["Dynamic SQL Query Assembly"]
    end

    subgraph DATA["3. Enterprise Data Warehouse (Snowflake)"]
        TRANS["Transaction Tables<br/>(F_SHIP_LN_ALL_V / SVL_CPN_ALLOC_SUMMARY)"]
        PROD["Product & Hierarchy Master<br/>(PYRAMID_PDT_CORE_V / PRODUCT_MASTER)"]
        IDMAP["Identity & Account Resolution<br/>(PERSON_PROFILE / NEXT_GEN_SLS_CONTACTS)"]
    end

    subgraph TRANSFORMS["4. PySpark Data Processing & Privacy"]
        DEDUP["Customer & Email Deduplication"]
        BUBU["BUBU Opt-Out Suppression"]
        HASH["SHA-256 Hashing: SHA2(LOWER(TRIM(EMAIL)), 256)"]
        CAP["Per-Customer Email Capping"]
    end

    subgraph DELIVERY["5. Outputs & Activation"]
        RAMP["LiveRamp SFTP Server<br/>(SMN_*.csv Audience Files)"]
        AUDIT["Internal Audit CSVs<br/>(Purchase diagnostics & customer tracking)"]
    end

    REQ --> MERGE
    SRC --> MERGE
    INIT --> MERGE --> SCHED
    SCHED -- "Due" --> VAL --> SQLGEN
    SCHED -- "Skip" --> SKIP["Log Reason & Continue"]
    SQLGEN --> TRANS & PROD & IDMAP
    TRANS & PROD & IDMAP --> DEDUP --> BUBU --> HASH --> CAP
    CAP --> RAMP
    CAP --> AUDIT
```

---

## 3. Configuration Architecture: Decoupled Business & Technical Rules

The engine strictly separates **business targeting criteria** from **underlying database mechanics** using two primary configuration files:

### A. [`custom_audience_request.yml`](file:///c:/Users/BogCh001/Documents/Custom_Audience/custom_audience_request.yml) (The "What")
Contains the list of campaigns and audiences to build. Each section groups audiences by type and defines shared defaults so individual rows only specify what makes them unique:

```yaml
custom_audience:
  audience_requests:
    lapsed:
      defaults:
        flags: { active: Y, automatic_refresh: Y, refresh_frequency: monthly }
      requests:
        - name: Xerox-Lexmark-Lapsed-Printer-Buyers
          filters:
            sku: "24503592,24505740,24510127,..."
```

### B. [`custom_audience_source.yml`](file:///c:/Users/BogCh001/Documents/Custom_Audience/custom_audience_source.yml) (The "How")
Contains the reusable database logic: SQL query templates, buyer strategy definitions, filter mappings, cross-filter validation rules, and SFTP endpoints.

### Multi-Layer Parameter Inheritance
When processing an audience row, [`_prepare_request_params()`](file:///c:/Users/BogCh001/Documents/Custom_Audience/Custom_Audience_Selection.py#L1450) resolves configuration parameters using a 4-tier hierarchy where later layers override earlier ones:

$$\text{Global Defaults} \longrightarrow \text{Audience Type Defaults} \longrightarrow \text{Section Defaults} \longrightarrow \text{Row-Level Overrides}$$

- **Global Defaults:** `lookback_months: 12`, `grain: MONTH`, `sftp.port: 22`.
- **Audience Type Defaults:** `lapsed` gets `channel: SA`, `buyer_strategy: lapsed`, `lapsed_window: {inner: 6, outer: 12}`.
- **Section Defaults:** Overrides applied across all rows in a section (e.g. `refresh_frequency: monthly`).
- **Row-Level Overrides:** Custom SKUs, vendor names, explicit dates, or custom file names.

---

## 4. Audience Logic & Buyer Selection Strategies

At the heart of the engine is the **Buyer Strategy** system. A buyer strategy defines the mathematical rule used to decide whether a customer qualifies for an audience.

| Buyer Strategy | Selection Mode | Primary Use Case | Output Tactic Token |
| :--- | :--- | :--- | :--- |
| `active` | `distinct` | Customers who purchased within a lookback window | `ACTIVEBUYER` |
| `lapsed` | `lapsed_except` | Customers who purchased in an outer window but NOT recently | `LAPSEDBUYER` |
| `new` / `new_and_young` | `first_purchase` / `standalone_query` | Customers whose first qualifying order occurred recently | `NEWBUYER` / `NEWYOUNGBUYER` |
| `master_customer_list` | `standalone_query` (composed) | Specific target account numbers (ABM campaigns) | `CUSTOM` |
| `vertical_market` | `standalone_query` (composed) | Industry verticals + job title decision-makers | `CUSTOM` |
| `conquest` (Non-Buyers) | `vendor_exclude` | Bought category $X$ but never bought vendor $Y$ | `NONBUYER` |
| `lapsed_class_or_dept` | `standalone_query` (composed) | Multi-category OR union with combined lapsed exclusion | `LAPSEDBUYER` |

---

### Detailed Strategy Deep-Dive

#### 1. Active Buyers (`active` / `distinct`)
- **Concept:** Anyone who purchased qualifying items at least once within the past $N$ months (default: 12 or 24 months).
- **Date Boundary:** $\text{Transaction Date} \in [\text{CURRENT\_DATE}() - N \text{ months}, \text{CURRENT\_DATE}()]$.
- **SQL Implementation:**
  ```sql
  SELECT DISTINCT CUSTOMER_ID
  FROM ({base_transaction_query}) b
  ```

---

#### 2. Lapsed Buyers (`lapsed` / `lapsed_except`): The "Hole-in-the-Donut" Window
- **Concept:** Target past customers to re-engage them before they churn completely, while **excluding** customers who bought recently (so marketing budget is not wasted on already-active buyers).
- **The Date Windows:**
  - **Outer Window ($W_{outer}$):** Total lookback period (e.g. 24 months).
  - **Inner Window ($W_{inner}$):** Recent exclusion period (e.g. 6 months).
  - **Qualifying Window:** Customers who bought between 6 and 24 months ago, and placed **0 orders** in the last 6 months.

```text
[ Past 24 Months                                                        Today ]
├──────────────────────────────────────┬────────────────────────────────┤
│       QUALIFYING HISTORICAL WINDOW   │   RECENT EXCLUSION WINDOW      │
│       (Purchased 6 to 24 mos ago)   │   (Must have ZERO purchases)   │
│       ✅ ALLOWED                     │   ❌ EXCLUDED                  │
└──────────────────────────────────────┴────────────────────────────────┘
                                       ▲
                                    Inner Boundary (e.g. -6 Months)
```

- **Optimized SQL Implementation:**
  Instead of running two massive table scans and subtracting them with `EXCEPT`, [`_build_lapsed_except_selection()`](file:///c:/Users/BogCh001/Documents/Custom_Audience/Custom_Audience_Selection.py#L2492) executes a single scan over the outer window and uses a `HAVING` clause to filter out anyone with recent activity:
  ```sql
  SELECT CUSTOMER_ID
  FROM ({base_transaction_query}) t
  GROUP BY CUSTOMER_ID
  HAVING MAX(TRANSACTION_DATE) < DATEADD(MONTH, -6, CURRENT_DATE())
  ```
  *Why this is brilliant:* If a customer's `MAX(TRANSACTION_DATE)` is older than 6 months, their most recent purchase is in the historical window and they have zero purchases in the last 6 months. This achieves the exact same business logic with a fraction of Snowflake warehouse compute.

---

#### 3. New & Young Buyers (`new_and_young` / `first_purchase`)
- **Concept:** Identify accounts that newly entered a product category (e.g., bought JanSan / Cleaning products for the first time in company history).
- **Logic:**
  1. For each customer account, find the earliest recorded transaction date in the category: `MIN(ORD_TMS)`.
  2. If that first transaction occurred within the recent lookback window (e.g. within the last 12 months), the account is classified as "New & Young".
- **SQL Implementation ([`_build_first_purchase_selection`](file:///c:/Users/BogCh001/Documents/Custom_Audience/Custom_Audience_Selection.py#L2513)):**
  ```sql
  SELECT CUSTOMER_ID FROM (
      SELECT CUSTOMER_ID, MIN(TRANSACTION_DATE) AS first_purchase
      FROM ({base_transaction_query}) txns
      GROUP BY CUSTOMER_ID
  ) fp
  WHERE first_purchase >= DATEADD(MONTH, -12, CURRENT_DATE())
  ```

---

#### 4. Master Customer List (`master_customer_list`)
- **Concept:** Account-Based Marketing (ABM). Staples sales reps or vendor partners supply a list of specific enterprise customer IDs (e.g., top healthcare accounts, declining contract customers).
- **Logic:**
  1. Accepts IDs inline (`master_customer_num: "1621279,70104006"`) or from text files stored in `configs/offer_build/master_customer_lists/`.
  2. Converts IDs into a Snowflake virtual table: `(VALUES (1621279),(70104006)) AS mc(mstr_cust_nmb)`.
  3. Joins against `D_CUST_FLAT_V` to ensure accounts are active contract accounts (`SRC_SYS_CD = '08'`, `SRC_MSTR_CUST_STAT_CD = 'ACT'`, `DO_NOT_MKT_IND = 'N'`).
  4. Joins to contact tables to resolve authorized marketable business email addresses.

---

#### 5. Firmographic Vertical Market (`vertical_market`)
- **Concept:** Target organizations by industry classification rather than product purchase history alone.
- **Data Source:** `CAP.PRD_CONTR_DMV.D_CUST_MSTR_FRMGRPHC_V`.
- **Filtering Options:**
  - `vertical_market`: Matches `ULTMT_CMPY_VERTICAL_MKT_DSCR` (e.g. `LODGING AND RESTAURANTS`, `HOSPITALS`, `MANUFACTURING`).
  - `industry`: Optional sub-filter on `SPLS_INDUS_NM` (e.g. `FINANCIAL NON BANKING`).
  - `vendor`: Optional condition requiring the account to have purchased from a specific vendor within the lookback window.
  - `decision_maker`: Filters contacts by job authority (see Section 6).

---

#### 6. Conquest / Non-Buyer Logic (`vendor_exclude`)
- **Concept:** Win customers over from competing brands. Target customers who buy a general product category (e.g. Paper Towels, Department 51), but **have never purchased the sponsoring brand** (e.g. Kimberly-Clark).
- **Difference from `brand_exclude`:**
  - `brand_exclude`: Row-level filter. Simply removes that brand from the items counted toward qualification.
  - `vendor_exclude`: **Customer-level exclusion**. It uses a `NOT EXISTS` subquery against the customer's entire transaction history. If an account has purchased *any* product from the excluded vendor within the lookback window, the entire customer account is eliminated from the audience.
- **SQL Implementation ([`_build_vendor_exclude_filter`](file:///c:/Users/BogCh001/Documents/Custom_Audience/Custom_Audience_Selection.py#L2208)):**
  ```sql
  AND NOT EXISTS (
      SELECT 1
      FROM CAP.PRD_CONTR_DMV.F_SHIP_LN_ALL_V vex
      INNER JOIN pyramid_core_dedup vex_core
          ON vex_core.SKU = TRIM(REGEXP_REPLACE(vex.SKU_NUMBER::VARCHAR, '^0+', ''))
      WHERE vex.MSTR_CUST_NMB = txn.MSTR_CUST_NMB
        AND vex.ORD_TMS >= DATEADD(MONTH, -24, CURRENT_DATE())
        AND UPPER(COALESCE(vex_core.UNIFIED_VENDOR_NAME, 'Unknown')) IN ('KIMBERLY CLARK PROFESSIONAL')
  )
  ```

---

#### 7. Multi-Category Lapsed Union (`lapsed_class_or_dept`)
- **Concept:** Sometimes an audience spans multiple product hierarchies (e.g. Class 759 *OR* Department 90). In standard SQL, specifying both `class` and `dept_id` creates an `AND` condition.
- **Solution:** [`lapsed_class_or_dept`](file:///c:/Users/BogCh001/Documents/Custom_Audience/custom_audience_source.yml#L359) performs a `UNION ALL` of the two independent transaction streams into a single pool, then applies the lapsed exclusion across the combined purchase pool. If a customer bought Class 759 last week, they are excluded even if their Department 90 purchase was 8 months ago.

---

## 5. Channel Mechanics: SA vs. DOTCOM

Staples stores customer data in two different structures depending on the channel:

| Feature | Staples Advantage (`SA`) | Staples.com & Retail (`DOTCOM`) |
| :--- | :--- | :--- |
| **Business Scope** | B2B Contract / Enterprise | Retail Stores & E-commerce |
| **Customer Identifier** | `MSTR_CUST_NMB` (Master Customer Number) | `PRIMARY_PERSON_ID` / `CUSTOMER_ID` |
| **Transaction Table** | `CAP.PRD_CONTR_DMV.F_SHIP_LN_ALL_V` | `CAP.PRD_MKTG_BIV.SVL_CPN_ALLOC_SUMMARY` |
| **Transaction Date Column** | `txn.ORD_TMS` (Order Timestamp) | `txn.SALES_VISIT_DATE` |
| **Product Master Join** | `D_US_CONTR_PDT_A_V` & `PYRAMID_PDT_HRC_V` | `CAP.PRD_MKTG_BIV.ITEM` & `PYRAMID_PDT_CORE_V` |
| **Email Resolution** | `EDH.CUSTOMER.*` (SBA users & Salesforce contacts) | `CAP.PRD_MKTG_BIV.PERSON_PROFILE` |
| **Visit Type Segments** | N/A (Direct delivery / contract invoice) | Online (`D`), Retail (`R`), Omni (`D-R`) |

### When Channel is Set to `BOTH`
When a request sets `channel: BOTH` (e.g., `Coffee-Month-Food-Breakroom-Buyers`), the engine automatically executes two completely separate pipelines:
1. Runs the **SA** query, resolves B2B buyer emails, and outputs `SMN_SA_...csv`.
2. Runs the **DOTCOM** query, resolves consumer emails, and outputs `SMN_DOTCOM_...csv`.

### DOTCOM Visit Type Splitting
For retail campaigns, marketers often want to split retail-only shoppers from online shoppers. If `output.split_by_visit_type: true` is configured, [`_write_visit_split_files()`](file:///c:/Users/BogCh001/Documents/Custom_Audience/Custom_Audience_Selection.py#L4020) splits the final DataFrame into three separate CSV files:
- **`Online` (Code `D`):** Customers who purchased exclusively on Staples.com.
- **`Retail` (Code `R`):** Customers who purchased exclusively in physical retail stores.
- **`Omni` (Code `D-R`):** High-value omnichannel customers who purchased in both channels.

---

## 6. The Filter Ecosystem (How Products & Accounts Are Targetable)

The engine provides a rich declarative syntax in YAML that converts into optimized SQL predicates:

```text
YAML Filter Key             Target Snowflake Field                         Lookup / Join Strategy
─────────────────────────────────────────────────────────────────────────────────────────────────────────────
sku / sku_list              SKU_NUMBER / SKU_NUM                           Direct IN clause or file load
dept_id                     HIERARCHY_CORP_DEPARTMENT_ID                   INNER JOIN EDH.PRODUCT.PRODUCT_MASTER
dept / department           PDT_DPT_SRC_DSCR / DEPARTMENT_DESC             CAP Product Master join
class (by num)              CLASS_ID / SA_CLASS_ID / PPH_CLASS_ID          PYRAMID_PDT_HRC_V pre-filtered CTE
class (by name)             CLASS_NAME / PPH_CLASS_NAME                    PYRAMID_PDT_HRC_V join
vendor                      UNIFIED_VENDOR_NAME                            PYRAMID_PDT_CORE_V deduplicated CTE
brand                       UNIFIED_BRAND_NAME / BRAND_NAME                PYRAMID_PDT_CORE_V deduplicated CTE
eco_id                      ECO_ID_IND = 'Y'                               EDH.PRODUCT.PRODUCT_MASTER subquery
master_customer_num         MSTR_CUST_NMB                                  VALUES table + D_CUST_FLAT_V
vertical_market             ULTMT_CMPY_VERTICAL_MKT_DSCR                   D_CUST_MSTR_FRMGRPHC_V join
industry                    SPLS_INDUS_NM                                  D_CUST_MSTR_FRMGRPHC_V join
decision_maker              TITLE or AREAS_OF_INFLUENCE                    NEXT_GEN_SLS_CONTACTS_MSTR_V join
brand_exclude               UNIFIED_BRAND_NAME NOT IN (...)                Row-level product exclusion
vendor_exclude              UNIFIED_VENDOR_NAME                           Customer-level NOT EXISTS subquery
```

### Decision Maker Targeting: Titles vs. Areas of Influence
When targeting enterprise accounts, marketing to generic company inboxes yields poor results. The engine inspects `CAP.PRD_USD_OPV.NEXT_GEN_SLS_CONTACTS_MSTR_V` using two strategies:
1. **`decision_maker_titles` (Recommended & Default):** Performs pattern matching against contact titles (`TITLE ILIKE ANY ('%FACILITY MANAGER%', '%DIRECTOR OF OPERATIONS%', '%PURCHASING%')`).
2. **`decision_maker_areas`:** Checks structured purchasing authority tags in `AREAS_OF_INFLUENCE` (e.g. `Facilities - DM`, `Safety - DM`). 
   > [!TIP]
   > Title matching is heavily preferred in production because `AREAS_OF_INFLUENCE` is sparsely populated; many verified facilities managers have real job titles but no explicit area tag.

---

## 7. Pre-Flight Validation & Error Safety

Before sending heavy queries to Snowflake, [`_validate_audience_params()`](file:///c:/Users/BogCh001/Documents/Custom_Audience/Custom_Audience_Selection.py#L3144) runs a comprehensive suite of pre-flight checks:

```mermaid
flowchart TD
    V1["1. Product Filter Check<br/>At least one valid product criteria present?"] --> V2
    V2["2. Cross-Filter SKU Validation<br/>Do provided SKUs belong to the stated Vendor in Pyramid?"] --> V3
    V3["3. Cross-Filter Brand Validation<br/>Does the Brand belong to the stated Vendor?"] --> V4
    V4["4. Window Logic Validation<br/>Is lapsed_inner_months < lapsed_outer_months?"] --> V5
    V5["5. Channel Constraint Validation<br/>Are visit_type_codes applied only to DOTCOM?"]
```

### Non-Destructive Execution Guardrail
If an audience row has invalid configuration (e.g., a typo in a SKU or an inverted lapsed window):
- It raises `AudienceValidationError`.
- The engine records the failure in `summary["validation_failed"]`.
- **The rest of the batch continues running.** One bad campaign definition will **never** abort or crash the remaining 40+ production audiences.

---

## 8. Data Privacy, Suppression & Security

Because audience files are delivered to external ad networks via LiveRamp, data privacy and compliance are strictly enforced in Python and PySpark:

### 1. The BUBU Opt-Out Suppression List
The BUBU (Business & Consumer Unsubscribe) list contains all customers who have opted out of marketing communications or submitted privacy requests.
- The engine queries the master suppression list via `_get_bubu_email_list_query()`.
- Suppression is applied via a PySpark **left-anti join** ([`_apply_spark_email_suppression`](file:///c:/Users/BogCh001/Documents/Custom_Audience/Custom_Audience_Selection.py#L147)):
  ```python
  df.join(supp_df, F.lower(F.col("EMAIL")) == F.col("SUPPRESS_EMAIL"), "left_anti")
  ```
  *Why left-anti in Spark:* Performing massive `NOT IN` subqueries inside complex Snowflake joins causes severe query plan degradation. Running the anti-join in PySpark keeps the Snowflake query fast and lightweight.

### 2. Internal Domain & Malformed Email Exclusion
Emails matching internal Staples test accounts or invalid syntax are automatically stripped:
- `EMAIL NOT ILIKE '%@staples.%'` and `NOT ILIKE '%staples.com%'`
- Excludes dummy domains (`test.com`, `none.com`, `none.none`, `****.***`)
- Verifies deliverability indicators (`VALID_IND = 'Y'`, `DELIVERABLE_IND = 'Y'`, `HARD_BOUNCE_COUNT = 0`).

### 3. One-Way Cryptographic SHA-256 Hashing
No raw customer email address ever leaves Staples storage.
Before export, [`_normalize_audience_email_output()`](file:///c:/Users/BogCh001/Documents/Custom_Audience/Custom_Audience_Selection.py#L256) standardizes and hashes the email:
$$\text{EMAIL} = \text{SHA-256}(\text{LOWER}(\text{TRIM}(\text{email\_address})))$$
The resulting output file contains a single column named `EMAIL` with 64-character hexadecimal hashes.

### 4. Per-Customer Account Capping
Large enterprise accounts (like major banks or hospital networks) may have 5,000+ registered buyer emails. If unconstrained, a single customer could dominate 50% of an ad campaign's reach.
- The parameter `max_emails: 999` (or `max_emails_per_customer`) enforces a per-account ceiling using Snowflake's `QUALIFY` clause:
  ```sql
  QUALIFY ROW_NUMBER() OVER (PARTITION BY CUSTOMER_ID ORDER BY EMAIL) <= 999
  ```

---

## 9. LiveRamp Naming Taxonomy & SFTP Delivery

### Standard SMN File Naming Convention
Files sent to LiveRamp must follow strict taxonomy naming conventions so ad platforms can automatically parse the audience metadata:

```text
SMN_{BU}_{VENDOR}_{BRAND}_{TACTIC}[_{VISIT}]_AUDIENCE[_{TIMESTAMP}].csv
```

- **`BU`:** Business Unit (`SA` or `DOTCOM`).
- **`VENDOR`:** Sponsoring vendor token (e.g. `DYMO`, `CANON`, `3M`, `RECKITT`).
- **`BRAND`:** Brand or category identifier (e.g. `LABELPRINTERS`, `INKTONER`, `HEALTHCARE`).
- **`TACTIC`:** Strategy indicator (`ACTIVEBUYER`, `LAPSEDBUYER`, `NEWBUYER`, `CUSTOM`, `NONBUYER`).
- **`VISIT`:** Optional DOTCOM visit split (`ONLINE`, `RETAIL`, `OMNI`).

*Real Production Examples:*
- `SMN_SA_CANON_INKTONER_LAPSEDBUYER_AUDIENCE.csv`
- `SMN_SA_3M_HEALTHCARE_CUSTOM_AUDIENCE.csv`
- `SMN_DOTCOM_NEWELL_INKWRITING_LAPSEDBUYER_AUDIENCE.csv`

### Production Environment Gating
To prevent test or development runs from accidentally uploading mock data into live ad platforms, [`_transfer_files_to_liveramp()`](file:///c:/Users/BogCh001/Documents/Custom_Audience/Custom_Audience_Selection.py#L390) includes an environment check:
```python
effective_env = get_variable(variable_name='sf_env', default_value='default_dev').lower()
if 'prod' not in effective_env:
    logger.info("Skipping SFTP transfer (environment: %s, not production)", effective_env)
    return
```
Files are **only** SFTP'd to LiveRamp when running on a production Databricks cluster where `sf_env` contains `'prod'`.

---

## 10. Scheduling & Automated Cadence Engine

Audience lists need regular updates as customers make new purchases. The engine supports scheduled execution via [`run_custom_audience_jobs()`](file:///c:/Users/BogCh001/Documents/Custom_Audience/Custom_Audience_Selection.py#L4378):

### Run Modes
- `run_mode="all"`: Runs every active row (`active: Y`), ignoring schedule cadences. Ideal for ad-hoc manual execution or catch-up runs.
- `run_mode="onetime"`: Runs only rows flagged with `onetime: Y`. Ideal for single-flight seasonal promotions.
- `run_mode="automatic_refresh"`: Evaluates the row's `refresh_frequency` against the current calendar date.

### Anchor Weekday Cadence Logic
To avoid running expensive queries daily, the Databricks job runs on a set schedule (e.g. every Monday morning). The function [`_is_refresh_frequency_due()`](file:///c:/Users/BogCh001/Documents/Custom_Audience/Custom_Audience_Selection.py#L1615) calculates eligibility:
- `daily`: Runs every execution.
- `weekly`: Runs on the anchor weekday (default: Monday).
- `biweekly`: Runs on the anchor weekday of even-numbered ISO calendar weeks.
- `monthly`: Runs on the **first anchor weekday of the month** (e.g. the first Monday of each month, `day <= 7`).
- `quarterly`: Runs on the first anchor weekday of quarter-start months (January, April, July, October).
- `yearly`: Runs on the first anchor weekday of January.

---

## 11. Complete Code Reference: Function Directory

| Pipeline Stage | Primary Function(s) | Role & Responsibility |
| :--- | :--- | :--- |
| **Orchestration** | `run_custom_audience_jobs()` | Main Databricks job entry point; loops through eligible requests, coordinates SFTP. |
| | `export_custom_audience()` | Runs a single audience by row name or ad-hoc parameters. |
| | `_run_single_yaml_request()` | Dispatches execution for one YAML row. |
| **Config & Indexing** | `_build_request_index()` | Indexes YAML audience requests for $O(1)$ fast lookup. |
| | `_prepare_request_params()` | Merges multi-layer defaults and flattens nested YAML blocks. |
| | `_flatten_request_row()` | Normalizes filters, dates, flags, and taxonomy overrides into flat kwargs. |
| **Scheduling** | `_should_run_request()` | Evaluates `active`, `onetime`, and `refresh_frequency` against execution date. |
| | `_is_refresh_frequency_due()` | Calculates calendar eligibility for weekly, monthly, and quarterly schedules. |
| **Validation** | `_validate_audience_params()` | Coordinates pre-flight checks (filters, dates, cross-filter integrity). |
| | `_validate_sku_attribute_rule()` | Verifies in Snowflake that requested SKUs match stated vendor/brand. |
| | `_validate_vendor_brand_rule()` | Verifies brand exists under the vendor hierarchy. |
| **SQL Assembly** | `_execute_channel_audience()` | Assembles and executes final Snowflake query for a channel. |
| | `_build_customer_selection()` | Selects customer IDs using the strategy (`distinct`, `lapsed_except`, etc.). |
| | `_build_base_query()` | Injects parameters into base channel transaction templates. |
| | `_build_sa_base_query_fragments()` | Dynamically omits unused joins in SA queries to optimize database runtime. |
| | `_build_flat_dotcom_audience_query()` | Generates un-nested single-WITH chain for DOTCOM queries. |
| | `_assemble_composed_audience_query()` | Merges customer selection + email mapping + suppression + per-customer caps. |
| **Spark & Privacy** | `_apply_spark_email_suppression()` | Executes Spark `left_anti` join to eliminate BUBU opt-outs. |
| | `_normalize_audience_email_output()` | Normalizes text and executes SHA-256 cryptographic hashing. |
| | `_write_audience_csv()` | Writes single-column hashed CSV to storage using `take(1)` safety probe. |
| | `_write_visit_split_files()` | Partitions DOTCOM audience into Online, Retail, and Omni CSV files. |
| **Diagnostics & Auditing** | `_log_export_metrics_and_write_customers()` | Writes internal customer account count CSVs (not sent to LiveRamp). |
| | `_log_audience_purchase_diagnostics()` | Calculates min/max purchase dates and median days since last purchase. |
| **SFTP Transfer** | `_transfer_files_to_liveramp()` | Production-gated SFTP client delivering final audience files to LiveRamp. |

---

## 12. Glossary of Staples & AdTech Terminology

- **SA (Staples Advantage):** Staples' B2B contract division serving commercial enterprise accounts.
- **DOTCOM:** Staples' retail store chain and e-commerce web platform (`Staples.com`).
- **SMN (Staples Media Network):** Staples' retail media network, enabling brand partners to run targeted ads using first-party purchase data.
- **LiveRamp:** Leading data connectivity platform that ingests SHA-256 hashed customer lists and matches them to digital cookies, device IDs, and social ad platforms (Google, Meta, The Trade Desk).
- **EDH (Enterprise Data Hub):** Staples' core data repository housing master tables for products, customers, and contacts.
- **CAP:** Customer Analytics Platform database within Snowflake hosting transaction views (`PRD_CONTR_DMV`, `PRD_MKTG_BIV`, `PRD_USD_OPV`).
- **BUBU:** "Business & Consumer Unsubscribe" — the centralized privacy suppression list containing customer opt-outs.
- **Pyramid (PYRAMID_PDT_CORE_V):** Product dimension views maintaining canonical relationships between SKUs, unified brands, and unified vendors.
- **Omni (D-R):** Customers who shop across both Digital (`D`) and Retail (`R`) channels.
- **Lapsed Buyer:** A customer who previously demonstrated purchase intent in a category but has not purchased recently.
- **Conquesting:** Marketing strategy targeting customers who buy a product category from competitors while excluding current buyers of your own brand.
