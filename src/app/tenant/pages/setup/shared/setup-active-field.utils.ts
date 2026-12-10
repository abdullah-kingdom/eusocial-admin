import { DynamicField, DynamicFormValue } from '../../../../interfaces/dynamic-field';
import { GlobalFilterField, GlobalFilterOption } from '../../../../shared/global-filter/global-filter.types';

/** Form Builder Active field used by Setup User / Item / Vendor fill forms. */
export function isSetupActiveField(field: DynamicField | null | undefined): boolean {
  if (!field) {
    return false;
  }

  const id = String(field.id ?? '').trim().toLowerCase();
  const name = String(field.name ?? '').trim().toLowerCase();
  const label = String(field.label ?? '').trim().toLowerCase();

  if (id.includes('is_active') || name.includes('is_active')) {
    return true;
  }

  if (label === 'active' || label === 'is active') {
    return true;
  }

  return false;
}

/** Listing / filter field shaped like the Form Builder Active field. */
export function isSetupActiveListingField(field: {
  key?: string;
  id?: string;
  name?: string;
  label?: string;
} | null | undefined): boolean {
  if (!field) {
    return false;
  }

  const key = String(field.key ?? field.id ?? field.name ?? '')
    .trim()
    .toLowerCase();
  const label = String(field.label ?? '').trim().toLowerCase();

  if (key.includes('is_active')) {
    return true;
  }

  return label === 'active' || label === 'is active';
}

/** Resolve whether a listing cell represents Active for the Form Builder Active field. */
export function isSetupActiveCellValue(
  record: Record<string, unknown>,
  field: DynamicField,
): boolean {
  const candidates = [record[field.name], record[field.id], record['is_active']];
  for (const candidate of candidates) {
    if (candidate !== undefined && candidate !== null && candidate !== '') {
      return parseSetupActiveValue(candidate);
    }
  }
  return false;
}

/**
 * Convert the Active radio filter into the listing "All statuses" select
 * without changing the filter key or option values sent to the API.
 */
export function adaptSetupActiveListingFilters(
  fields: GlobalFilterField[],
): GlobalFilterField[] {
  return fields.map((field) => {
    if (!isSetupActiveListingField(field)) {
      return field;
    }

    const options: GlobalFilterOption[] = [];
    for (const option of field.options || []) {
      const value = option?.value ?? option?.id;
      if (value === '' || value == null) {
        continue;
      }
      const active = parseSetupActiveValue(value);
      options.push({
        id: value as string | number,
        name: active ? 'Active' : 'Inactive',
        value,
      });
    }

    const unique = new Map<string, GlobalFilterOption>();
    for (const option of options) {
      unique.set(String(option.id ?? option.value), option);
    }

    return {
      ...field,
      type: 'select',
      placeholder: 'All statuses',
      standaloneSelect: true,
      options: [...unique.values()],
    };
  });
}

export function findSetupActiveField(
  fields: readonly DynamicField[],
): DynamicField | null {
  return fields.find((field) => isSetupActiveField(field)) ?? null;
}

/** Keep the Active field in the FormGroup, but hide its radio UI on the fill form. */
export function hideSetupActiveFieldInForm(fields: DynamicField[]): DynamicField[] {
  return fields.map((field) =>
    isSetupActiveField(field) ? { ...field, isShow: false } : field,
  );
}

export function formatSetupActiveValue(active: boolean): 'true' | 'false' {
  return active ? 'true' : 'false';
}

export function parseSetupActiveValue(value: unknown): boolean {
  if (value === true || value === 1) {
    return true;
  }
  if (value === false || value === 0 || value == null || value === '') {
    return false;
  }

  const normalized = String(value).trim().toLowerCase();
  return (
    normalized === 'true' ||
    normalized === 'yes' ||
    normalized === '1' ||
    normalized === 'active'
  );
}

export function getSetupActiveFieldKey(field: DynamicField): string {
  return field.id || field.name;
}

/** Read Active from the Form Builder field first; fall back to legacy `is_active`. */
export function readSetupActiveFromRecord(
  record: Record<string, unknown>,
  fields: readonly DynamicField[],
): boolean {
  const field = findSetupActiveField(fields);
  if (field) {
    const key = getSetupActiveFieldKey(field);
    if (Object.prototype.hasOwnProperty.call(record, key) && record[key] != null && record[key] !== '') {
      return parseSetupActiveValue(record[key]);
    }
    if (
      Object.prototype.hasOwnProperty.call(record, field.name) &&
      record[field.name] != null &&
      record[field.name] !== ''
    ) {
      return parseSetupActiveValue(record[field.name]);
    }
  }

  return parseSetupActiveValue(record['is_active']);
}

/** Ensure patch data uses the Form Builder Active string format. */
export function applySetupActiveToPatchData(
  patchData: DynamicFormValue,
  fields: readonly DynamicField[],
  record: Record<string, unknown>,
): DynamicFormValue {
  const field = findSetupActiveField(fields);
  if (!field) {
    return patchData;
  }

  const active = readSetupActiveFromRecord(record, fields);
  return {
    ...patchData,
    [field.name]: formatSetupActiveValue(active),
  };
}

/**
 * Write the header toggle into the Form Builder Active field key and
 * drop the duplicate top-level `is_active` property.
 */
export function applySetupActiveToPayload(
  payload: DynamicFormValue,
  fields: readonly DynamicField[],
  active: boolean,
): DynamicFormValue {
  const next: DynamicFormValue = { ...payload };
  delete next['is_active'];

  const field = findSetupActiveField(fields);
  if (!field) {
    return next;
  }

  const key = getSetupActiveFieldKey(field);
  const value = formatSetupActiveValue(active);
  next[key] = value;

  if (key !== field.name) {
    delete next[field.name];
  }

  return next;
}

export function setupActivePatchValue(
  fields: readonly DynamicField[],
  active: boolean,
): DynamicFormValue | null {
  const field = findSetupActiveField(fields);
  if (!field) {
    return null;
  }
  return { [field.name]: formatSetupActiveValue(active) };
}
