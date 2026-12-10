import { DynamicField, DynamicFormValue } from '../../../../interfaces/dynamic-field';
import { ReportingGroup } from '../../../../interfaces/reporting-group';
import {
  GlobalFilterField,
  GlobalFilterOption,
} from '../../../../shared/global-filter/global-filter.types';

export interface SetupReportingGroupHierarchicalChild {
  id: string;
  name: string;
}

export interface SetupReportingGroupHierarchicalGroup {
  id: string;
  name: string;
  children: SetupReportingGroupHierarchicalChild[];
}

/** Form Builder Reporting Group field used by Setup Item fill forms. */
export function isSetupReportingGroupField(
  field: DynamicField | null | undefined,
): boolean {
  if (!field) {
    return false;
  }

  if (isReportingGroupsEndpoint(field.optionSource?.endpoint)) {
    return true;
  }

  const id = String(field.id ?? '').trim().toLowerCase();
  const name = String(field.name ?? '').trim().toLowerCase();
  const label = String(field.label ?? '').trim().toLowerCase();

  if (id.includes('reporting_group') || name.includes('reporting_group')) {
    return true;
  }

  return /reporting[\s_-]*group/.test(`${name} ${label}`);
}

/** Listing / filter field shaped like the Form Builder Reporting Group field. */
export function isSetupReportingGroupListingField(field: {
  key?: string;
  id?: string;
  name?: string;
  label?: string;
  endpoint?: string | null;
} | null | undefined): boolean {
  if (!field) {
    return false;
  }

  if (isReportingGroupsEndpoint(field.endpoint)) {
    return true;
  }

  const key = String(field.key ?? field.id ?? field.name ?? '')
    .trim()
    .toLowerCase();
  const label = String(field.label ?? '').trim().toLowerCase();

  if (key.includes('reporting_group')) {
    return true;
  }

  return /reporting[\s_-]*group/.test(`${key} ${label}`);
}

export function findSetupReportingGroupField(
  fields: readonly DynamicField[],
): DynamicField | null {
  return fields.find((field) => isSetupReportingGroupField(field)) ?? null;
}

/** Keep the Reporting Group field in the FormGroup, but hide its UI on the fill form. */
export function hideSetupReportingGroupFieldInForm(
  fields: DynamicField[],
): DynamicField[] {
  return fields.map((field) =>
    isSetupReportingGroupField(field) ? { ...field, isShow: false } : field,
  );
}

export function getSetupReportingGroupFieldKey(field: DynamicField): string {
  return field.id || field.name;
}

/** Normalize a stored Reporting Group value to a single category id string. */
export function parseSetupReportingGroupValue(value: unknown): string | null {
  if (Array.isArray(value)) {
    if (!value.length) {
      return null;
    }
    return parseSetupReportingGroupValue(value[0]);
  }

  if (value == null || value === '') {
    return null;
  }

  if (typeof value === 'object') {
    const id = (value as { id?: unknown }).id;
    if (id == null || id === '') {
      return null;
    }
    return String(id);
  }

  return String(value);
}

/** Select payload format expected by the Form Builder Reporting Group field. */
export function formatSetupReportingGroupPayloadValue(
  categoryId: string | null | undefined,
): string[] {
  if (categoryId == null || categoryId === '') {
    return [];
  }
  return [String(categoryId)];
}

/** Control value for patching the fill form (scalar for single-select). */
export function formatSetupReportingGroupControlValue(
  field: DynamicField,
  categoryId: string | null | undefined,
): string | string[] {
  const payloadValue = formatSetupReportingGroupPayloadValue(categoryId);

  if (field.type === 'select' && field.selectionType === 'multi') {
    return payloadValue;
  }

  return payloadValue[0] ?? '';
}

/** Read Reporting Group from the Form Builder field first; fall back to legacy keys. */
export function readSetupReportingGroupFromRecord(
  record: Record<string, unknown>,
  fields: readonly DynamicField[],
): string | null {
  const field = findSetupReportingGroupField(fields);
  if (field) {
    const key = getSetupReportingGroupFieldKey(field);
    const fromKey = parseSetupReportingGroupValue(record[key]);
    if (fromKey) {
      return fromKey;
    }

    const fromName = parseSetupReportingGroupValue(record[field.name]);
    if (fromName) {
      return fromName;
    }
  }

  return (
    parseSetupReportingGroupValue(record['reporting_category_id']) ??
    parseSetupReportingGroupValue(record['reporting_group_id'])
  );
}

/** Ensure patch data uses the Form Builder Reporting Group control format. */
export function applySetupReportingGroupToPatchData(
  patchData: DynamicFormValue,
  fields: readonly DynamicField[],
  record: Record<string, unknown>,
): DynamicFormValue {
  const field = findSetupReportingGroupField(fields);
  if (!field) {
    return patchData;
  }

  const categoryId = readSetupReportingGroupFromRecord(record, fields);
  return {
    ...patchData,
    [field.name]: formatSetupReportingGroupControlValue(field, categoryId),
  };
}

