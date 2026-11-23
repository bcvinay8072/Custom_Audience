import { AudienceTemplate } from '../types/audience';

export const AUDIENCE_TEMPLATES: AudienceTemplate[] = [
  {
    id: 'new-young-jansan',
    name: 'New & Young JanSan Shoppers',
    description: 'First-time JanSan and Facility Supplies buyers (SA channel, monthly refresh)',
    audience_type: 'new_and_young',
    data: {
      name: 'New-And-Young-JanSan-Shoppers',
      audience_type: 'new_and_young',
      channel: 'SA',
      filters: {
        product_category: { value: 'JanSan and Facility Supplies' },
      },
      flags: {
        active: 'Y',
        automatic_refresh: 'Y',
        refresh_frequency: 'monthly',
        onetime: 'N',
      },
    },
  },
  {
    id: 'new-young-breakroom',
    name: 'New & Young Breakroom Shoppers',
    description: 'First-time Breakroom buyers (SA channel, monthly refresh)',
    audience_type: 'new_and_young',
    data: {
      name: 'New-And-Young-Breakroom-Shoppers',
      audience_type: 'new_and_young',
      channel: 'SA',
      filters: {
        product_category: { value: 'Breakroom' },
      },
      flags: {
        active: 'Y',
        automatic_refresh: 'Y',
        refresh_frequency: 'monthly',
        onetime: 'N',
      },
    },
  },
  {
    id: 'lapsed-folding-towels',
    name: 'Folding & Hardwound Towels & Wipers',
    description: 'Lapsed buyers of Classes 557, 567, 586 (SA, 3 to 24 month window)',
    audience_type: 'lapsed',
    data: {
      name: 'Folding-Hardwound-Towels-Wipers-Lapsed-Purchasers',
      audience_type: 'lapsed',
      channel: 'SA',
      lapsed_window: {
        inner_months: 3,
        outer_months: 24,
      },
      filters: {
        class: {
          type: 'num',
          values: ['557', '567', '586'],
        },
      },
      flags: {
        active: 'Y',
        automatic_refresh: 'N',
        refresh_frequency: 'monthly',
        onetime: 'Y',
      },
    },
  },
  {
    id: 'lapsed-facial-tissue',
    name: 'Facial Tissue Lapsed Purchasers',
    description: 'Purchased Class 516 within 24 months, no purchase within last 3 months',
    audience_type: 'lapsed',
    data: {
      name: 'Facial-Tissue-Lapsed-Purchasers',
      audience_type: 'lapsed',
      channel: 'SA',
      lapsed_window: {
        inner_months: 3,
        outer_months: 24,
      },
      filters: {
        class: { type: 'num', value: '516' },
      },
      flags: {
        active: 'Y',
        automatic_refresh: 'N',
        refresh_frequency: 'monthly',
        onetime: 'Y',
      },
    },
  },
  {
    id: 'lapsed-food-breakroom',
    name: 'Food & Breakroom Lapsed Purchasers',
    description: 'Dept 50 purchasers in 24 months, no purchase in 3 months',
    audience_type: 'lapsed',
    data: {
      name: 'Food-Breakroom-Lapsed-Purchasers',
      audience_type: 'lapsed',
      channel: 'SA',
      lapsed_window: {
        inner_months: 3,
        outer_months: 24,
      },
      filters: {
        dept_id: { value: '50' },
      },
      flags: {
        active: 'Y',
        automatic_refresh: 'N',
        refresh_frequency: 'monthly',
        onetime: 'Y',
      },
    },
  },
  {
    id: 'vertical-pg-lodging',
    name: 'P&G Warewash — Lodging & Restaurants',
    description: 'Consumer vertical, Lodging & Restaurants with P&G purchase requirement',
    audience_type: 'vertical_market',
    data: {
      name: 'Consumer-Lodging-Restaurants-Accounts',
      audience_type: 'vertical_market',
      channel: 'SA',
      filters: {
        industry: { value: 'CONSUMER' },
        vertical_market: { value: 'LODGING AND RESTAURANTS' },
        vendor: { value: 'PROCTER & GAMBLE DISTRIBUTING LLC' },
      },
      params: {
        max_emails: 999,
        lookback_months: 24,
      },
      flags: {
        active: 'Y',
        automatic_refresh: 'Y',
        refresh_frequency: 'monthly',
        onetime: 'N',
      },
      file_name: {
        vendor: 'P&G',
        brand: 'LODGINGRESTAURANTS',
        tactic: 'CUSTOM',
      },
    },
  },
  {
    id: 'vertical-facilities-dm',
    name: 'Facilities Decision Makers',
    description: 'Multi-vertical targeting with title matching (Facility Managers, Operations Directors)',
    audience_type: 'vertical_market',
    data: {
      name: 'Facilities-Decision-Makers',
      audience_type: 'vertical_market',
      channel: 'SA',
      filters: {
        vertical_market: {
          values: [
            'PHYSICIANS OFFICES, MENTAL AND SOCIAL HEALTH SERVICES',
            'HOSPITALS',
            'MANUFACTURING',
            'LODGING AND RESTAURANTS',
            'RETAIL TRADE',
          ],
        },
        decision_maker: 'Y',
        decision_maker_titles: {
          values: [
            'FACILITY MANAGER',
            'FACILITIES MANAGER',
            'DIRECTOR OF FACILITIES',
            'MAINTENANCE MANAGER',
            'OPERATIONS DIRECTOR',
          ],
        },
      },
      flags: {
        active: 'Y',
        automatic_refresh: 'Y',
        refresh_frequency: 'monthly',
        onetime: 'N',
      },
      file_name: {
        vendor: 'ALL_VENDORS',
        brand: 'FACILITIESDM',
        tactic: 'CUSTOM',
      },
    },
  },
  {
    id: 'active-kcp-nonbuyer',
    name: 'KCP Non-Buyers (Conquest)',
    description: 'Dept 51 purchasers who have NOT bought Kimberly Clark Professional in 24mo',
    audience_type: 'active_purchasers',
    data: {
      name: 'KCP-Non-Buyers',
      audience_type: 'active_purchasers',
      channel: 'BOTH',
      params: {
        lookback_months: 24,
      },
      filters: {
        dept_id: { value: '51' },
        vendor_exclude: { value: 'KIMBERLY CLARK PROFESSIONAL' },
      },
      flags: {
        active: 'Y',
        automatic_refresh: 'Y',
        refresh_frequency: 'monthly',
        onetime: 'N',
      },
      file_name: {
        vendor: 'KCP',
        brand: 'RESTROOM',
        tactic: 'NONBUYER',
      },
    },
  },
  {
    id: 'pg-warewash-laundry-service',
    name: 'P&G Warewash / Laundry Service Accounts',
    description: 'Master customer list from pg_warewash_laundry_service.txt with 999 email cap',
    audience_type: 'master_customer',
    data: {
      name: 'PG-Warewash-Laundry-Service',
      audience_type: 'master_customer',
      channel: 'SA',
      filters: {
        master_customer_num: {
          file: 'pg_warewash_laundry_service.txt',
        },
      },
      params: {
        max_emails: 999,
      },
      flags: {
        active: 'Y',
        automatic_refresh: 'N',
        refresh_frequency: 'monthly',
        onetime: 'Y',
      },
      file_name: {
        vendor: 'P&G',
        brand: 'WAREWASHDISH',
        tactic: 'CUSTOM',
      },
    },
  },
  {
    id: 'master-customer-sample',
    name: 'Healthcare Customers 3M Sampling',
    description: 'Explicit list of Master Customer account IDs for 3M Healthcare initiative',
    audience_type: 'master_customer',
    data: {
      name: 'Healthcare-Customers-Sampling-Program-Recipients-3M',
      audience_type: 'master_customer',
      channel: 'SA',
      filters: {
        master_customer_num: '1621279,70104006,1058247,1836183,10213314,27386995,845300',
      },
      params: {
        max_emails: 999,
      },
      flags: {
        active: 'Y',
        automatic_refresh: 'N',
        refresh_frequency: 'monthly',
        onetime: 'Y',
      },
      file_name: {
        vendor: '3M',
        brand: 'HEALTHCARE',
        tactic: 'CUSTOM',
      },
    },
  },
];

