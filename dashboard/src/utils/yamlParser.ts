import { load } from 'js-yaml';
import { AudienceRequest, AudienceType, Channel, RefreshFrequency } from '../types/audience';

export function parseYamlToAudienceRequest(yamlString: string): AudienceRequest {
  const parsed = load(yamlString) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid YAML format');
  }

  // Check if it's a full custom_audience document
  let targetRow: Record<string, unknown> = {};
  let detectedType: AudienceType = 'active_purchasers';

  const customAudience = (parsed.custom_audience || parsed) as Record<string, unknown>;
  const audienceRequests = (customAudience.audience_requests || customAudience) as Record<string, unknown>;

  const knownTypes: AudienceType[] = [
    'new_and_young',
    'lapsed',
    'active_purchasers',
    'master_customer',
    'vertical_market',
    'eol',
  ];

  for (const type of knownTypes) {
    if (audienceRequests[type] && typeof audienceRequests[type] === 'object') {
      const typeBlock = audienceRequests[type] as Record<string, unknown>;
      if (Array.isArray(typeBlock.requests) && typeBlock.requests.length > 0) {
        targetRow = typeBlock.requests[0] as Record<string, unknown>;
        detectedType = type;
        break;
      }
    }
  }

  // If not found in nested structure, check if the parsed object itself is a single request row
  if (!targetRow.name && parsed.name) {
    targetRow = parsed;
    // Guess type from fields
    if (targetRow.lapsed_window || String(targetRow.name).toLowerCase().includes('lapsed')) {
      detectedType = 'lapsed';
    } else if (
      targetRow.filters &&
      (targetRow.filters as Record<string, unknown>).master_customer_num
    ) {
      detectedType = 'master_customer';
    } else if (
      targetRow.filters &&
      ((targetRow.filters as Record<string, unknown>).vertical_market ||
        (targetRow.filters as Record<string, unknown>).decision_maker_titles)
    ) {
      detectedType = 'vertical_market';
    } else if (String(targetRow.name).toLowerCase().includes('eol')) {
      detectedType = 'eol';
    } else if (String(targetRow.name).toLowerCase().includes('young')) {
      detectedType = 'new_and_young';
    } else {
      detectedType = 'active_purchasers';
    }
  }

  // Extract fields
  const name = String(targetRow.name || 'Imported-Audience');
  const channel = (targetRow.channel as Channel) || (detectedType === 'active_purchasers' ? 'BOTH' : 'SA');
  const buyer_strategy = targetRow.buyer_strategy as any;

  // Lapsed window
  let lapsed_window = undefined;
  if (targetRow.lapsed_window && typeof targetRow.lapsed_window === 'object') {
    const lw = targetRow.lapsed_window as Record<string, unknown>;
    lapsed_window = {
      inner_months: Number(lw.inner_months) || 3,
      outer_months: Number(lw.outer_months) || 24,
    };
  }

  // Filters
  const filters: Record<string, unknown> = {};
  if (targetRow.filters && typeof targetRow.filters === 'object') {
    Object.entries(targetRow.filters as Record<string, unknown>).forEach(([k, v]) => {
      filters[k] = v;
    });
  }

  // Params
  const params: Record<string, unknown> = {};
  if (targetRow.params && typeof targetRow.params === 'object') {
    Object.entries(targetRow.params as Record<string, unknown>).forEach(([k, v]) => {
      params[k] = Number(v);
    });
  }

  // Flags with intelligent defaults based on audience type
  const isOneTimeType = detectedType === 'master_customer' || detectedType === 'eol';
  const flagsRow = (targetRow.flags || {}) as Record<string, unknown>;
  const flags = {
    active: (flagsRow.active as 'Y' | 'N') || 'Y',
    automatic_refresh: (flagsRow.automatic_refresh as 'Y' | 'N') || (isOneTimeType ? 'N' : 'Y'),
    refresh_frequency: (flagsRow.refresh_frequency as RefreshFrequency) || 'monthly',
    onetime: (flagsRow.onetime as 'Y' | 'N') || (isOneTimeType ? 'Y' : 'N'),
  };

  // File name
  let file_name = undefined;
  if (targetRow.file_name && typeof targetRow.file_name === 'object') {
    const fn = targetRow.file_name as Record<string, unknown>;
    file_name = {
      vendor: fn.vendor ? String(fn.vendor) : undefined,
      brand: fn.brand ? String(fn.brand) : undefined,
      tactic: fn.tactic ? String(fn.tactic) : undefined,
      exact: fn.exact ? String(fn.exact) : undefined,
    };
  }

  return {
    name,
    audience_type: detectedType,
    channel,
    buyer_strategy,
    lapsed_window,
    filters,
    params: Object.keys(params).length > 0 ? params : undefined,
    flags,
    file_name,
  };
}

