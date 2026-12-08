export type AudienceType = 
  | 'new_and_young' 
  | 'lapsed' 
  | 'active_purchasers' 
  | 'master_customer' 
  | 'vertical_market' 
  | 'eol';

export type Channel = 'SA' | 'DOTCOM' | 'BOTH';

export type BuyerStrategy = 
  | 'active' 
  | 'lapsed' 
  | 'new' 
  | 'new_and_young' 
  | 'master_customer_list'
  | 'vertical_market' 
  | 'lapsed_class_or_dept';

export type RefreshFrequency = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';

export interface LapsedWindow {
  inner_months: number;
  outer_months: number;
}

export interface AudienceFlags {
  active: 'Y' | 'N';
  automatic_refresh: 'Y' | 'N';
  refresh_frequency: RefreshFrequency;
  onetime: 'Y' | 'N';
}

export interface FilterValue {
  value?: string;
  values?: string[];
  file?: string;
  type?: string;
  exclude?: string[];
}

export interface AudienceFilters {
  product_category?: FilterValue;
  sku?: string | FilterValue;
  class?: FilterValue;
  dept_id?: FilterValue;
  brand?: FilterValue;
  brand_exclude?: FilterValue;
  vendor?: FilterValue;
  vendor_exclude?: FilterValue;
  eco_id?: FilterValue;
  master_customer_num?: string | FilterValue;
  vertical_market?: FilterValue;
  industry?: FilterValue;
  decision_maker?: 'Y' | 'N';
  decision_maker_titles?: FilterValue;
  decision_maker_areas?: string[];
  class_nums_pipe?: string;
  dept_ids_pipe?: string;
}

export interface AudienceParams {
  lookback_months?: number;
  max_emails?: number;
  vendor_exclude_lookback_months?: number;
  new_young_lookback_months?: number;
  new_customer_months?: number;
}

export interface FileNameOverride {
  vendor?: string;
  brand?: string;
  tactic?: string;
  exact?: string;
}

export interface AudienceRequest {
  name: string;
  audience_type: AudienceType;
  channel?: Channel;
  buyer_strategy?: BuyerStrategy;
  filters: AudienceFilters;
  params?: AudienceParams;
  flags: AudienceFlags;
  lapsed_window?: LapsedWindow;
  file_name?: FileNameOverride;
}

export type ThemeMode = 'system' | 'light' | 'dark';

export interface FilterOption {
  id: string;
  key: keyof AudienceFilters;
  label: string;
  category: 'Filters' | 'Business Profile' | 'Exclusions' | 'Decision Makers';
  inputType: 'text' | 'select' | 'multi-select' | 'textarea' | 'file' | 'toggle' | 'number';
  mode?: 'inline' | 'file';
  placeholder?: string;
  options?: string[];
  required?: boolean;
  helperText?: string;
  description?: string;
  example?: string;
}

export interface AudienceTemplate {
  id: string;
  name: string;
  description: string;
  audience_type: AudienceType;
  data: Partial<AudienceRequest>;
}

