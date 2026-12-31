import {
  FieldOption,
  FieldType,
  FormField,
  OptionSource,
  SelectSelectionType,
} from '../models/form-field.model';
import { serializeConditionalLogic } from '../../../shared/conditional-logic';
import { resolveCharacterLimit } from '../../../shared/dynamic-form/character-limit.utils';
import {
  DEFAULT_RANGE_STEP,
  normalizeRangeTimeFormat,
  normalizeRangeType,
  sanitizeDateBounds,
  sanitizeRangeBounds,
} from '../../../shared/dynamic-form/range-field.utils';
import { normalizeTimeFieldFormat } from '../../../shared/dynamic-form/time-field.utils';
import {
  getDefaultUnitCode,
  isMeasurementFieldType,
  normalizeMeasurementUnitCode,
  normalizeMeasurementUnitMode,
} from '../../../shared/dynamic-form/measurement-units';
import { normalizeStaticChoiceOptions } from './field-options.utils';
import { normalizeFieldTypeName } from './field-type.utils';
import { readOptionSourceFromField } from './option-source.utils';
import { resolveBuilderLocationKind } from './location-field-dependencies.utils';
import { sanitizeImageFieldConfig } from './image-field.utils';
import { cloneRepeaterConfig } from './repeater-field.utils';

