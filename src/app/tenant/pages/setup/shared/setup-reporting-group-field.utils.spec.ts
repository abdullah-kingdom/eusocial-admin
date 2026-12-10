import { DynamicField } from '../../../../interfaces/dynamic-field';
import {
  applySetupReportingGroupToPatchData,
  applySetupReportingGroupToPayload,
  findSetupReportingGroupField,
  formatSetupReportingGroupPayloadValue,
  hideSetupReportingGroupFieldInForm,
  parseSetupReportingGroupValue,
  readSetupReportingGroupFromRecord,
  setupReportingGroupPatchValue,
} from './setup-reporting-group-field.utils';

function reportingGroupField(
  overrides: Partial<DynamicField> = {},
): DynamicField {
  return {
    id: 'fld_reporting_group_items',
    name: 'reporting_group',
    label: 'Reporting Group',
    type: 'select',
    selectionType: 'single',
    options: [{ label: 'Dairy / Milk', value: '4' }],
    ...overrides,
  } as DynamicField;
}

describe('setup-reporting-group-field.utils', () => {
  it('finds and hides the Form Builder Reporting Group field without removing it', () => {
    const fields = [
      { id: 'name', name: 'name', label: 'Item Name', type: 'text' } as DynamicField,
      reportingGroupField(),
    ];

    expect(findSetupReportingGroupField(fields)?.id).toBe(
      'fld_reporting_group_items',
    );

    const hidden = hideSetupReportingGroupFieldInForm(fields);
    expect(hidden).toHaveSize(2);
    expect(hidden[1].isShow).toBeFalse();
    expect(hidden[1].id).toBe('fld_reporting_group_items');
    expect(fields[1].isShow).not.toBeFalse();
  });

  it('formats and parses Reporting Group values for the Form Builder field', () => {
    expect(formatSetupReportingGroupPayloadValue('4')).toEqual(['4']);
    expect(formatSetupReportingGroupPayloadValue(null)).toEqual([]);
    expect(parseSetupReportingGroupValue(['4'])).toBe('4');
    expect(parseSetupReportingGroupValue('4')).toBe('4');
    expect(parseSetupReportingGroupValue({ id: 4 })).toBe('4');
    expect(parseSetupReportingGroupValue([])).toBeNull();
  });

  it('reads saved Reporting Group from the Form Builder field before legacy keys', () => {
    const fields = [reportingGroupField()];

    expect(
      readSetupReportingGroupFromRecord(
        {
          fld_reporting_group_items: ['4'],
          reporting_category_id: '9',
          reporting_group_id: '9',
        },
        fields,
      ),
    ).toBe('4');

    expect(
      readSetupReportingGroupFromRecord(
        { reporting_category_id: '9' },
        fields,
      ),
    ).toBe('9');
  });

  it('writes the Form Builder Reporting Group key on submit and drops duplicates', () => {
    const fields = [reportingGroupField()];
    const payload = applySetupReportingGroupToPayload(
      {
        fld_1788885525561_sqwjfm5: 'Milk',
        reporting_group: '4',
        reporting_category_id: '4',
        reporting_group_id: '4',
      },
      fields,
      '4',
    );

    expect(payload).toEqual({
      fld_1788885525561_sqwjfm5: 'Milk',
      fld_reporting_group_items: ['4'],
    });
    expect(
      Object.prototype.hasOwnProperty.call(payload, 'reporting_category_id'),
    ).toBeFalse();
    expect(
      Object.prototype.hasOwnProperty.call(payload, 'reporting_group_id'),
    ).toBeFalse();
  });

  it('patches edit forms with the Form Builder Reporting Group control value', () => {
    const fields = [reportingGroupField()];
    const patch = applySetupReportingGroupToPatchData(
      { name: 'Milk' },
      fields,
      { fld_reporting_group_items: ['4'], reporting_category_id: '9' },
    );

    expect(patch).toEqual({
      name: 'Milk',
      reporting_group: '4',
    });
  });

  it('builds a patch value for syncing the header selection into the form', () => {
    expect(setupReportingGroupPatchValue([reportingGroupField()], '4')).toEqual({
      reporting_group: '4',
    });
    expect(setupReportingGroupPatchValue([reportingGroupField()], null)).toEqual({
      reporting_group: '',
    });
  });
});
