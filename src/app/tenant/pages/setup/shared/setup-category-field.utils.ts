import { Category } from '../../../../interfaces/category';
import { DynamicField, DynamicFormValue } from '../../../../interfaces/dynamic-field';
import {
  GlobalFilterField,
  GlobalFilterOption,
} from '../../../../shared/global-filter/global-filter.types';

/** Form Builder Category field (Setup Categories — not Reporting Categories). */
export function isSetupCategoryField(
  field: DynamicField | null | undefined,
): boolean {
  if (!field) {
    return false;
  }

  const endpoint = String(field.optionSource?.endpoint ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, '');
  if (endpoint === 'categories' || endpoint === 'category') {
    return true;
  }

  const id = String(field.id ?? '').trim().toLowerCase();
  const name = String(field.name ?? '').trim().toLowerCase();
  const label = String(field.label ?? '').trim().toLowerCase();
  const combined = `${id} ${name} ${label}`;

  // Never treat Reporting Group / Reporting Category as Setup Category.
  if (
    combined.includes('reporting') ||
    id.includes('reporting_category') ||
    name.includes('reporting_category')
  ) {
    return false;
  }

  if (
    id === 'category' ||
    id === 'category_id' ||
    name === 'category' ||
    name === 'category_id' ||
    label === 'category'
  ) {
    return true;
  }

  return /(^|_)categor(y|ies)(_id)?$/.test(name) || label === 'categories';
}

export function isSetupCategoryListingField(field: {
  key?: string;
  id?: string;
  name?: string;
  label?: string;
  endpoint?: string | null;
} | null | undefined): boolean {
  if (!field) {
    return false;
  }

  const endpoint = String(field.endpoint ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, '');
  if (endpoint === 'categories' || endpoint === 'category') {
    return true;
  }

  const key = String(field.key ?? field.id ?? field.name ?? '')
    .trim()
    .toLowerCase();
  const label = String(field.label ?? '').trim().toLowerCase();

  if (key.includes('reporting')) {
    return false;
  }

  return (
    key === 'category' ||
    key === 'category_id' ||
    label === 'category' ||
    /(^|_)categor(y|ies)(_id)?$/.test(key)
  );
}

export function findSetupCategoryField(
  fields: readonly DynamicField[],
): DynamicField | null {
  return fields.find((field) => isSetupCategoryField(field)) ?? null;
}

/** Keep the Form Builder Category field in the FormGroup, but hide its UI. */
export function hideSetupCategoryFieldInForm(
  fields: DynamicField[],
): DynamicField[] {
  return fields.map((field) =>
    isSetupCategoryField(field) ? { ...field, isShow: false } : field,
  );
}

export function parseSetupCategoryId(value: unknown): number | null {
  if (Array.isArray(value)) {
    if (!value.length) {
      return null;
    }
    return parseSetupCategoryId(value[0]);
  }

  if (value == null || value === '') {
    return null;
  }

  if (typeof value === 'object') {
    const id = (value as { id?: unknown }).id;
    return parseSetupCategoryId(id);
  }

  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return null;
  }
  return numeric;
}

/** Read direct `category_id` / nested `category`, then any Form Builder Category field. */
export function readSetupCategoryIdFromRecord(
  record: Record<string, unknown>,
  fields: readonly DynamicField[] = [],
): number | null {
  const direct = parseSetupCategoryId(record['category_id']);
  if (direct != null) {
    return direct;
  }

  const nested = parseSetupCategoryId(record['category']);
  if (nested != null) {
    return nested;
  }

  const field = findSetupCategoryField(fields);
  if (!field) {
    return null;
  }

  const key = field.id || field.name;
  return (
    parseSetupCategoryId(record[key]) ??
    parseSetupCategoryId(record[field.name])
  );
}

export function readSetupCategoryNameFromRecord(
  record: Record<string, unknown>,
): string | null {
  const nested = record['category'];
  if (nested && typeof nested === 'object') {
    const name = String((nested as { name?: unknown }).name ?? '').trim();
    if (name) {
      return name;
    }
  }
  return null;
}