export function generateFieldId(): string {
  return `fld_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

const PLACEHOLDER_AUTO_GENERATION_TYPES: ReadonlySet<FieldType> = new Set([
  'text',
  'email',
  'number',
  'textarea',
]);

export function supportsPlaceholderAutoGeneration(type: FieldType | undefined): boolean {
  return type ? PLACEHOLDER_AUTO_GENERATION_TYPES.has(type) : false;
}

export function buildPlaceholderFromLabel(label: string | null | undefined): string {
  const trimmedLabel = String(label ?? '').trim();
  return trimmedLabel ? `Enter ${trimmedLabel}` : '';
}

/**
 * Setup User / Item / Vendor default and system fields are detected and mapped
 * by their fixed names (e.g. `password`, `email`, `jobPosition`). They must keep
 * those names; only user-created builder fields get `name = id`.
 */
const RESERVED_SETUP_FIELD_NAMES: ReadonlySet<string> = new Set([
  'name',
  'email',
  'password',
  'username',
  'phone_number',
  'phonenumber',
  'address',
  'role',
  'job_position',
  'jobposition',
  'location',
  'availability_days',
  'availabilitydays',
  'department',
  'item_name',
  'item_no',
  'size',
  'cost',
  'data_enter',
  'par',
  'vendor_id',
  'reporting_group',
  'image_upload',
  'vendor_name',
  'country_id',
  'state_id',
  'city_id',
  'min_order',
  'order_deadline_days',
  'instructions',
  'postal_code',
  'postalcode',
  'latitude',
  'longitude',
  'is_active',
  'active',
  'category',
  'category_id',
  'last_active',
]);

export function isReservedSetupField(
  field: Partial<FormField>,
  name: string | null | undefined = field.name,
): boolean {
  const record = field as Record<string, unknown>;
  const mappingKey = String(
    field.systemMappingKey ?? record['system_mapping_key'] ?? '',
  ).trim();
  const fieldKey = String(field.fieldKey ?? record['field_key'] ?? '').trim();
  if (mappingKey || fieldKey) {
    return true;
  }
  if (record['isSystemField'] === true || record['is_system_field'] === true) {
    return true;
  }
  const normalizedName = String(name ?? '').trim().toLowerCase();
  return !!normalizedName && RESERVED_SETUP_FIELD_NAMES.has(normalizedName);
}

export function toFieldName(label: string | null | undefined): string {
  const normalizedLabel = String(label ?? 'field');
  const fieldName = normalizedLabel
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  return fieldName || 'field';
}

function cloneOptions(
  options: Array<string | number | { label: string; value: string | number }> = []
): Array<string | number | { label: string; value: string | number }> {
  return options.map(option =>
    typeof option === 'string' || typeof option === 'number'
      ? option
      : { ...option }
  );
}

export function cloneOptionSourceOptions(
  options?: string[] | FieldOption[]
): string[] | FieldOption[] | undefined {
  if (!options) {
    return undefined;
  }

  if (options.every(option => typeof option === 'string')) {
    return [...options] as string[];
  }

  return (options as FieldOption[]).map(option => ({ ...option }));
}

export function cloneOptionSource(optionSource?: OptionSource): OptionSource | undefined {
  if (!optionSource) {
    return undefined;
  }

  return {
    ...optionSource,
    response: optionSource.response ? { ...optionSource.response } : undefined,
    options: cloneOptionSourceOptions(optionSource.options),
  };
}

function readFieldIdentifier(
  field: Partial<FormField> & Record<string, unknown>
): string {
  return String(
    field.id ?? field['fieldId'] ?? field['field_id'] ?? field['key'] ?? generateFieldId()
  );
}

function readBooleanFlag(
  field: Partial<FormField> & Record<string, unknown>,
  camelKey: keyof FormField,
  snakeKey: string,
  defaultValue: boolean
): boolean {
  const camelValue = field[camelKey];

  if (typeof camelValue === 'boolean') {
    return camelValue;
  }

  if (typeof field[snakeKey] === 'boolean') {
    return field[snakeKey];
  }

  return defaultValue;
}

function readRequired(field: Partial<FormField> & Record<string, unknown>): boolean {
  return readBooleanFlag(field, 'required', 'isRequired', false);
}

function readFieldTypeName(field: Partial<FormField> & Record<string, unknown>): string {
  const fieldType = field['fieldType'];

  if (fieldType && typeof fieldType === 'object') {
    const typeRecord = fieldType as Record<string, unknown>;
    const nestedName = typeRecord['name'] ?? typeRecord['type'];

    if (nestedName) {
      return String(nestedName);
    }
  }

  return String(
    field.fieldTypeName ?? field['field_type_name'] ?? field.type ?? 'text'
  );
}

function isStaticSelectField(
  type: FormField['type'],
  optionSource?: OptionSource
): boolean {
  return (
    type === 'select' &&
    optionSource?.type !== 'dynamic' &&
    optionSource?.type !== 'api'
  );
}

function resolveFieldOptions(
  type: FormField['type'],
  optionSource: OptionSource | undefined,
  options: FormField['options'] | undefined
): FormField['options'] {
  if (type === 'checkbox' || type === 'radio' || isStaticSelectField(type, optionSource)) {
    return normalizeStaticChoiceOptions(options);
  }

  return cloneOptions(options);
}

export function createFieldFromTemplate(template: Partial<FormField>): FormField {
  return sanitizeField(template);
}

export function sanitizeField(
  field: Partial<FormField> & Record<string, unknown>,
  order?: number
): FormField {
  const label =
    typeof field.label === 'string' && field.label.trim()
      ? field.label
      : 'Untitled Field';

  const fieldTypeName = readFieldTypeName(field);
  const type = normalizeFieldTypeName(fieldTypeName, field.type);
  const optionSource = readOptionSourceFromField(field);
  const rangeType = type === 'range' ? normalizeRangeType(field.rangeType) : undefined;
  const numberBounds =
    type === 'range' && rangeType === 'number'
      ? sanitizeRangeBounds(field.rangeMin, field.rangeMax)
      : {};
  const dateBounds =
    type === 'range' && rangeType === 'date'
      ? sanitizeDateBounds(field.rangeMinDate, field.rangeMaxDate)
      : {};
  const singleDateBounds =
    type === 'date'
      ? sanitizeDateBounds(
          field.minDate ?? field['min_date'],
          field.maxDate ?? field['max_date'],
        )
      : {};
  const imageConfig =
    type === 'image' ? sanitizeImageFieldConfig(field) : null;

  // Keep an existing stored name instead of regenerating it from the label.
  // Only a missing name is generated: the field id for custom fields, the
  // label slug (previous behaviour) for reserved Setup system/default fields.
  const id = readFieldIdentifier(field);
  const storedName = typeof field.name === 'string' ? field.name.trim() : '';
  const name =
    storedName ||
    (isReservedSetupField(field, '') ? toFieldName(label) : id);

  return {
    id,
    type,
    fieldTypeName,
    label,
    name,
    placeholder: field.placeholder || '',
    required: readRequired(field),
    isShow: readBooleanFlag(field, 'isShow', 'is_show', true),
    isReadonly: readBooleanFlag(field, 'isReadonly', 'is_readonly', false),
    isEditable: readBooleanFlag(field, 'isEditable', 'is_editable', true),
    options: resolveFieldOptions(type, optionSource, field.options),
    optionSource: cloneOptionSource(optionSource),
    selectionType:
      type === 'select' ? readSelectionType(field, optionSource) : undefined,
    systemMappingKey: readOptionalString(
      field,
      'systemMappingKey',
      'system_mapping_key',
    ),
    fieldKey: readOptionalString(field, 'fieldKey', 'field_key'),
    value: field.value ?? field.defaultValue ?? null,
    defaultValue: field.defaultValue ?? null,
    defaultValueSource: field.defaultValueSource
      ? JSON.parse(JSON.stringify(field.defaultValueSource))
      : null,
    // Keep enabled repeaterConfig through builder updates so reopening settings
    // can restore the previously selected sourceFieldId (Preview already used it).
    repeaterConfig: cloneRepeaterConfig(field.repeaterConfig),
    validations: field.validations ? { ...field.validations } : {},
    width: field.width ?? 12,
    order: order ?? field.order,
    condition: serializeConditionalLogic(field.condition),
    maxRating: field.maxRating,
    rangeType,
    rangeMin: numberBounds.rangeMin,
    rangeMax: numberBounds.rangeMax,
    rangeStep:
      type === 'range' && rangeType === 'number'
        ? (() => {
            const step = Number(field.rangeStep);
            return Number.isFinite(step) && step > 0 ? step : DEFAULT_RANGE_STEP;
          })()
        : undefined,
    rangeMinDate: dateBounds.rangeMinDate,
    rangeMaxDate: dateBounds.rangeMaxDate,
    minDate: singleDateBounds.rangeMinDate,
    maxDate: singleDateBounds.rangeMaxDate,
    rangePlaceholderFrom:
      type === 'range'
        ? (typeof field.rangePlaceholderFrom === 'string'
            ? field.rangePlaceholderFrom
            : undefined)
        : undefined,
    rangePlaceholderTo:
      type === 'range'
        ? (typeof field.rangePlaceholderTo === 'string'
            ? field.rangePlaceholderTo
            : undefined)
        : undefined,
    timeFormat:
      type === 'time'
        ? normalizeTimeFieldFormat(field.timeFormat)
        : type === 'range' && rangeType === 'time'
          ? normalizeRangeTimeFormat(field.timeFormat)
          : undefined,
    unitMode: isMeasurementFieldType(type)
      ? normalizeMeasurementUnitMode(field.unitMode)
      : undefined,
    unit: isMeasurementFieldType(type)
      ? normalizeMeasurementUnitCode(type, field.unit) ?? getDefaultUnitCode(type)
      : undefined,
    minValue: isMeasurementFieldType(type)
      ? (() => {
          const min = Number(field.minValue);
          return Number.isFinite(min) ? min : 0;
        })()
      : undefined,
    maxValue: isMeasurementFieldType(type)
      ? (() => {
          const max = Number(field.maxValue);
          return Number.isFinite(max) ? max : undefined;
        })()
      : undefined,
    allowDecimal:
      type === 'number' ||
      (type === 'range' && rangeType === 'number') ||
      isMeasurementFieldType(type)
        ? isMeasurementFieldType(type)
          ? true
          : readBooleanFlag(field, 'allowDecimal', 'allow_decimal', false)
        : undefined,
    characterLimit: resolveCharacterLimit(
      type,
      field.characterLimit ??
        field['character_limit'] ??
        field['maxLength'] ??
        field['max_length'],
    ),
    referenceImages: imageConfig?.referenceImages,
    multiple: imageConfig?.multiple,
    minFiles: imageConfig?.minFiles,
    maxFiles: imageConfig?.maxFiles,
  };
}

function readSelectionType(
  field: Partial<FormField> & Record<string, unknown>,
  optionSource?: OptionSource
): SelectSelectionType {
  const raw = field.selectionType ?? field['selection_type'];
  const normalized = String(raw ?? '')
    .trim()
    .toLowerCase();

  // Location modules must never persist as Multi (legacy schemas included).
  if (
    optionSource?.type === 'dynamic' &&
    resolveBuilderLocationKind(optionSource.endpoint) != null
  ) {
    return 'single';
  }

  if (normalized === 'multi' || normalized === 'multiple') {
    return 'multi';
  }

  return 'single';
}

function readOptionalString(
  field: Partial<FormField> & Record<string, unknown>,
  camelKey: string,
  snakeKey: string,
): string | undefined {
  const camel = field[camelKey];
  if (typeof camel === 'string' && camel.trim()) {
    return camel.trim();
  }

  const snake = field[snakeKey];
  if (typeof snake === 'string' && snake.trim()) {
    return snake.trim();
  }

  return undefined;
}

export function normalizeFieldOrder(schema: Array<Partial<FormField>>): FormField[] {
  return schema
    .filter((field) => !isLegacyParameterField(field))
    .map((field, index) => sanitizeField(field, index + 1));
}

/** Removed Form Builder Parameter type — drop from loaded schemas (DB unchanged). */
function isLegacyParameterField(
  field: Partial<FormField> & Record<string, unknown>,
): boolean {
  const candidates = [
    field.fieldTypeName,
    field.type,
    field['field_type'],
    field['field_type_name'],
  ].map((value) =>
    String(value ?? '')
      .trim()
      .toLowerCase(),
  );
  return candidates.includes('parameter');
}
