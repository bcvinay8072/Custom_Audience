import { FilterOption, AudienceType, Channel, RefreshFrequency } from '../types/audience';

export const FILTER_OPTIONS: FilterOption[] = [
  // Product filters
  { 
    key: 'product_category', 
    label: 'Product Category', 
    category: 'Product', 
    inputType: 'text', 
    placeholder: 'e.g. JanSan and Facility Supplies, Breakroom',
    helperText: 'Primary product category taxonomy'
  },
  { 
    key: 'dept_id', 
    label: 'Department ID', 
    category: 'Product', 
    inputType: 'text', 
    placeholder: 'e.g. 50, 51, 52, 70, 72',
    helperText: 'Staples internal department ID'
  },
  { 
    key: 'class', 
    label: 'Class (Numeric)', 
    category: 'Product', 
    inputType: 'text', 
    placeholder: 'e.g. 516 or 557, 567, 586',
    helperText: 'Product classification codes'
  },
  { 
    key: 'sku', 
    label: 'SKU List', 
    category: 'Product', 
    inputType: 'textarea', 
    placeholder: 'Comma-separated SKUs (e.g. 24503592, 24505740) or upload file',
    helperText: 'Specific qualifying product SKUs'
  },
  { 
    key: 'brand', 
    label: 'Brand', 
    category: 'Product', 
    inputType: 'text', 
    placeholder: 'e.g. Kleenex, Lysol, Canon, HP',
    helperText: 'Brand name'
  },
  { 
    key: 'eco_id', 
    label: 'Eco ID Certified', 
    category: 'Product', 
    inputType: 'toggle',
    helperText: 'Filter for Eco ID indicator (ECO_ID_IND = Y)'
  },

  // Customer filters
  { 
    key: 'master_customer_num', 
    label: 'Master Customer Numbers', 
    category: 'Customer', 
    inputType: 'textarea', 
    placeholder: 'Enter comma-separated IDs (e.g. 1621279, 70104006)',
    helperText: 'Direct master customer account numbers'
  },
  { 
    key: 'vertical_market', 
    label: 'Vertical Market', 
    category: 'Customer', 
    inputType: 'multi-select', 
    placeholder: 'Select one or more vertical markets',
    helperText: 'ULTMT_CMPY_VERTICAL_MKT_DSCR from firmographics'
  },
  { 
    key: 'industry', 
    label: 'Industry Classification', 
    category: 'Customer', 
    inputType: 'text', 
    placeholder: 'e.g. FINANCIAL NON BANKING, CONSUMER',
    helperText: 'SPLS_INDUS_NM classification'
  },

  // Exclusions
  { 
    key: 'brand_exclude', 
    label: 'Exclude Brands', 
    category: 'Exclusions', 
    inputType: 'text', 
    placeholder: 'e.g. Sharpie, Expo, Papermate',
    helperText: 'Drop specific brand transactions'
  },
  { 
    key: 'vendor', 
    label: 'Vendor (Unified)', 
    category: 'Product', 
    inputType: 'text', 
    placeholder: 'e.g. PROCTER & GAMBLE DISTRIBUTING LLC',
    helperText: 'Unified vendor entity name'
  },
  { 
    key: 'vendor_exclude', 
    label: 'Vendor Exclusion (Conquest)', 
    category: 'Exclusions', 
    inputType: 'text', 
    placeholder: 'e.g. KIMBERLY CLARK PROFESSIONAL, RECKITT BENCKISER, LLC',
    helperText: 'Exclude customers who purchased this vendor within window'
  },

  // Decision Authority
  { 
    key: 'decision_maker', 
    label: 'Require Decision Maker Contact', 
    category: 'Decision Authority', 
    inputType: 'toggle',
    helperText: 'Requires an identified purchasing decision maker'
  },
  { 
    key: 'decision_maker_titles', 
    label: 'Decision Maker Titles', 
    category: 'Decision Authority', 
    inputType: 'textarea', 
    placeholder: 'e.g. FACILITY MANAGER, DIRECTOR OF OPERATIONS, PURCHASING',
    helperText: 'Title pattern match (one per line or comma-separated)'
  },
  { 
    key: 'decision_maker_areas', 
    label: 'Decision Maker Areas of Influence', 
    category: 'Decision Authority', 
    inputType: 'multi-select', 
    options: ['Facilities', 'Safety', 'OP', 'Furniture', 'Breakroom', 'Technology'],
    helperText: 'Purchasing responsibility domain'
  },

  // Pipe separated special fields
  {
    key: 'class_nums_pipe',
    label: 'Class Numbers (Union)',
    category: 'Product',
    inputType: 'text',
    placeholder: 'e.g. 759 or 993|210|370',
    helperText: 'Pipe-separated classes for lapsed union strategy'
  },
  {
    key: 'dept_ids_pipe',
    label: 'Department IDs (Union)',
    category: 'Product',
    inputType: 'text',
    placeholder: 'e.g. 90|97|99',
    helperText: 'Pipe-separated departments for lapsed union strategy'
  }
];

