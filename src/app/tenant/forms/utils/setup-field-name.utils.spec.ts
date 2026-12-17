import { FormField } from '../../form-builder/models/form-field.model';
import {
  resolveSetupFieldName,
  updateFieldInSetupSections,
  type SetupFormSection,
} from './setup-form-layout.utils';

function field(partial: Partial<FormField> & Pick<FormField, 'id' | 'label' | 'name'>): FormField {
  return {
    type: 'select',
    fieldTypeName: 'select',
    required: false,
    isShow: true,
    isReadonly: false,
    isEditable: true,
    options: [],
    ...partial,
  } as FormField;
}

describe('Setup field name uniqueness', () => {
  it('keeps existing unique name when only Dynamic Options change', () => {
    const previous = field({ id: 'a', label: 'Item', name: 'item' });
    const updated = field({
      id: 'a',
      label: 'Item',
      name: 'item',
      optionSource: { type: 'dynamic', endpoint: 'items' },
    });

    expect(resolveSetupFieldName(updated, previous, [])).toBe('item');
  });

  it('syncs name from label when the label changes', () => {
    const previous = field({ id: 'a', label: 'Select Field', name: 'select_field' });
    const updated = field({ id: 'a', label: 'Item', name: 'select_field' });

    expect(resolveSetupFieldName(updated, previous, [])).toBe('item');
  });

  it('uniquifies colliding names using the label base', () => {
    const previous = field({ id: 'b', label: 'Select Field', name: 'select_field' });
    const updated = field({ id: 'b', label: 'Vendor', name: 'select_field' });
    const siblings = [field({ id: 'a', label: 'Item', name: 'select_field' })];

    expect(resolveSetupFieldName(updated, previous, siblings)).toBe('vendor');
  });

  it('suffixes when two fields share the same label', () => {
    const previous = field({ id: 'b', label: 'Select Field', name: 'select_field_2' });
    const updated = field({ id: 'b', label: 'Vendor', name: 'select_field_2' });
    const siblings = [field({ id: 'a', label: 'Vendor', name: 'vendor' })];

    expect(resolveSetupFieldName(updated, previous, siblings)).toBe('vendor_2');
  });

  it('updateFieldInSetupSections writes unique label-based names', () => {
    const sections: SetupFormSection[] = [
      {
        id: 's1',
        name: 'Section',
        rows: [
          {
            id: 'r1',
            fields: [
              field({ id: 'a', label: 'Select Field', name: 'select_field' }),
              field({ id: 'b', label: 'Select Field', name: 'select_field' }),
            ],
          },
        ],
      },
    ];

    const next = updateFieldInSetupSections(
      sections,
      field({ id: 'a', label: 'Item', name: 'select_field' }),
    );
    const next2 = updateFieldInSetupSections(
      next,
      field({ id: 'b', label: 'Vendor', name: 'select_field' }),
    );

    const names = next2[0].rows[0].fields.map((f) => f.name);
    expect(names).toEqual(['item', 'vendor']);
  });
});