/**
 * Write the header selection into the Form Builder Reporting Group field key
 * and drop duplicate top-level Reporting Group properties.
 */
export function applySetupReportingGroupToPayload(
  payload: DynamicFormValue,
  fields: readonly DynamicField[],
  categoryId: string | null,
): DynamicFormValue {
  const next: DynamicFormValue = { ...payload };
  delete next['reporting_category_id'];
  delete next['reporting_group_id'];

  const field = findSetupReportingGroupField(fields);
  if (!field) {
    return next;
  }

  const key = getSetupReportingGroupFieldKey(field);
  next[key] = formatSetupReportingGroupPayloadValue(categoryId);

  if (key !== field.name) {
    delete next[field.name];
  }

  return next;
}

export function setupReportingGroupPatchValue(
  fields: readonly DynamicField[],
  categoryId: string | null,
): DynamicFormValue | null {
  const field = findSetupReportingGroupField(fields);
  if (!field) {
    return null;
  }

  return {
    [field.name]: formatSetupReportingGroupControlValue(field, categoryId),
  };
}

/** Flattened category options: label = "Group / Subgroup", value = category id. */
export function buildSetupReportingGroupCategoryOptions(
  groups: readonly ReportingGroup[],
): GlobalFilterOption[] {
  const options: GlobalFilterOption[] = [];

  for (const group of groups) {
    for (const category of group.categories) {
      options.push({
        id: category.id,
        name: `${group.name} / ${category.name}`,
        label: `${group.name} / ${category.name}`,
        value: category.id,
      });
    }
  }

  return options;
}

export function buildSetupReportingGroupHierarchicalGroups(
  groups: readonly ReportingGroup[],
): SetupReportingGroupHierarchicalGroup[] {
  return groups.map((group) => ({
    id: group.id,
    name: group.name,
    children: group.categories.map((category) => ({
      id: category.id,
      name: category.name,
    })),
  }));
}

/** Resolve a saved category id to "Group / Subgroup", or null when unavailable. */
export function resolveSetupReportingGroupDisplayLabel(
  value: unknown,
  groups: readonly ReportingGroup[],
): string | null {
  const categoryId = parseSetupReportingGroupValue(value);
  if (!categoryId) {
    return null;
  }

  for (const group of groups) {
    const category = group.categories.find(
      (item) => String(item.id) === categoryId,
    );
    if (category) {
      return `${group.name} / ${category.name}`;
    }
  }

  return null;
}

/** Enrich Form Builder fields so listing cells resolve IDs to Group / Subgroup labels. */
export function enrichSetupReportingGroupListingFields(
  fields: DynamicField[],
  groups: readonly ReportingGroup[],
): DynamicField[] {
  const options = buildSetupReportingGroupCategoryOptions(groups).map(
    (option) => ({
      label: String(option.label ?? option.name ?? ''),
      value: option.value ?? option.id,
    }),
  );

  return fields.map((field) =>
    isSetupReportingGroupField(field)
      ? { ...field, options: options as DynamicField['options'] }
      : field,
  );
}

/**
 * Replace raw Reporting Group IDs in a listing row with "Group / Subgroup".
 * Missing names become empty so the listing shows "—" instead of an ID.
 */
export function applySetupReportingGroupListingDisplay(
  record: Record<string, unknown>,
  fields: readonly DynamicField[],
  groups: readonly ReportingGroup[],
): Record<string, unknown> {
  const field = findSetupReportingGroupField(fields);
  if (!field) {
    return record;
  }

  const raw =
    record[field.name] ??
    record[getSetupReportingGroupFieldKey(field)] ??
    record['reporting_category_id'] ??
    record['reporting_group_id'];
  const categoryId = parseSetupReportingGroupValue(raw);

  if (!categoryId) {
    return record;
  }

  const label = resolveSetupReportingGroupDisplayLabel(categoryId, groups);
  return {
    ...record,
    [field.name]: label ?? '',
  };
}

/**
 * Convert the Reporting Group filter into a hierarchical Group / Subgroup select
 * without changing the filter key or category-id values sent to the API.
 */
export function adaptSetupReportingGroupListingFilters(
  fields: GlobalFilterField[],
  groups: readonly ReportingGroup[],
): GlobalFilterField[] {
  const hierarchicalGroups = buildSetupReportingGroupHierarchicalGroups(groups);
  const options = buildSetupReportingGroupCategoryOptions(groups);

  return fields.map((field) => {
    if (!isSetupReportingGroupListingField(field)) {
      return field;
    }

    return {
      ...field,
      type: 'hierarchicalSelect',
      placeholder: 'Choose a group',
      hierarchicalGroups,
      options,
    };
  });
}

function isReportingGroupsEndpoint(endpoint?: string | null): boolean {
  if (!endpoint) {
    return false;
  }

  const normalized = endpoint
    .trim()
    .toLowerCase()
    .replace(/^\/+/, '')
    .split('?')[0]
    .replace(/\/+$/, '')
    .replace(/_/g, '-');

  return (
    normalized === 'reporting-groups' ||
    normalized === 'reporting-group' ||
    normalized === 'reportinggroups'
  );
}
