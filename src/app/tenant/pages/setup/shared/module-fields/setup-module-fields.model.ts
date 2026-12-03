import { FieldType, FormField } from '../../../../form-builder/models/form-field.model';
import { FIELD_TEMPLATES } from '../../../../form-builder/data/field-templates';
import { createOptionId } from '../../../../form-builder/utils/field-options.utils';
import { toFieldName } from '../../../../form-builder/utils/form-field.factory';
import { resetRangeTypeSpecificConfig } from '../../../../../shared/dynamic-form/range-field.utils';

/**
 * Setup User / Item / Vendor "Module Fields" library.
 *
 * Every module field is a predefined instance of an EXISTING field type
 * (FIELD_TEMPLATES): same template, only the initial label (and a few
 * existing type options) preset. Dropping one runs the normal palette
 * creation path (createFieldFromTemplate), so it becomes a regular field.
 */

/** Palette row icon (display only, never saved). */
export type SetupModuleFieldIcon =
  | 'user'
  | 'mail'
  | 'phone'
  | 'pin'
  | 'lock'
  | 'shield'
  | 'briefcase'
  | 'users'
  | 'user-check'
  | 'clock'
  | 'calendar'
  | 'globe'
  | 'language'
  | 'bell'
  | 'id-card'
  | 'truck'
  | 'send'
  | 'money'
  | 'list'
  | 'file'
  | 'tag'
  | 'hash'
  | 'image'
  | 'ruler'
  | 'box'
  | 'gauge'
  | 'alert'
  | 'warehouse'
  | 'shield-check';

/** One predefined field: an existing type + preset label (+ optional existing config). */
export interface SetupModuleFieldDef {
  type: FieldType;
  label: string;
  /** Existing FormField config for that type (e.g. choice options, rangeType). */
  config?: Partial<Omit<FormField, 'id' | 'type' | 'label' | 'name'>>;
}

/** One row in the Module Fields palette: a single field, or a block of fields. */
export interface SetupModuleFieldEntry {
  /** Stable palette key (also matched against an existing field's fieldKey). */
  key: string;
  /** Palette label. */
  label: string;
  icon: SetupModuleFieldIcon;
  /** One field, or several that are dropped together as one block. */
  fields: SetupModuleFieldDef[];
  /**
   * Already part of the module's default form (e.g. User -> Position): always
   * shown as Added and never draggable from the library. Opt-in per entry.
   */
  defaultAdded?: boolean;
}

export interface SetupModuleFieldGroup {
  id: string;
  heading: string;
  entries: SetupModuleFieldEntry[];
}

/**
 * Drag data for a multi-field block (e.g. First name + Last name).
 * Fields are laid out two per row (1/2 + 1/2) by the setup canvas.
 */
export interface SetupModuleBlockDragData {
  setupModuleBlockKey: string;
  blockRows: Array<Array<Omit<FormField, 'id'>>>;
}

export function isSetupModuleBlockDragData(
  data: unknown,
): data is SetupModuleBlockDragData {
  return (
    !!data &&
    typeof data === 'object' &&
    typeof (data as SetupModuleBlockDragData).setupModuleBlockKey === 'string' &&
    Array.isArray((data as SetupModuleBlockDragData).blockRows)
  );
}

/** Static choice options in the same shape FIELD_TEMPLATES uses. */
export function moduleChoiceOptions(labels: string[]): FormField['options'] {
  return labels.map((label) => {
    const id = createOptionId();
    return { id, label, value: id };
  });
}

export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Build the palette template for one module field from the existing
 * FIELD_TEMPLATES entry of its type. Deep-cloned on every call so option ids
 * and arrays are never shared between dropped fields.
 */
export function buildSetupModuleFieldTemplate(
  def: SetupModuleFieldDef,
): Omit<FormField, 'id'> {
  const base = FIELD_TEMPLATES.find((template) => template.type === def.type);
  if (!base) {
    throw new Error(`Unknown field type for module field: ${def.type}`);
  }
  const template: Omit<FormField, 'id'> = {
    ...JSON.parse(JSON.stringify(base)),
    ...(def.config ? JSON.parse(JSON.stringify(def.config)) : {}),
    type: def.type,
    label: def.label,
  };
  if (template.type === 'range' && template.rangeType) {
    // Same reset the Field Settings "Range type" control applies.
    resetRangeTypeSpecificConfig(template, template.rangeType);
  }
  if (
    template.type === 'select' ||
    template.type === 'radio' ||
    template.type === 'checkbox'
  ) {
    if (
      template.optionSource?.type === 'dynamic' ||
      template.optionSource?.type === 'api'
    ) {
      // API / Dynamic Options load at runtime; do not seed static choices.
      template.options = [];
    } else {
      // Fresh option ids per drop (labels from config, else the type default).
      const labels = (template.options || []).map((option) =>
        typeof option === 'object' ? option.label : String(option),
      );
      template.options = moduleChoiceOptions(
        labels.length ? labels : ['Option 1', 'Option 2'],
      );
    }
  }
  return template;
}

/** Drag data for a palette entry: a field template, or a block of templates. */
export function buildSetupModuleEntryDragData(
  entry: SetupModuleFieldEntry,
): Omit<FormField, 'id'> | SetupModuleBlockDragData {
  if (entry.fields.length === 1) {
    return buildSetupModuleFieldTemplate(entry.fields[0]);
  }
  const templates = entry.fields.map(buildSetupModuleFieldTemplate);
  const blockRows: Array<Array<Omit<FormField, 'id'>>> = [];
  for (let index = 0; index < templates.length; index += 2) {
    blockRows.push(templates.slice(index, index + 2));
  }
  return { setupModuleBlockKey: entry.key, blockRows };
}

/**
 * "Added" when the builder already has a field whose label (normalized the
 * same way field names are) matches one of the entry's predefined labels,
 * or whose fieldKey / systemMappingKey equals the entry key.
 */
export function isSetupModuleEntryAdded(
  entry: SetupModuleFieldEntry,
  schema: Array<Pick<FormField, 'label'> & Partial<FormField>>,
): boolean {
  if (entry.defaultAdded) {
    return true;
  }
  const names = new Set(entry.fields.map((field) => toFieldName(field.label)));
  return schema.some(
    (field) =>
      names.has(toFieldName(field.label)) ||
      field.fieldKey === entry.key ||
      field.systemMappingKey === entry.key,
  );
}

export function countSetupModuleEntries(groups: SetupModuleFieldGroup[]): number {
  return groups.reduce((total, group) => total + group.entries.length, 0);
}
