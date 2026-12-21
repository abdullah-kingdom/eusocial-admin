import { DynamicField, DynamicFieldOption, DynamicFieldType } from '../../interfaces/dynamic-field';
import { GlobalFilterField } from '../global-filter/global-filter';
import { formatRangeDisplayValue } from '../dynamic-form/range-field.utils';
import {
  formatRatingStars,
  normalizeMaxRating,
} from '../dynamic-form/rating-field.utils';
import {
  formatMeasurementDisplay,
  getMeasurementFieldType,
} from '../dynamic-form/measurement-field.utils';
import {
  getSignatureDisplayUrl,
  hasSignatureValue,
} from '../dynamic-form/signature-field.utils';
import {
  formatTimeFieldDisplay,
  normalizeTimeFieldFormat,
} from '../dynamic-form/time-field.utils';
import { normalizeMeasurementUnitMode } from '../dynamic-form/measurement-units';
import { resolveImageDisplayUrl } from '../../tenant/form-builder/utils/image-field.utils';
import type { ImageFile } from '../../tenant/form-builder/models/image-file.model';

const DEFAULT_NON_FILTERABLE_TYPES = new Set<DynamicFieldType>(['image', 'signature']);

export type ListingLocationKind = 'countries' | 'states' | 'cities';

export interface ListingLocationFieldIds {
  countryId: string | null;
  stateId: string | null;
  cityId: string | null;
}

export interface FilterFieldMappingOptions {
  excludeTypes?: DynamicFieldType[];
  excludeNamePattern?: RegExp;
  excludeLabelPattern?: RegExp;
}

const NESTED_FIELD_MAP: Record<string, string> = {
  job_position_id: 'jobPosition',
  location_id: 'location',
  role_id: 'role',
  category_id: 'category',
};

export function sortListingFields(fields: DynamicField[]): DynamicField[] {
  return [...fields]
    .filter((field) => field.isShow !== false)
    .map((field, index) => ({ field, index }))
    .sort(
      (a, b) =>
        (a.field.order ?? a.index) - (b.field.order ?? b.index) || a.index - b.index,
    )
    .map(({ field }) => field);
}

export function getDefaultVisibleFieldIds(fields: DynamicField[], count = 4): string[] {
  return sortListingFields(fields)
    .slice(0, count)
    .map((field) => field.id);
}

export function getVisibleColumns(
  fields: DynamicField[],
  storageKey: string,
  defaultVisibleCount = 4,
): DynamicField[] {
  const { sortedFields, visibleFieldIds } = resolveInitialVisibleFieldIds(
    fields,
    storageKey,
    defaultVisibleCount,
  );
  const visibleSet = new Set(visibleFieldIds);

  return sortedFields.filter((field) => visibleSet.has(field.id));
}

export interface ResolvedColumnVisibility {
  sortedFields: DynamicField[];
  visibleFieldIds: string[];
  persistDefaults: boolean;
}

export function resolveInitialVisibleFieldIds(
  fields: DynamicField[],
  storageKey: string,
  defaultVisibleCount = 4,
): ResolvedColumnVisibility {
  const sortedFields = sortListingFields(fields || []);
  const savedIds = loadVisibleColumnIds(storageKey);
  const validSavedIds = savedIds?.filter((id) =>
    sortedFields.some((field) => field.id === id),
  );

  if (validSavedIds?.length) {
    const sanitizedIds = sanitizeVisibleLocationFieldIds(
      sortedFields,
      validSavedIds,
    );

    return {
      sortedFields,
      visibleFieldIds: sanitizedIds.length
        ? sanitizedIds
        : getDefaultVisibleFieldIds(sortedFields, defaultVisibleCount),
      persistDefaults: sanitizedIds.length !== validSavedIds.length,
    };
  }

  return {
    sortedFields,
    visibleFieldIds: sanitizeVisibleLocationFieldIds(
      sortedFields,
      getDefaultVisibleFieldIds(sortedFields, defaultVisibleCount),
    ),
    persistDefaults: true,
  };
}

