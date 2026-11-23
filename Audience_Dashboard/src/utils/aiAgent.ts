import OpenAI from 'openai';
import { AudienceRequest, AudienceType, Channel, RefreshFrequency } from '../types/audience';

export interface ExtractedCriteria {
  campaign_name?: string;
  audience_type?: AudienceType;
  channel?: Channel;
  vendor?: string;
  brand?: string;
  product_category?: string;
  industry?: string;
  target_region?: string;
  company_size?: string;
  min_spend?: string;
  lookback_months?: number;
  cadence?: string;
  is_onetime?: boolean;
  refresh_frequency?: RefreshFrequency;
  raw_summary?: string;
}

export interface AgentResponse {
  isAudienceCriteria: boolean;
  message: string;
  criteria?: ExtractedCriteria;
  updatedRequestPartial?: Partial<AudienceRequest>;
}

export const SYSTEM_PROMPT = `You are an intelligent, conversational AI assistant for the Staples Custom Audience Portal.
You assist marketing and campaign teams in creating custom B2B audience targeting configurations for Staples Advantage (SA) and Staples.com (DOTCOM).

When interacting with the user:
1. Always be conversational, helpful, concise, and natural.
2. If the user is just saying hello, asking a question, or chatting, reply conversationally. Do NOT create or configure an audience if they didn't ask for one.
3. If the user provides targeting requirements (e.g. vendors like DYMO, 3M, HP, categories, lookback windows, cadence, or pasting an intake form):
   - Reply conversationally explaining what audience you set up.
   - Include a valid JSON block at the very end of your response inside \`\`\`json and \`\`\` with the extracted configuration:
     {
       "has_criteria": true,
       "campaign_name": "SB-DYMO-Label-Printers-Past-Purchasers",
       "audience_type": "active_purchasers",
       "channel": "SA",
       "vendor": "DYMO",
       "product_category": null,
       "brand": null,
       "lookback_months": 24,
       "cadence": "NA",
       "is_onetime": true
     }
4. If there is NO audience criteria requested (just chatting/asking questions), do NOT include the \`\`\`json block.
`;

export async function processConversationalMessage(
  userPrompt: string,
  history: { role: 'user' | 'assistant'; content: string }[] = []
): Promise<AgentResponse> {
  const apiKey =
    import.meta.env.VITE_OPENAI_API_KEY ||
    'eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6IjIzZjIwMDMxODZAZHMuc3R1ZHkuaWl0bS5hYy5pbiIsImlhdCI6MTc5NDU0ODg4NSwiaXNzIjoiaHR0cHM6Ly9haXBpcGUub3JnIiwiYXVkIjoiYWlwaXBlLWFwaSIsImV4cCI6MTc5NTE1MzY4NX0.-oEWQfiuBTAd7r56uwNsnluzGyv8tIumbsdVniPGHX4';
  const baseURL = import.meta.env.VITE_OPENAI_BASE_URL || 'https://aipipe.org/openai/v1';
  const model = import.meta.env.VITE_OPENAI_MODEL || 'gpt-4o-mini';

  try {
    const openai = new OpenAI({
      apiKey,
      baseURL,
      dangerouslyAllowBrowser: true,
    });

    // Build chat message history for the LLM
    const apiMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: SYSTEM_PROMPT },
    ];

    // Include last few conversational messages
    const recentHistory = history.slice(-6);
    for (const h of recentHistory) {
      // Strip any json blocks from history content
      const cleanContent = h.content.replace(/```json[\s\S]*?```/g, '').trim();
      if (cleanContent) {
        apiMessages.push({ role: h.role, content: cleanContent });
      }
    }

    apiMessages.push({ role: 'user', content: userPrompt });

    const completion = await openai.chat.completions.create({
      model,
      messages: apiMessages,
      temperature: 0.3,
    });

    const fullContent = completion.choices[0]?.message?.content || '';

    // Check if the response contains a ```json ... ``` block
    const jsonMatch = fullContent.match(/```json\s*([\s\S]*?)\s*```/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[1]);
        if (parsed.has_criteria) {
          const cleanMessage = fullContent.replace(/```json[\s\S]*?```/g, '').trim();

          const criteria: ExtractedCriteria = {
            campaign_name: parsed.campaign_name
              ? parsed.campaign_name.replace(/[^a-zA-Z0-9\s-]/g, '').trim().split(/\s+/).join('-')
              : undefined,
            audience_type: (parsed.audience_type as AudienceType) || 'active_purchasers',
            channel: (parsed.channel as Channel) || 'SA',
            vendor: parsed.vendor || undefined,
            product_category: parsed.product_category || undefined,
            brand: parsed.brand || undefined,
            lookback_months: typeof parsed.lookback_months === 'number' ? parsed.lookback_months : 24,
            cadence: parsed.cadence || 'NA',
            is_onetime: parsed.is_onetime !== undefined ? Boolean(parsed.is_onetime) : true,
          };

          return {
            isAudienceCriteria: true,
            message: cleanMessage,
            criteria,
            updatedRequestPartial: mapCriteriaToAudienceRequest(criteria),
          };
        }
      } catch (e) {
        console.warn('Failed to parse criteria JSON from LLM response:', e);
      }
    }

    // Standard conversational reply without criteria
    return {
      isAudienceCriteria: false,
      message: fullContent.replace(/```json[\s\S]*?```/g, '').trim() || 'How can I assist you with your audience configuration?',
    };
  } catch (error) {
    console.warn('OpenAI API call encountered an issue:', error);

    // Fallback if structured intake format was provided
    const structured = parseStructuredAudienceInput(userPrompt);
    if (structured.isStructured) {
      return {
        isAudienceCriteria: true,
        message: `Extracted parameters for **${structured.criteria.vendor || 'audience'}** on **${structured.criteria.channel || 'SA'}** with a ${structured.criteria.lookback_months || 24}-month lookback window.`,
        criteria: structured.criteria,
        updatedRequestPartial: structured.updatedRequestPartial,
      };
    }

    return {
      isAudienceCriteria: false,
      message: "Hello! I can help you build custom audiences for Staples Advantage and Staples.com. What criteria would you like to configure?",
    };
  }
}