export const AUDIENCE_TYPE_INFO: { type: AudienceType; label: string; description: string; defaultChannel: Channel }[] = [
  { 
    type: 'new_and_young', 
    label: 'New & Young Buyers', 
    description: 'First-time buyers of a product category within a rolling lookback window',
    defaultChannel: 'SA'
  },
  { 
    type: 'lapsed', 
    label: 'Lapsed Purchasers', 
    description: 'Customers with historical purchases in an outer window but no recent purchase in an inner window',
    defaultChannel: 'SA'
  },
  { 
    type: 'active_purchasers', 
    label: 'Active Purchasers', 
    description: 'Customers who bought qualifying products within the lookback window',
    defaultChannel: 'BOTH'
  },
  { 
    type: 'master_customer', 
    label: 'Master Customer List', 
    description: 'Explicit list of master customer account numbers resolved to hashed emails',
    defaultChannel: 'SA'
  },
  { 
    type: 'vertical_market', 
    label: 'Vertical Market Firmographics', 
    description: 'Target accounts by industry vertical with optional vendor purchase or decision maker filters',
    defaultChannel: 'SA'
  },
  { 
    type: 'eol', 
    label: 'End of Life (EOL)', 
    description: 'Staples.com buyers of discontinued or end-of-life SKUs',
    defaultChannel: 'DOTCOM'
  },
];

export const CHANNEL_OPTIONS: { value: Channel; label: string; desc: string }[] = [
  { value: 'SA', label: 'Staples Advantage (SA)', desc: 'B2B Contract Division' },
  { value: 'DOTCOM', label: 'Staples.com (DOTCOM)', desc: 'Direct Retail / E-commerce' },
  { value: 'BOTH', label: 'Both Channels', desc: 'Generates separate SA and DOTCOM exports' },
];

export const VERTICAL_MARKET_OPTIONS = [
  'PHYSICIANS OFFICES, MENTAL AND SOCIAL HEALTH SERVICES',
  'NURSING AND RESIDENTIAL CARE FACILITIES',
  'HOSPITALS',
  'ELEMENTARY AND SECONDARY SCHOOLS',
  'EDUCATION HIGHER ED',
  'JUNIOR COLLEGES & UNIVERSITIES',
  'EARLY EDUCATION',
  'MANUFACTURING',
  'CONSTRUCTION, AGRICULTURE, FORESTRY, FISHING AND HUNTING',
  'MINING AND UTILITIES',
  'LODGING AND RESTAURANTS',
  'RETAIL TRADE',
  'SUPERMARKETS, DRUG STORES, GAS STATIONS',
  'MOTOR VEHICLE DEALERS AND VEHICLE PARTS DEALERS',
  'RETAILERS OTHER THAN VEHICLE AND SUPERMARKETS',
  'TRANSPORTATION AND WAREHOUSING',
  'WHOLESALERS',
  'CITY GOV - EXECUTIVE OFFICES',
  'PUBLIC ADMINISTRATION',
  'COUNTY GOV - PUBLIC FINANCE ACTIVITIES',
  'STATE GOV - LEGISLATIVE BODIES',
  'CITY - POLICE/FIRE/COURTS',
  'COUNTY - POLICE/FIRE/COURTS',
  'STATE - POLICE/FIRE/COURTS',
  'AMERICAN INDIAN AND ALASKA NATIVE TRIBAL GOVERNMENTS',
  'ARTS, ENTERTAINMENT AND RECREATION',
  'REAL ESTATE, RENTAL AND LEASING',
  'FINANCIAL NON BANKING',
];

export const REFRESH_FREQUENCY_OPTIONS: { value: RefreshFrequency; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Bi-weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
];