export function getOrderedVisibleFieldIds(
  sortedFields: DynamicField[],
  visibleFieldIds: ReadonlySet<string>,
): string[] {
  return sortedFields
    .filter((field) => visibleFieldIds.has(field.id))
    .map((field) => field.id);
}

export function resolveListingLocationKind(
  endpoint?: string | null,
): ListingLocationKind | null {
  if (!endpoint) {
    return null;
  }

  const normalized = endpoint
    .trim()
    .toLowerCase()
    .replace(/^\/+/, '')
    .split('?')[0]
    .replace(/\/+$/, '')
    .replace(/_/g, '-');

  if (
    normalized === 'countries' ||
    normalized === 'states' ||
    normalized === 'cities'
  ) {
    return normalized;
  }

  return null;
}

export function getListingFieldLocationKind(
  field: DynamicField,
): ListingLocationKind | null {
  const optionSource = field.optionSource;

  if (
    !optionSource?.endpoint ||
    (optionSource.type !== 'dynamic' && optionSource.type !== 'api')
  ) {
    return null;
  }

  return resolveListingLocationKind(optionSource.endpoint);
}

export function getListingLocationFieldIds(
  fields: DynamicField[],
): ListingLocationFieldIds {
  let countryId: string | null = null;
  let stateId: string | null = null;
  let cityId: string | null = null;

  for (const field of fields) {
    const kind = getListingFieldLocationKind(field);

    if (kind === 'countries' && !countryId) {
      countryId = field.id;
    } else if (kind === 'states' && !stateId) {
      stateId = field.id;
    } else if (kind === 'cities' && !cityId) {
      cityId = field.id;
    }
  }

  return { countryId, stateId, cityId };
}

export function isListingLocationColumnDisabled(
  field: DynamicField,
  visibleFieldIds: ReadonlySet<string>,
  locationIds: ListingLocationFieldIds,
): boolean {
  const kind = getListingFieldLocationKind(field);

  if (kind === 'states') {
    return !locationIds.countryId || !visibleFieldIds.has(locationIds.countryId);
  }

  if (kind === 'cities') {
    return !locationIds.stateId || !visibleFieldIds.has(locationIds.stateId);
  }

  return false;
}

/** Drop State/City visibility when their parent location columns are not selected. */
export function sanitizeVisibleLocationFieldIds(
  fields: DynamicField[],
  visibleFieldIds: Iterable<string>,
): string[] {
  const locationIds = getListingLocationFieldIds(fields);
  const next = new Set(visibleFieldIds);
  const countryVisible =
    !!locationIds.countryId && next.has(locationIds.countryId);
  const stateVisible = !!locationIds.stateId && next.has(locationIds.stateId);

  if (!countryVisible) {
    if (locationIds.stateId) {
      next.delete(locationIds.stateId);
    }
    if (locationIds.cityId) {
      next.delete(locationIds.cityId);
    }
  } else if (!stateVisible && locationIds.cityId) {
    next.delete(locationIds.cityId);
  }

  return Array.from(next);
}

export function getDependentLocationFieldIdsToClear(
  field: DynamicField,
  locationIds: ListingLocationFieldIds,
): string[] {
  const kind = getListingFieldLocationKind(field);
  const dependentIds: string[] = [];

  if (kind === 'countries') {
    if (locationIds.stateId) {
      dependentIds.push(locationIds.stateId);
    }
    if (locationIds.cityId) {
      dependentIds.push(locationIds.cityId);
    }
  } else if (kind === 'states' && locationIds.cityId) {
    dependentIds.push(locationIds.cityId);
  }

  return dependentIds;
}

export function getListingBadgeClass(field: DynamicField): string {
  switch (field.type) {
    case 'checkbox':
    case 'radio':
    case 'select':
      return 'border border-[#ea580c] hover:bg-orange-100';
    default:
      return 'bg-gray-50 text-gray-700 border border-gray-200';
  }
}

export function splitCommaSeparatedValue(value: unknown): string[] {
  if (!value) {
    return [];
  }

  return value
    .toString()
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length);
}

