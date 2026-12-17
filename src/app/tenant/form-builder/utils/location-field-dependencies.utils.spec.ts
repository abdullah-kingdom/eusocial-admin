import { FormField } from '../models/form-field.model';
import {
  clearLocationCatalogOptionsInSchema,
  clearLocationFieldCatalogOptions,
  getFieldLocationKind,
  isLazyLocationCatalogKind,
  resolveBuilderLocationKind,
} from './location-field-dependencies.utils';

function selectField(
  endpoint: string,
  options: FormField['options'] = [{ label: 'A', value: 1 }],
): FormField {
  return {
    id: `fld_${endpoint}`,
    type: 'select',
    fieldTypeName: 'select',
    label: endpoint,
    name: endpoint,
    required: false,
    isShow: true,
    isReadonly: false,
    isEditable: true,
    options,
    optionSource: {
      type: 'dynamic',
      endpoint,
      response: { labelKey: 'name', valueKey: 'id', dataPath: 'data' },
    },
  } as FormField;
}

describe('location-field-dependencies catalog helpers', () => {
  it('detects location kinds and lazy catalogs', () => {
    expect(resolveBuilderLocationKind('states')).toBe('states');
    expect(isLazyLocationCatalogKind('states')).toBe(true);
    expect(isLazyLocationCatalogKind('cities')).toBe(true);
    expect(isLazyLocationCatalogKind('countries')).toBe(false);
    expect(getFieldLocationKind(selectField('cities'))).toBe('cities');
  });

  it('clears baked location options but keeps optionSource', () => {
    const field = selectField('cities', [
      { label: 'City 1', value: 1 },
      { label: 'City 2', value: 2 },
    ]);
    const cleared = clearLocationFieldCatalogOptions(field);

    expect(cleared.options).toEqual([]);
    expect(cleared.optionSource?.endpoint).toBe('cities');
    expect(cleared.optionSource?.response?.labelKey).toBe('name');
  });

  it('does not alter non-location dynamic selects', () => {
    const field = selectField('vendors', [{ label: 'V', value: 9 }]);
    expect(clearLocationFieldCatalogOptions(field)).toBe(field);
  });

  it('strips location catalogs across a schema', () => {
    const schema = [
      selectField('countries'),
      selectField('vendors'),
      selectField('states'),
    ];
    const next = clearLocationCatalogOptionsInSchema(schema);

    expect(next[0].options).toEqual([]);
    expect(next[1].options?.length).toBe(1);
    expect(next[2].options).toEqual([]);
  });
});
