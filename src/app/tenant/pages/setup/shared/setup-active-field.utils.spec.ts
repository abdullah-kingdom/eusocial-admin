import { DynamicField } from '../../../../interfaces/dynamic-field';
import {
  adaptSetupActiveListingFilters,
  applySetupActiveToPayload,
  applySetupActiveToPatchData,
  findSetupActiveField,
  formatSetupActiveValue,
  hideSetupActiveFieldInForm,
  isSetupActiveCellValue,
  parseSetupActiveValue,
  readSetupActiveFromRecord,
  setupActivePatchValue,
} from './setup-active-field.utils';

function activeField(overrides: Partial<DynamicField> = {}): DynamicField {
  return {
    id: 'fld_is_active_items',
    name: 'active',
    label: 'Active',
    type: 'radio',
    options: [
      { label: 'Yes', value: 'true' },
      { label: 'No', value: 'false' },
    ],
    ...overrides,
  } as DynamicField;
}

describe('setup-active-field.utils', () => {
  it('finds and hides the Form Builder Active field without removing it', () => {
    const fields = [
      { id: 'name', name: 'name', label: 'Item Name', type: 'text' } as DynamicField,
      activeField(),
    ];

    expect(findSetupActiveField(fields)?.id).toBe('fld_is_active_items');

    const hidden = hideSetupActiveFieldInForm(fields);
    expect(hidden).toHaveSize(2);
    expect(hidden[1].isShow).toBeFalse();
    expect(hidden[1].id).toBe('fld_is_active_items');
    expect(fields[1].isShow).not.toBeFalse();
  });

  it('formats and parses Active values for the Form Builder field', () => {
    expect(formatSetupActiveValue(true)).toBe('true');
    expect(formatSetupActiveValue(false)).toBe('false');
    expect(parseSetupActiveValue('true')).toBeTrue();
    expect(parseSetupActiveValue('false')).toBeFalse();
    expect(parseSetupActiveValue('Yes')).toBeTrue();
    expect(parseSetupActiveValue('No')).toBeFalse();
    expect(parseSetupActiveValue(true)).toBeTrue();
  });

  it('reads saved Active from the Form Builder field key before legacy is_active', () => {
    const fields = [activeField()];

    expect(
      readSetupActiveFromRecord(
        { fld_is_active_items: 'false', is_active: true },
        fields,
      ),
    ).toBeFalse();

    expect(
      readSetupActiveFromRecord({ is_active: true }, fields),
    ).toBeTrue();
  });

  it('writes the Form Builder Active key on submit and drops is_active', () => {
    const fields = [activeField()];
    const payload = applySetupActiveToPayload(
      {
        fld_1788885525561_sqwjfm5: 'Mollie Horne',
        active: 'true',
        is_active: true,
        fld_reporting_group_items: ['4'],
      },
      fields,
      false,
    );

    expect(payload).toEqual({
      fld_1788885525561_sqwjfm5: 'Mollie Horne',
      fld_is_active_items: 'false',
      fld_reporting_group_items: ['4'],
    });
    expect(Object.prototype.hasOwnProperty.call(payload, 'is_active')).toBeFalse();
  });

  it('patches edit forms with the Form Builder Active string value', () => {
    const fields = [activeField()];
    const patch = applySetupActiveToPatchData(
      { name: 'Milk' },
      fields,
      { fld_is_active_items: 'true', is_active: false },
    );

    expect(patch).toEqual({
      name: 'Milk',
      active: 'true',
    });
    expect(setupActivePatchValue(fields, false)).toEqual({ active: 'false' });
  });

  it('adapts the Active listing filter into an All statuses select', () => {
    const adapted = adaptSetupActiveListingFilters([
      {
        key: 'active',
        label: 'Active',
        type: 'radio',
        options: [
          { value: '', name: 'All' },
          { value: 'true', name: 'Yes' },
          { value: 'false', name: 'No' },
        ],
      },
    ]);

    expect(adapted[0].type).toBe('select');
    expect(adapted[0].placeholder).toBe('All statuses');
    expect(adapted[0].standaloneSelect).toBeTrue();
    expect(adapted[0].options).toEqual([
      { id: 'true', name: 'Active', value: 'true' },
      { id: 'false', name: 'Inactive', value: 'false' },
    ]);
  });

  it('resolves Active cell values from the record field', () => {
    const field = activeField();
    expect(isSetupActiveCellValue({ active: 'true' }, field)).toBeTrue();
    expect(isSetupActiveCellValue({ active: 'false' }, field)).toBeFalse();
    expect(isSetupActiveCellValue({ is_active: true }, field)).toBeTrue();
  });
});