export function getRecordTrackId(
  index: number,
  record: Record<string, unknown>,
): string | number {
  const id = record['id'];
  return typeof id === 'string' || typeof id === 'number' ? id : index;
}

export function loadVisibleColumnIds(storageKey: string): string[] | null {
  if (!storageKey) {
    return null;
  }

  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : null;
  } catch {
    return null;
  }
}

export function saveVisibleColumnIds(storageKey: string, fieldIds: string[]): void {
  if (!storageKey) {
    return;
  }

  localStorage.setItem(storageKey, JSON.stringify(fieldIds));
}

export function getOptionLabel(option: string | number | DynamicFieldOption): string {
  if (typeof option === 'string' || typeof option === 'number') {
    return String(option);
  }
  return option.label;
}

export function getOptionValue(
  option: string | number | DynamicFieldOption,
  index = 0,
): string | number {
  if (typeof option === 'string' || typeof option === 'number') {
    return option;
  }
  if (option.id != null && String(option.id).trim() !== '') {
    return option.id;
  }
  return option.value ?? index;
}

function snakeToCamel(value: string): string {
  return value.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase());
}

function readNestedValue(record: Record<string, unknown>, fieldName: string): unknown {
  const nestedKey = NESTED_FIELD_MAP[fieldName];
  if (!nestedKey) {
    return undefined;
  }

  const nested = record[nestedKey];
  if (!nested || typeof nested !== 'object') {
    return undefined;
  }

  const nestedRecord = nested as Record<string, unknown>;
  return nestedRecord['name'] ?? nestedRecord['label'] ?? nestedRecord['id'];
}

export function getRecordFieldValue(record: Record<string, unknown>, field: DynamicField): unknown {
  if (!record) {
    return undefined;
  }

  const fieldName = field.name;

  if (record[fieldName] !== undefined && record[fieldName] !== null && record[fieldName] !== '') {
    return record[fieldName];
  }

  const camelKey = snakeToCamel(fieldName);
  if (record[camelKey] !== undefined && record[camelKey] !== null && record[camelKey] !== '') {
    return record[camelKey];
  }

  const nestedValue = readNestedValue(record, fieldName);
  if (nestedValue !== undefined && nestedValue !== null && nestedValue !== '') {
    return nestedValue;
  }

  return record[fieldName];
}

function formatDirectLocationName(rawValue: unknown): string {
  const values = normalizeSelectListingValues(rawValue);

  if (!values.length) {
    return '—';
  }

  const labels = values
    .map((item) => {
      if (typeof item === 'object' && item !== null) {
        const obj = item as Record<string, unknown>;
        return String(obj['name'] ?? obj['label'] ?? obj['id'] ?? '');
      }

      return String(item);
    })
    .filter((label) => label.trim().length > 0);

  return labels.length ? labels.join(', ') : '—';
}

function formatCountryListingValue(
  rawValue: unknown,
  field: DynamicField,
  countries: readonly any[],
): string {
  const values = normalizeSelectListingValues(rawValue);

  if (!values.length) {
    return '—';
  }

  const labels = values
    .map((item) => {
      if (typeof item === 'object' && item !== null) {
        const obj = item as Record<string, unknown>;
        return String(obj['name'] ?? obj['label'] ?? obj['id'] ?? '');
      }

      const countryMatch = countries.find(
        (country) =>
          String(country?.id) === String(item) ||
          String(country?.country_id) === String(item),
      );
      if (countryMatch) {
        return String(countryMatch.name ?? countryMatch.label ?? item);
      }

      const optionMatch = field.options?.find(
        (option) => String(getOptionValue(option)) === String(item),
      );
      return optionMatch ? getOptionLabel(optionMatch) : String(item);
    })
    .filter((label) => label.trim().length > 0);

  return labels.length ? labels.join(', ') : '—';
}