/**
 * Write top-level `category_id` for the Items API.
 * Strip Form Builder Category field keys so values are not stored as field arrays.
 */
export function applySetupCategoryToPayload(
  payload: DynamicFormValue,
  fields: readonly DynamicField[],
  categoryId: number | null,
): DynamicFormValue {
  const next: DynamicFormValue = { ...payload };

  for (const field of fields) {
    if (!isSetupCategoryField(field)) {
      continue;
    }
    delete next[field.id];
    delete next[field.name];
    const key = field.id || field.name;
    if (key) {
      delete next[key];
    }
  }

  next['category_id'] = categoryId;
  return next;
}

/** Ensure listing cells show Category name instead of raw id when possible. */
export function applySetupCategoryListingDisplay(
  record: Record<string, unknown>,
  fields: readonly DynamicField[],
  categories: readonly Category[],
): Record<string, unknown> {
  const categoryId = readSetupCategoryIdFromRecord(record, fields);
  const nestedName = readSetupCategoryNameFromRecord(record);
  const matched = categoryId != null
    ? categories.find((category) => Number(category.id) === categoryId)
    : undefined;
  const label =
    nestedName ||
    String(matched?.name ?? '').trim() ||
    null;

  if (!label && categoryId == null) {
    return record;
  }

  const next: Record<string, unknown> = { ...record };

  if (categoryId != null && next['category_id'] == null) {
    next['category_id'] = categoryId;
  }

  if (label) {
    next['category'] = {
      ...(typeof record['category'] === 'object' && record['category']
        ? (record['category'] as Record<string, unknown>)
        : {}),
      id: categoryId,
      name: label,
    };
  }

  const field = findSetupCategoryField(fields);
  if (field && label) {
    const key = field.id || field.name;
    next[field.name] = label;
    if (key !== field.name) {
      next[key] = label;
    }
  }

  return next;
}

/** Enrich Form Builder Category column options from the Categories API list. */
export function enrichSetupCategoryListingFields(
  fields: DynamicField[],
  categories: readonly Category[],
): DynamicField[] {
  const options = categories.map((category) => ({
    id: category.id,
    label: category.name,
    name: category.name,
    value: category.id,
  }));

  return fields.map((field) => {
    if (!isSetupCategoryField(field)) {
      return field;
    }
    return {
      ...field,
      options: options as DynamicField['options'],
      optionSource: {
        type: 'dynamic' as const,
        endpoint: 'categories',
        response: {
          labelKey: 'name',
          valueKey: 'id',
          dataPath: 'data',
        },
      },
    };
  });
}

/**
 * Ensure a Category filter keyed as `category_id` exists for Items listing.
 * Remaps any Form Builder Category filter onto `category_id`.
 */
export function ensureSetupCategoryListingFilter(
  fields: GlobalFilterField[],
  categories: readonly Category[],
): GlobalFilterField[] {
  const options: GlobalFilterOption[] = categories.map((category) => ({
    id: category.id,
    name: category.name,
    value: category.id,
  }));

  const categoryFilter: GlobalFilterField = {
    key: 'category_id',
    label: 'Category',
    type: 'select',
    placeholder: 'All categories',
    standaloneSelect: true,
    options,
  };

  let found = false;
  const mapped = fields.map((field) => {
    if (!isSetupCategoryListingField(field)) {
      return field;
    }
    found = true;
    return {
      ...field,
      key: 'category_id',
      label: field.label || 'Category',
      type: 'select' as const,
      placeholder: 'All categories',
      standaloneSelect: true,
      options,
      endpoint: 'categories',
      labelKey: 'name',
      valueKey: 'id',
    };
  });

  if (found) {
    return mapped;
  }

  // Insert after Search / before other filters when possible.
  const searchIndex = mapped.findIndex((field) => field.key === 'search');
  if (searchIndex >= 0) {
    return [
      ...mapped.slice(0, searchIndex + 1),
      categoryFilter,
      ...mapped.slice(searchIndex + 1),
    ];
  }

  return [categoryFilter, ...mapped];
}