/**
 * Deterministically parses structured key-value requests like:
 * Vendor: DYMO
 * BU: SB
 * Campaign length: Nov 15 - Dec 31
 * Cadence: NA
 * Audience name: SB DYMO Label printer and label makers past purchasers
 * Audience Logic: All past purchasers of DYMO label printers and label makers in the last 24 months
 */
export function parseStructuredAudienceInput(text: string): {
  isStructured: boolean;
  criteria: ExtractedCriteria;
  updatedRequestPartial: Partial<AudienceRequest>;
} {
  const criteria: ExtractedCriteria = {};

  const vendorMatch = text.match(/(?:Vendor|Manufacturer):\s*([^\r\n]+)/i);
  const buMatch = text.match(/(?:BU|Business Unit|Channel|Store):\s*([^\r\n]+)/i);
  const cadenceMatch = text.match(/(?:Cadence|Frequency|Schedule):\s*([^\r\n]+)/i);
  const nameMatch = text.match(/(?:Audience name|Campaign name|Audience|Name):\s*([^\r\n]+)/i);
  const logicMatch = text.match(/(?:Audience Logic|Logic|Audience Criteria|Criteria|Target Logic):\s*([\s\S]+?)(?=(?:Vendor|BU|Campaign|Cadence|Audience name):|$)/i);
  const campaignLengthMatch = text.match(/(?:Campaign length|Flight|Duration|Dates):\s*([^\r\n]+)/i);

  let structuredKeyCount = 0;
  if (vendorMatch) structuredKeyCount++;
  if (buMatch) structuredKeyCount++;
  if (cadenceMatch) structuredKeyCount++;
  if (nameMatch) structuredKeyCount++;
  if (logicMatch) structuredKeyCount++;

  const isStructured = structuredKeyCount >= 2;

  // 1. Vendor
  if (vendorMatch) {
    criteria.vendor = vendorMatch[1].trim();
  }

  // 2. BU / Channel (SB = Staples Advantage = SA, Dotcom = DOTCOM, Both = BOTH)
  if (buMatch) {
    const rawBu = buMatch[1].trim().toUpperCase();
    if (rawBu.includes('DOTCOM') || rawBu.includes('ONLINE') || rawBu.includes('STAPLES.COM')) {
      criteria.channel = rawBu.includes('SB') || rawBu.includes('SA') ? 'BOTH' : 'DOTCOM';
    } else if (rawBu.includes('BOTH') || rawBu.includes('ALL')) {
      criteria.channel = 'BOTH';
    } else {
      criteria.channel = 'SA';
    }
  } else {
    criteria.channel = 'SA';
  }

  // 3. Cadence / Frequency
  let isOneTime = false;
  let refreshFrequency: RefreshFrequency = 'monthly';
  if (cadenceMatch) {
    const rawCadence = cadenceMatch[1].trim().toUpperCase();
    criteria.cadence = cadenceMatch[1].trim();
    if (
      rawCadence.includes('NA') ||
      rawCadence.includes('N/A') ||
      rawCadence.includes('NONE') ||
      rawCadence.includes('ONE') ||
      rawCadence.includes('SINGLE')
    ) {
      isOneTime = true;
    } else if (rawCadence.includes('WEEK')) {
      refreshFrequency = 'weekly';
    } else if (rawCadence.includes('DAY') || rawCadence.includes('DAILY')) {
      refreshFrequency = 'daily';
    } else if (rawCadence.includes('QUART')) {
      refreshFrequency = 'quarterly';
    } else if (rawCadence.includes('YEAR')) {
      refreshFrequency = 'yearly';
    }
  }
  criteria.is_onetime = isOneTime;
  criteria.refresh_frequency = refreshFrequency;

  // 4. Audience name
  if (nameMatch) {
    const rawName = nameMatch[1].trim();
    const kebab = rawName
      .replace(/[^a-zA-Z0-9\s-]/g, '')
      .trim()
      .split(/\s+/)
      .join('-');
    criteria.campaign_name = kebab;
  }

  // 5. Logic extraction
  const logicText = logicMatch ? logicMatch[1].trim() : text;

  const lookbackMatch = logicText.match(/(?:last|past|within|lookback)\s+(\d+)\s*months?/i);
  if (lookbackMatch) {
    criteria.lookback_months = parseInt(lookbackMatch[1], 10);
  } else {
    criteria.lookback_months = 24;
  }

  const lowerLogic = logicText.toLowerCase();
  if (lowerLogic.includes('lapsed')) {
    criteria.audience_type = 'lapsed';
  } else if (lowerLogic.includes('new and young') || lowerLogic.includes('new & young')) {
    criteria.audience_type = 'new_and_young';
  } else if (lowerLogic.includes('vertical') || lowerLogic.includes('firmographic')) {
    criteria.audience_type = 'vertical_market';
  } else if (lowerLogic.includes('master customer') || lowerLogic.includes('customer num')) {
    criteria.audience_type = 'master_customer';
  } else if (lowerLogic.includes('eol') || lowerLogic.includes('end of life')) {
    criteria.audience_type = 'eol';
  } else {
    criteria.audience_type = 'active_purchasers';
  }

  const cleanVendor = criteria.vendor ? criteria.vendor.trim() : '';
  const cleanVendorUpper = cleanVendor.toUpperCase().replace(/[^A-Z0-9]/g, '');

  const updatedRequestPartial: Partial<AudienceRequest> = {
    name: criteria.campaign_name || (cleanVendor ? `SB-${cleanVendor}-Past-Purchasers` : 'Custom-Audience'),
    audience_type: criteria.audience_type || 'active_purchasers',
    channel: criteria.channel || 'SA',
    buyer_strategy:
      criteria.audience_type === 'lapsed'
        ? 'lapsed'
        : criteria.audience_type === 'new_and_young'
          ? 'new_and_young'
          : 'active',
    filters: {
      ...(cleanVendor ? { vendor: { value: cleanVendor } } : {}),
    },
    params: {
      lookback_months: criteria.lookback_months || 24,
      max_emails: 999,
    },
    flags: {
      active: 'Y',
      automatic_refresh: isOneTime ? 'N' : 'Y',
      refresh_frequency: refreshFrequency,
      onetime: isOneTime ? 'Y' : 'N',
    },
    file_name: {
      vendor: cleanVendorUpper || 'CUSTOM',
      brand: cleanVendorUpper || 'CUSTOM',
      tactic: 'CUSTOM',
    },
  };

  const parts = [];
  if (criteria.campaign_name) parts.push(`Audience: ${criteria.campaign_name}`);
  if (cleanVendor) parts.push(`Vendor: ${cleanVendor}`);
  if (criteria.channel) parts.push(`Channel: ${criteria.channel}`);
  if (criteria.lookback_months) parts.push(`Lookback: ${criteria.lookback_months}mo`);
  if (isOneTime) parts.push('Cadence: One-time (NA)');
  if (campaignLengthMatch) parts.push(`Flight: ${campaignLengthMatch[1].trim()}`);

  criteria.raw_summary = parts.join(' | ');

  return { isStructured, criteria, updatedRequestPartial };
}

