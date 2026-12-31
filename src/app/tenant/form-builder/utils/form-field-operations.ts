import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { FormField } from '../models/form-field.model';
import {
  collectFieldConditionSourceFieldIds,
  pruneConditionalLogicForDeletedFields,
  serializeConditionalLogic,
} from '../../../shared/conditional-logic';
import {
  buildPlaceholderFromLabel,
  cloneOptionSource,
  createFieldFromTemplate,
  generateFieldId,
  normalizeFieldOrder,
  sanitizeField,
  supportsPlaceholderAutoGeneration,
} from './form-field.factory';

export function buildUniqueFieldName(
  baseName: string,
  schema: FormField[]
): string {
  const normalizedBase = baseName.trim() || 'field';
  const existingNames = new Set(
    schema
      .map(field => String(field.name || '').trim().toLowerCase())
      .filter(Boolean)
  );

  if (!existingNames.has(normalizedBase.toLowerCase())) {
    return normalizedBase;
  }

  let suffix = 2;
  let candidate = `${normalizedBase}_${suffix}`;

  while (existingNames.has(candidate.toLowerCase())) {
    suffix += 1;
    candidate = `${normalizedBase}_${suffix}`;
  }

  return candidate;
}

export function applyCanvasDrop(
  event: CdkDragDrop<FormField[]>,
  schema: FormField[]
): { schema: FormField[]; insertedField?: FormField } {
  if (event.previousContainer === event.container) {
    const reordered = [...schema];
    moveItemInArray(reordered, event.previousIndex, event.currentIndex);
    return { schema: normalizeFieldOrder(reordered) };
  }

  const template = event.item.data as Partial<FormField>;
  const field = createFieldFromTemplate(template);

  if (supportsPlaceholderAutoGeneration(field.type)) {
    field.placeholder = buildPlaceholderFromLabel(field.label);
  }

  const updated = [...schema];
  const insertIndex = Math.min(
    Math.max(event.currentIndex, 0),
    updated.length
  );

  updated.splice(insertIndex, 0, field);
  return {
    schema: normalizeFieldOrder(updated),
    insertedField: field,
  };
}

export function duplicateFormField(
  field: FormField,
  schema: FormField[]
): { schema: FormField[]; duplicate: FormField | null } {
  const index = schema.findIndex(item => item.id === field.id);
  if (index === -1) {
    return { schema, duplicate: null };
  }

  const duplicateLabel = `${field.label} Copy`;

  const clone = createFieldFromTemplate({
    ...field,
    id: generateFieldId(),
    label: duplicateLabel,
    name: undefined,
    options: (field.options || []).map(option =>
      typeof option === 'string' || typeof option === 'number'
        ? option
        : { ...option }
    ),
    optionSource: cloneOptionSource(field.optionSource),
    condition: serializeConditionalLogic(field.condition),
    validations: field.validations ? { ...field.validations } : {},
    referenceImages: (field.referenceImages || []).map(image => ({ ...image })),
  });
  // A duplicate is a new custom field: its name is its new unique id, even
  // when the source is a reserved Setup system field.
  clone.name = clone.id;

  return {
    schema: normalizeFieldOrder([
      ...schema.slice(0, index + 1),
      clone,
      ...schema.slice(index + 1),
    ]),
    duplicate: clone,
  };
}

export function removeFormField(
  field: FormField,
  schema: FormField[]
): FormField[] {
  const deleteIndex = schema.findIndex(item => item === field);
  const fallbackIndex = schema.findIndex(item => item.id === field.id);
  const targetIndex = deleteIndex >= 0 ? deleteIndex : fallbackIndex;

  if (targetIndex === -1) {
    return schema;
  }

  return clearStaleConditionalLogic(
    normalizeFieldOrder([
      ...schema.slice(0, targetIndex),
      ...schema.slice(targetIndex + 1),
    ]),
    [field.id]
  );
}

/** Whether a field may be selected/removed during bulk delete. */
export function isFormFieldBulkDeletable(field: FormField): boolean {
  return field?.isEditable !== false;
}

/**
 * Remove multiple fields by id in one pass. Preserves remaining field
 * identities and relative order; only normalizes `order` indexes.
 */
export function removeFormFields(
  fieldIds: Iterable<string>,
  schema: FormField[]
): FormField[] {
  const ids = fieldIds instanceof Set ? fieldIds : new Set(fieldIds);

  if (ids.size === 0) {
    return schema;
  }

  const next = schema.filter(field => !ids.has(field.id));

  if (next.length === schema.length) {
    return schema;
  }

  return clearStaleConditionalLogic(normalizeFieldOrder(next), ids);
}

export function clearStaleConditionalLogic(
  schema: FormField[],
  deletedIds: Iterable<string>
): FormField[] {
  const ids = deletedIds instanceof Set ? deletedIds : new Set(deletedIds);
  if (!ids.size) {
    return schema;
  }

  let changed = false;
  const next = schema.map(field => {
    const referenced = collectFieldConditionSourceFieldIds(field.condition);
    if (!referenced.some(id => ids.has(id))) {
      return field;
    }

    changed = true;
    return {
      ...field,
      condition: pruneConditionalLogicForDeletedFields(field.condition, ids),
    };
  });

  return changed ? next : schema;
}

export function updateFormField(
  updated: FormField,
  schema: FormField[]
): FormField[] {
  const index = schema.findIndex(field => field.id === updated.id);

  if (index === -1) {
    return schema;
  }

  const normalizedField = sanitizeField({
    ...updated,
    isShow: updated.isShow !== false,
    isReadonly: updated.isReadonly === true,
    options: [...(updated.options || [])],
    optionSource: updated.optionSource
      ? { ...updated.optionSource }
      : undefined,
    condition: serializeConditionalLogic(updated.condition),
  });

  return normalizeFieldOrder(
    schema.map((field, fieldIndex) =>
      fieldIndex === index ? normalizedField : field
    )
  );
}

export function findFormField(
  schema: FormField[],
  fieldId: string | null
): FormField | null {
  if (!fieldId) {
    return null;
  }

  return schema.find(field => field.id === fieldId) || null;
}

export function getHiddenFormFields(schema: FormField[]): FormField[] {
  return schema.filter(field => field.isShow === false);
}
