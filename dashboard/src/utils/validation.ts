import { AudienceRequest } from '../types/audience';

export interface ValidationIssue {
  field: string;
  message: string;
  type: 'error' | 'warning';
}

function hasNonEmptyFilterValue(val: unknown): boolean {
  if (!val) return false;
  if (typeof val === 'string') return val.trim().length > 0;
  if (typeof val === 'object') {
    const fv = val as Record<string, unknown>;
    if ('file' in fv) return typeof fv.file === 'string' && fv.file.trim().length > 0;
    if (Array.isArray(fv.values)) return fv.values.length > 0;
    if (typeof fv.value === 'string') return fv.value.trim().length > 0;
  }
  return false;
}

export function validateAudienceRequest(req: AudienceRequest): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  // Name check
  if (!req.name || !req.name.trim()) {
    issues.push({
      field: 'name',
      message: 'Audience name is required.',
      type: 'error',
    });
  } else if (!/^[A-Za-z0-9_-]+$/.test(req.name.trim())) {
    issues.push({
      field: 'name',
      message: 'Name should contain only alphanumeric characters, dashes, or underscores.',
      type: 'warning',
    });
  }

  // Audience type specific checks
  if (req.audience_type === 'lapsed') {
    if (!req.lapsed_window) {
      issues.push({
        field: 'lapsed_window',
        message: 'Lapsed window parameters (inner & outer months) are required.',
        type: 'error',
      });
    } else {
      if (Number(req.lapsed_window.inner_months) >= Number(req.lapsed_window.outer_months)) {
        issues.push({
          field: 'lapsed_window',
          message: 'Inner months (exclusion window) must be strictly less than outer months (inclusion window).',
          type: 'error',
        });
      }
      if (Number(req.lapsed_window.inner_months) <= 0) {
        issues.push({
          field: 'lapsed_window',
          message: 'Inner window months must be greater than 0.',
          type: 'warning',
        });
      }
    }
  }

  // Product filter requirement
  const hasProductFilter = Boolean(
    hasNonEmptyFilterValue(req.filters.product_category) ||
    hasNonEmptyFilterValue(req.filters.sku) ||
    hasNonEmptyFilterValue(req.filters.class) ||
    hasNonEmptyFilterValue(req.filters.dept_id) ||
    hasNonEmptyFilterValue(req.filters.brand) ||
    hasNonEmptyFilterValue(req.filters.eco_id) ||
    hasNonEmptyFilterValue(req.filters.vendor) ||
    hasNonEmptyFilterValue(req.filters.class_nums_pipe) ||
    hasNonEmptyFilterValue(req.filters.dept_ids_pipe)
  );

  if (['new_and_young', 'lapsed', 'active_purchasers', 'eol'].includes(req.audience_type)) {
    if (!hasProductFilter) {
      issues.push({
        field: 'filters',
        message: 'A product filter (Category, Department, Class, SKU, Brand, or Vendor) with a value or uploaded file is required.',
        type: 'error',
      });
    }
  }

  if (req.audience_type === 'master_customer') {
    if (!hasNonEmptyFilterValue(req.filters.master_customer_num)) {
      const isFileMode =
        typeof req.filters.master_customer_num === 'object' &&
        req.filters.master_customer_num !== null &&
        'file' in req.filters.master_customer_num;
      issues.push({
        field: 'master_customer_num',
        message: isFileMode
          ? 'Please upload a Master Customer Numbers file below.'
          : 'Master customer number list or file upload is required.',
        type: 'error',
      });
    }
  }

  if (req.audience_type === 'vertical_market') {
    if (!req.filters.vertical_market) {
      issues.push({
        field: 'vertical_market',
        message: 'At least one vertical market classification is required.',
        type: 'error',
      });
    }
  }

  // Cross filter advisory
  if (req.filters.vendor && req.filters.sku) {
    issues.push({
      field: 'vendor',
      message: 'Cross-filter check: Ensure all specified SKUs belong to this vendor in Pyramid Product Core.',
      type: 'warning',
    });
  }

  if (req.flags.automatic_refresh === 'Y' && !req.flags.refresh_frequency) {
    issues.push({
      field: 'refresh_frequency',
      message: 'Refresh frequency is required when automatic refresh is enabled.',
      type: 'error',
    });
  }

  return issues;
}