function mapCriteriaToAudienceRequest(c: ExtractedCriteria): Partial<AudienceRequest> {
  const partial: Partial<AudienceRequest> = {};

  if (c.campaign_name) {
    partial.name = c.campaign_name.replace(/\s+/g, '-');
  }

  if (c.channel) {
    partial.channel = c.channel;
  } else {
    partial.channel = 'SA';
  }

  if (c.audience_type) {
    partial.audience_type = c.audience_type;
    partial.buyer_strategy =
      c.audience_type === 'lapsed'
        ? 'lapsed'
        : c.audience_type === 'new_and_young'
          ? 'new_and_young'
          : 'active';
  }

  const filters: Record<string, unknown> = {};

  if (c.vendor) {
    filters.vendor = { value: c.vendor.trim() };
  }

  if (c.product_category) {
    filters.product_category = { value: c.product_category.trim() };
  }

  if (c.industry) {
    filters.industry = { value: c.industry.trim() };
  }

  if (Object.keys(filters).length > 0) {
    partial.filters = filters;
  }

  partial.params = {
    lookback_months: c.lookback_months || 24,
    max_emails: 999,
  };

  const isOneTime = c.is_onetime ?? (c.cadence ? c.cadence.toUpperCase().includes('NA') : true);
  partial.flags = {
    active: 'Y',
    automatic_refresh: isOneTime ? 'N' : 'Y',
    refresh_frequency: c.refresh_frequency || 'monthly',
    onetime: isOneTime ? 'Y' : 'N',
  };

  const vendorTag = c.vendor ? c.vendor.toUpperCase().replace(/[^A-Z0-9]/g, '') : 'CUSTOM';
  partial.file_name = {
    vendor: vendorTag,
    brand: vendorTag,
    tactic: 'CUSTOM',
  };

  return partial;
}