export function formatListingCellValue(
  record: Record<string, unknown>,
  field: DynamicField,
  countries: readonly any[] = [],
  display?: { currencyPrefix?: boolean },
): string {
  const rawValue = getRecordFieldValue(record, field);

  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return '—';
  }

  const locationKind = getListingFieldLocationKind(field);

  if (locationKind === 'states' || locationKind === 'cities') {
    return formatDirectLocationName(rawValue);
  }

  if (locationKind === 'countries') {
    return formatCountryListingValue(rawValue, field, countries);
  }

  if (field.type === 'range') {
    return formatRangeDisplayValue(rawValue, field);
  }

  if (field.type === 'rating') {
    return formatRatingStars(rawValue, normalizeMaxRating(field.maxRating));
  }

  if (field.type === 'time') {
    return formatTimeFieldDisplay(rawValue, normalizeTimeFieldFormat(field.timeFormat));
  }

  const measurementType = getMeasurementFieldType(field.type);
  if (measurementType) {
    return formatMeasurementDisplay(rawValue, measurementType, {
      unitMode: normalizeMeasurementUnitMode(field.unitMode),
      unit: field.unit,
      symbolPosition:
        measurementType === 'price' && display?.currencyPrefix ? 'prefix' : 'suffix',
    });
  }

  switch (field.type) {
    case 'checkbox':
      {
      const values = getCheckboxValues(record, field);
      return values.length ? values.join(', ') : '—';
    }

    case 'select':
    {
      const values = normalizeSelectListingValues(rawValue);

      if (!values.length) {
        return '—';
      }

      return values
        .map((item) => {
          if (typeof item === 'object' && item !== null) {
            const obj = item as Record<string, unknown>;
            return String(obj['name'] ?? obj['label'] ?? obj['id'] ?? '');
          }

          const match = field.options?.find(
            (option) => String(getOptionValue(option)) === String(item),
          );

          return match ? getOptionLabel(match) : String(item);
        })
        .filter((label) => label.trim().length > 0)
        .join(', ') || '—';
    }

    case 'radio': {
      const match = field.options?.find(
        (option) => String(getOptionValue(option)) === String(rawValue),
      );
      return match ? getOptionLabel(match) : String(rawValue);
    }

    case 'image': {
      const imageCount = getListingImageSrcs(record, field).length;
      return imageCount > 0 ? `${imageCount} image${imageCount === 1 ? '' : 's'}` : '—';
    }

    case 'signature':
      return hasSignatureValue(getRecordFieldValue(record, field))
        ? 'View Signature'
        : '—';

    default:
      if (Array.isArray(rawValue)) {
        return rawValue.length ? rawValue.join(', ') : '—';
      }

      if (typeof rawValue === 'object') {
        const obj = rawValue as Record<string, unknown>;
        return String(obj['name'] ?? obj['label'] ?? obj['id'] ?? '—');
      }

      return String(rawValue);
  }
}

  export function getCheckboxValues(record: Record<string, unknown>, field: DynamicField): string[] {
    const value = record[field.name] ?? record[snakeToCamel(field.name)];

    if (!Array.isArray(value) || !field.options?.length) {
      return [];
    }

    return value
      .map((item) => {
        const option = field.options?.find(
          (opt, index) => String(getOptionValue(opt, index)) === String(item),
        );

        if (option === undefined) {
          return String(item);
        }

        return getOptionLabel(option);
      })
      .filter(Boolean) as string[];
  }

export function getListingImageSrc(record: Record<string, unknown>, field: DynamicField): string | null {
  return getListingImageSrcs(record, field)[0] ?? null;
}

/**
 * Resolve displayable image URLs for a listing cell.
 * Reads record value via field name (already remapped from field.id in setup listings)
 * and supports ImageFile[], a single ImageFile object, or a legacy string URL.
 */
export function getListingImageSrcs(
  record: Record<string, unknown>,
  field: DynamicField,
): string[] {
  const rawValue = getRecordFieldValue(record, field);

  if (rawValue == null || rawValue === '') {
    return [];
  }

  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim();
    return trimmed ? [trimmed] : [];
  }

  const items = Array.isArray(rawValue) ? rawValue : [rawValue];
  const urls: string[] = [];

  for (const item of items) {
    if (typeof item === 'string' && item.trim()) {
      urls.push(item.trim());
      continue;
    }

    if (!item || typeof item !== 'object') {
      continue;
    }

    const displayUrl = resolveImageDisplayUrl(item as Pick<ImageFile, 'url' | 'path'>);
    if (displayUrl) {
      urls.push(displayUrl);
    }
  }

  return urls;
}

