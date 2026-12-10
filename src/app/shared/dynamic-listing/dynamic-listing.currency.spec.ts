import { DynamicField } from '../../interfaces/dynamic-field';
import { formatMeasurementDisplay } from '../dynamic-form/measurement-field.utils';
import { formatListingCellValue } from './dynamic-listing.helpers';

function priceField(unit = 'USD', unitMode: 'fixed' | 'selectable' = 'fixed'): DynamicField {
  return {
    id: 'price',
    name: 'price',
    label: 'Price',
    type: 'price',
    unit,
    unitMode,
  } as DynamicField;
}

describe('listing currency symbol position', () => {
  it('places every currency symbol before the amount when the listing asks for it', () => {
    const cases: Array<[string, number, string]> = [
      ['USD', 50, '$50'],
      ['EUR', 50, '€50'],
      ['GBP', 12.5, '£12.5'],
      ['INR', 99, '₹99'],
      ['JPY', 1000, '¥1000'],
      ['PKR', 50, 'Rs50'],
      ['AED', 50, 'AED50'],
      ['CAD', 50, 'CA$50'],
    ];

    for (const [unit, amount, expected] of cases) {
      expect(
        formatListingCellValue(
          { price: { value: amount, unit } },
          priceField(unit, 'selectable'),
          [],
          { currencyPrefix: true },
        ),
      ).toBe(expected);
    }
  });

  it('keeps decimals and a leading minus sign', () => {
    expect(
      formatMeasurementDisplay({ value: 47.25, unit: 'USD' }, 'price', {
        unit: 'USD',
        symbolPosition: 'prefix',
      }),
    ).toBe('$47.25');

    expect(
      formatMeasurementDisplay({ value: -50, unit: 'EUR' }, 'price', {
        unitMode: 'selectable',
        symbolPosition: 'prefix',
      }),
    ).toBe('-€50');
  });

  it('does not move non-currency units', () => {
    const size = {
      id: 'size',
      name: 'size',
      label: 'Size',
      type: 'length',
      unit: 'm',
    } as DynamicField;

    expect(
      formatListingCellValue({ size: { value: 11, unit: 'm' } }, size, [], {
        currencyPrefix: true,
      }),
    ).toBe('11 m');
  });

  it('leaves the default measurement display unchanged', () => {
    expect(formatMeasurementDisplay({ value: 50, unit: 'USD' }, 'price', { unit: 'USD' })).toBe(
      '50 $',
    );
  });
});
