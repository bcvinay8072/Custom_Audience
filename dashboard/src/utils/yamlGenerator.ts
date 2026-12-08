import { dump } from 'js-yaml';
import { AudienceRequest } from '../types/audience';

export function generateYamlConfig(request: AudienceRequest): string {
  const cleanFilters: Record<string, unknown> = {};

  Object.entries(request.filters).forEach(([key, val]) => {
    if (val === undefined || val === null || val === '') return;

    // 1. Class filter: { type: num, value: "516" } or { type: num, values: ["557", "567"] }
    if (key === 'class') {
      const rawVal =
        typeof val === 'object' && val !== null
          ? (val as Record<string, unknown>).value || (val as Record<string, unknown>).values
          : val;

      if (Array.isArray(rawVal)) {
        cleanFilters['class'] = {
          type: 'num',
          values: rawVal.map((v) => String(v).trim()),
        };
      } else if (typeof rawVal === 'string' && rawVal.includes(',')) {
        cleanFilters['class'] = {
          type: 'num',
          values: rawVal.split(',').map((v) => v.trim()).filter(Boolean),
        };
      } else if (rawVal) {
        cleanFilters['class'] = {
          type: 'num',
          value: String(rawVal).trim(),
        };
      }
      return;
    }

    // 2. Brand exclude: { values: [Sharpie, Expo, Papermate] }
    if (key === 'brand_exclude') {
      const rawValues =
        typeof val === 'object' && val !== null && (val as Record<string, unknown>).values
          ? (val as Record<string, unknown>).values
          : typeof val === 'string'
          ? val.split(',').map((v) => v.trim()).filter(Boolean)
          : Array.isArray(val)
          ? val
          : [];

      if (Array.isArray(rawValues) && rawValues.length > 0) {
        cleanFilters['brand_exclude'] = { values: rawValues };
      }
      return;
    }

    // 3. Vendor exclude: { value: "KIMBERLY CLARK PROFESSIONAL" }
    if (key === 'vendor_exclude') {
      const v = typeof val === 'object' && val !== null ? (val as Record<string, unknown>).value : val;
      if (v) cleanFilters['vendor_exclude'] = { value: String(v).trim() };
      return;
    }

    // 4. Decision Maker titles: { values: [...] }
    if (key === 'decision_maker_titles') {
      const rawTitles =
        typeof val === 'object' && val !== null && (val as Record<string, unknown>).values
          ? (val as Record<string, unknown>).values
          : typeof val === 'string'
          ? val
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean)
          : Array.isArray(val)
          ? val
          : [];

      if (Array.isArray(rawTitles) && rawTitles.length > 0) {
        cleanFilters['decision_maker_titles'] = { values: rawTitles };
      }
      return;
    }

    // 5. Decision Maker areas: bare array e.g. [Facilities, Safety]
    if (key === 'decision_maker_areas') {
      const rawAreas = Array.isArray(val)
        ? val
        : typeof val === 'string'
        ? val.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      if (rawAreas.length > 0) {
        cleanFilters['decision_maker_areas'] = rawAreas;
      }
      return;
    }

    // 6. Decision Maker toggle: Y
    if (key === 'decision_maker') {
      const isY = val === 'Y' || (typeof val === 'object' && (val as Record<string, unknown>).value === 'Y');
      if (isY) cleanFilters['decision_maker'] = 'Y';
      return;
    }

    // 7. Eco ID: { value: Y }
    if (key === 'eco_id') {
      cleanFilters['eco_id'] = { value: 'Y' };
      return;
    }

    // 8. Dept ID: { value: "50" }
    if (key === 'dept_id') {
      const v = typeof val === 'object' && val !== null ? (val as Record<string, unknown>).value : val;
      if (v) cleanFilters['dept_id'] = { value: String(v).trim() };
      return;
    }

    // 9. Product Category: { value: "Breakroom" }
    if (key === 'product_category') {
      const v = typeof val === 'object' && val !== null ? (val as Record<string, unknown>).value : val;
      if (v) cleanFilters['product_category'] = { value: String(v).trim() };
      return;
    }

    // 10. Industry: { value: "CONSUMER" }
    if (key === 'industry') {
      const v = typeof val === 'object' && val !== null ? (val as Record<string, unknown>).value : val;
      if (v) cleanFilters['industry'] = { value: String(v).trim() };
      return;
    }

    // 11. Vendor: { value: "PROCTER & GAMBLE..." }
    if (key === 'vendor') {
      const v = typeof val === 'object' && val !== null ? (val as Record<string, unknown>).value : val;
      if (v) cleanFilters['vendor'] = { value: String(v).trim() };
      return;
    }

    // 12. Brand: { value: "Kleenex" } or { values: [...] }
    if (key === 'brand') {
      if (typeof val === 'object' && val !== null && Array.isArray((val as Record<string, unknown>).values)) {
        const vals = ((val as Record<string, unknown>).values as unknown[])
          .map((v) => String(v).trim())
          .filter(Boolean);
        if (vals.length === 1) {
          cleanFilters['brand'] = { value: vals[0] };
        } else if (vals.length > 1) {
          cleanFilters['brand'] = { values: vals };
        }
      } else {
        const v = typeof val === 'object' && val !== null ? (val as Record<string, unknown>).value : val;
        if (v) cleanFilters['brand'] = { value: String(v).trim() };
      }
      return;
    }

    // 13. Vertical Market: { value: "..." } or { values: [...] }
    if (key === 'vertical_market') {
      if (typeof val === 'object' && val !== null && Array.isArray((val as Record<string, unknown>).values)) {
        cleanFilters['vertical_market'] = { values: (val as Record<string, unknown>).values };
      } else if (typeof val === 'object' && val !== null && (val as Record<string, unknown>).value) {
        cleanFilters['vertical_market'] = { value: (val as Record<string, unknown>).value };
      } else if (typeof val === 'string') {
        if (val.includes('\n') || val.includes(',')) {
          cleanFilters['vertical_market'] = {
            values: val.split(/[,\n]/).map((s) => s.trim()).filter(Boolean),
          };
        } else {
          cleanFilters['vertical_market'] = { value: val.trim() };
        }
      }
      return;
    }

    // 14. Master Customer Num & SKU: string or { file: "..." }
    if (key === 'master_customer_num' || key === 'sku') {
      if (typeof val === 'object' && val !== null && (val as Record<string, unknown>).file) {
        cleanFilters[key] = { file: (val as Record<string, unknown>).file };
      } else if (typeof val === 'string') {
        const strVal = val.trim();
        if (strVal.endsWith('.txt') || strVal.startsWith('file:') || strVal.endsWith('.csv')) {
          cleanFilters[key] = { file: strVal.replace(/^file:\s*/i, '').trim() };
        } else {
          cleanFilters[key] = strVal;
        }
      }
      return;
    }

    // 15. Pipe separated union fields
    if (key === 'class_nums_pipe' || key === 'dept_ids_pipe') {
      cleanFilters[key] = String(val).trim();
      return;
    }

    // Default string or object fallback
    if (typeof val === 'string') {
      cleanFilters[key] = val;
    } else if (Array.isArray(val)) {
      if (val.length > 0) cleanFilters[key] = val;
    } else if (typeof val === 'object') {
      cleanFilters[key] = val;
    }
  });

  const requestRow: Record<string, unknown> = {
    name: request.name || 'Untitled-Audience',
  };

  // Section defaults for channels:
  // new_and_young: SA, lapsed: SA, master_customer: SA, vertical_market: SA, eol: DOTCOM, active_purchasers: BOTH
  const defaultChannelForType: Record<string, string> = {
    new_and_young: 'SA',
    lapsed: 'SA',
    master_customer: 'SA',
    vertical_market: 'SA',
    eol: 'DOTCOM',
    active_purchasers: 'BOTH',
  };

  if (request.channel && request.channel !== defaultChannelForType[request.audience_type]) {
    requestRow.channel = request.channel;
  }

  // Buyer strategy: omit if standard default for audience type
  const defaultStrategyForType: Record<string, string> = {
    new_and_young: 'new_and_young',
    lapsed: 'lapsed',
    master_customer: 'master_customer_list',
    vertical_market: 'vertical_market',
    active_purchasers: 'active',
    eol: 'active',
  };

  if (
    request.buyer_strategy &&
    request.buyer_strategy !== defaultStrategyForType[request.audience_type]
  ) {
    requestRow.buyer_strategy = request.buyer_strategy;
  }

  // Lapsed window
  if (request.lapsed_window && (request.audience_type === 'lapsed' || request.buyer_strategy === 'lapsed_class_or_dept')) {
    requestRow.lapsed_window = {
      inner_months: Number(request.lapsed_window.inner_months),
      outer_months: Number(request.lapsed_window.outer_months),
    };
  }

  if (Object.keys(cleanFilters).length > 0) {
    requestRow.filters = cleanFilters;
  }

  // Params: check if they match section defaults
  if (request.params) {
    const isVerticalMarketDefault =
      request.audience_type === 'vertical_market' &&
      Number(request.params.max_emails) === 999 &&
      Number(request.params.lookback_months) === 24;

    const isActivePurchasersDefault =
      request.audience_type === 'active_purchasers' &&
      Number(request.params.lookback_months) === 24;

    if (!isVerticalMarketDefault && !isActivePurchasersDefault) {
      const cleanParams: Record<string, unknown> = {};
      Object.entries(request.params).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') {
          cleanParams[k] = Number(v);
        }
      });
      if (Object.keys(cleanParams).length > 0) {
        requestRow.params = cleanParams;
      }
    }
  }

  // Flags: check if they match section defaults in custom_audience_request.yml
  if (request.flags) {
    // Defaults for master_customer and eol: active: Y, automatic_refresh: N, onetime: Y
    const isOneTimeDefault =
      (request.audience_type === 'master_customer' || request.audience_type === 'eol') &&
      request.flags.active === 'Y' &&
      request.flags.automatic_refresh === 'N' &&
      request.flags.onetime === 'Y';

    // Defaults for new_and_young, lapsed, vertical_market, active_purchasers: active: Y, automatic_refresh: Y, refresh_frequency: monthly, onetime: N
    const isMonthlyDefault =
      (request.audience_type === 'new_and_young' ||
        request.audience_type === 'lapsed' ||
        request.audience_type === 'vertical_market' ||
        request.audience_type === 'active_purchasers') &&
      request.flags.active === 'Y' &&
      request.flags.automatic_refresh === 'Y' &&
      request.flags.refresh_frequency === 'monthly' &&
      request.flags.onetime === 'N';

    if (!isOneTimeDefault && !isMonthlyDefault) {
      const flagsObj: Record<string, string> = {
        active: request.flags.active,
        automatic_refresh: request.flags.automatic_refresh,
      };
      if (request.flags.automatic_refresh === 'Y') {
        flagsObj.refresh_frequency = request.flags.refresh_frequency;
      }
      flagsObj.onetime = request.flags.onetime;
      requestRow.flags = flagsObj;
    }
  }

  // File Name: vendor/brand/tactic OR exact
  if (request.file_name) {
    const cleanFn: Record<string, string> = {};
    if (request.file_name.exact && request.file_name.exact.trim()) {
      cleanFn.exact = request.file_name.exact.trim();
    } else {
      if (request.file_name.vendor && request.file_name.vendor.trim()) cleanFn.vendor = request.file_name.vendor.trim();
      if (request.file_name.brand && request.file_name.brand.trim()) cleanFn.brand = request.file_name.brand.trim();
      if (request.file_name.tactic && request.file_name.tactic.trim()) cleanFn.tactic = request.file_name.tactic.trim();
    }
    if (Object.keys(cleanFn).length > 0) {
      requestRow.file_name = cleanFn;
    }
  }

  const outputObject = {
    custom_audience: {
      HANDLER: 'snowflake',
      OUTPUT_PATH: '/mnt/staplesmedia/snowflake/output/Custom_Audience_Automation',
      audience_requests: {
        [request.audience_type]: {
          requests: [requestRow],
        },
      },
    },
  };

  try {
    return dump(outputObject, {
      indent: 2,
      lineWidth: -1,
      noRefs: true,
    });
  } catch (err) {
    return `# Error generating YAML: ${String(err)}`;
  }
}