export function getListingSignatureSrc(
  record: Record<string, unknown>,
  field: DynamicField,
): string | null {
  const url = getSignatureDisplayUrl(getRecordFieldValue(record, field));
  return url || null;
}

export function mapVisibleColumnsToFilterFields(
  columns: DynamicField[],
  options?: FilterFieldMappingOptions,
): GlobalFilterField[] {
  return columns
    .filter((field) => !shouldExcludeFromFilter(field, options))
    .map((field) => ({
      key: field.name,
      label: field.label,
      type: mapDynamicFieldToFilterType(field),
      placeholder:
        field.type === 'rating'
          ? `Filter by ${field.label.toLowerCase()} (e.g. 4)...`
          : field.type === 'time'
            ? `Filter by ${field.label.toLowerCase()} (e.g. 09:30)...`
            : getMeasurementFieldType(field.type)
              ? `Filter by ${field.label.toLowerCase()}...`
              : field.placeholder || `Search by ${field.label.toLowerCase()}...`,
      endpoint: field.optionSource?.endpoint,
      labelKey: field.optionSource?.response?.labelKey,
      valueKey: field.optionSource?.response?.valueKey,
      options:
        field.type === 'radio'
          ? [
              { value: '', name: 'All' },
              ...(field.options || []).map((opt: any) => ({
                value: getOptionValue(opt),
                name: getOptionLabel(opt),
              })),
            ]
          : field.options,
    }));
}

export function shouldExcludeFromFilter(
  field: DynamicField,
  options?: FilterFieldMappingOptions,
): boolean {
  const excludedTypes = new Set(options?.excludeTypes ?? [...DEFAULT_NON_FILTERABLE_TYPES]);

  if (excludedTypes.has(field.type)) {
    return true;
  }

  if (options?.excludeNamePattern?.test(field.name)) {
    return true;
  }

  if (options?.excludeLabelPattern?.test(field.label)) {
    return true;
  }

  return false;
}

export function pruneFiltersByAllowedKeys(
  filters: Record<string, unknown>,
  allowedKeys: Set<string>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(filters).filter(
      ([key, value]) =>
        allowedKeys.has(key) &&
        value !== undefined &&
        value !== null &&
        value !== '' &&
        !(Array.isArray(value) && value.length === 0),
    ),
  );
}

function mapDynamicFieldToFilterType(field: DynamicField): string {
  switch (field.type) {
    case 'select':
       return 'select';
    case 'radio':
      return 'radio';
    case 'checkbox':
      return 'checkbox';
    case 'number':
    case 'rating':
    case 'price':
    case 'length':
    case 'mass':
    case 'volume':
    case 'temperature':
      return 'number';
    case 'email':
      return 'email';
    case 'date':
      return 'date';
    case 'time':
      return 'text';
    default:
      return 'text';
  }
}

/** Supports legacy string values and the new array payload for select fields. */
function normalizeSelectListingValues(rawValue: unknown): unknown[] {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return [];
  }

  if (Array.isArray(rawValue)) {
    return rawValue.filter((item) => item !== undefined && item !== null && item !== '');
  }

  return [rawValue];
}

function mapDynamicFieldToFilterOptions(
  field: DynamicField,
): GlobalFilterField['options'] | undefined {
  if (field.type === 'checkbox') {
    return [
      { id: 1, name: 'Yes' },
      { id: 0, name: 'No' },
    ];
  }

  if (field.type !== 'select' && field.type !== 'radio') {
    return undefined;
  }

  if (!field.options?.length) {
    return undefined;
  }

  return field.options.map((option, index) => ({
    id: getOptionValue(option, index),
    name: getOptionLabel(option),
  }));
}
