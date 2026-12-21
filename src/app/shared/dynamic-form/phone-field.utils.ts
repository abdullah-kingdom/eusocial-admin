import {
  DEFAULT_PHONE_COUNTRY_ISO,
  findPhoneCountryByDialPrefix,
  getPhoneCountryByIso,
  PhoneCountry,
} from './phone-field.countries';

export interface ParsedPhoneFieldValue {
  country: PhoneCountry;
  nationalNumber: string;
  /** True when the stored value included an explicit international prefix. */
  hasExplicitCountry: boolean;
}

/** Digits only, used for the national number portion. */
export function sanitizePhoneNationalInput(value: string): string {
  return String(value ?? '').replace(/\D/g, '');
}

/**
 * Parse a stored Setup phone value.
 * Existing records may be a number or a plain digit string with no country code.
 */
export function parsePhoneFieldValue(value: unknown): ParsedPhoneFieldValue {
  const fallback = getPhoneCountryByIso(DEFAULT_PHONE_COUNTRY_ISO);

  if (value == null || value === '') {
    return { country: fallback, nationalNumber: '', hasExplicitCountry: false };
  }

  const raw = String(value).trim();
  const digits = raw.replace(/\D/g, '');
  const international = raw.startsWith('+') || raw.startsWith('00');

  if (international && digits) {
    const internationalDigits = raw.startsWith('00') ? digits.replace(/^00/, '') : digits;
    const country = findPhoneCountryByDialPrefix(internationalDigits);
    if (country) {
      return {
        country,
        nationalNumber: internationalDigits.slice(country.dialCode.length),
        hasExplicitCountry: true,
      };
    }
  }

  return {
    country: fallback,
    nationalNumber: digits,
    hasExplicitCountry: false,
  };
}

/**
 * Compose the single stored value used by existing Setup form payloads.
 * Empty national numbers stay empty so required validation still works.
 */
export function composePhoneFieldValue(
  dialCode: string,
  nationalNumber: string,
): string | null {
  const digits = sanitizePhoneNationalInput(nationalNumber);
  if (!digits) {
    return null;
  }

  const code = String(dialCode ?? '').replace(/\D/g, '');
  return code ? `+${code} ${digits}` : digits;
}

export function isLegacyPhoneFieldValue(value: unknown): boolean {
  if (value == null || value === '') {
    return false;
  }

  return !parsePhoneFieldValue(value).hasExplicitCountry;
}
