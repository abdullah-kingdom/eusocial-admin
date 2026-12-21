import {
  composePhoneFieldValue,
  isLegacyPhoneFieldValue,
  parsePhoneFieldValue,
  sanitizePhoneNationalInput,
} from './phone-field.utils';

describe('phone-field.utils', () => {
  it('parses an international value into country and national number', () => {
    const parsed = parsePhoneFieldValue('+44 7700900123');

    expect(parsed.country.iso).toBe('GB');
    expect(parsed.country.dialCode).toBe('44');
    expect(parsed.nationalNumber).toBe('7700900123');
    expect(parsed.hasExplicitCountry).toBeTrue();
  });

  it('restores a shared +1 code as the United States', () => {
    const parsed = parsePhoneFieldValue('+12025550147');

    expect(parsed.country.iso).toBe('US');
    expect(parsed.nationalNumber).toBe('2025550147');
  });

  it('keeps legacy numeric records intact and treats them as national numbers', () => {
    const parsed = parsePhoneFieldValue(7700900123);

    expect(parsed.nationalNumber).toBe('7700900123');
    expect(parsed.hasExplicitCountry).toBeFalse();
    expect(isLegacyPhoneFieldValue(7700900123)).toBeTrue();
  });

  it('composes a single payload string from dial code and national digits', () => {
    expect(composePhoneFieldValue('385', '91 234 5678')).toBe('+385 912345678');
    expect(composePhoneFieldValue('44', '')).toBeNull();
  });

  it('strips non-digits from national input', () => {
    expect(sanitizePhoneNationalInput('7700 900-123')).toBe('7700900123');
  });
});
