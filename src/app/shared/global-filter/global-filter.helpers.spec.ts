import {
  pruneFiltersByAllowedKeys,
} from '../dynamic-listing/dynamic-listing.helpers';
import { toggleCheckboxFilterValue } from './global-filter.helpers';

describe('checkbox listing filters', () => {
  const email = { id: 'opt_email', name: 'EMAIL', value: 'opt_email' };
  const sms = { id: 'opt_sms', name: 'SMS', value: 'opt_sms' };
  const fieldKey = 'notification_preference';

  it('keeps selected checkbox option ids', () => {
    const next = toggleCheckboxFilterValue({}, fieldKey, email, true);
    expect(next[fieldKey]).toEqual(['opt_email']);
  });

  it('removes the field key when the last checkbox option is unchecked', () => {
    const selected = toggleCheckboxFilterValue({}, fieldKey, email, true);
    const next = toggleCheckboxFilterValue(selected, fieldKey, email, false);

    expect(next[fieldKey]).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(next, fieldKey)).toBeFalse();
  });

  it('keeps remaining checkbox options after one is unchecked', () => {
    let filters = toggleCheckboxFilterValue({}, fieldKey, sms, true);
    filters = toggleCheckboxFilterValue(filters, fieldKey, email, true);
    const next = toggleCheckboxFilterValue(filters, fieldKey, email, false);

    expect(next[fieldKey]).toEqual(['opt_sms']);
  });

  it('drops empty checkbox arrays from listing query filters', () => {
    const pruned = pruneFiltersByAllowedKeys(
      {
        notification_preference: [],
        name: 'Ghazali',
        page: 1,
      },
      new Set(['notification_preference', 'name']),
    );

    expect(pruned).toEqual({ name: 'Ghazali' });
  });

  it('keeps non-empty checkbox arrays and other active filters', () => {
    const pruned = pruneFiltersByAllowedKeys(
      {
        notification_preference: ['opt_sms'],
        name: 'Ghazali',
      },
      new Set(['notification_preference', 'name']),
    );

    expect(pruned).toEqual({
      notification_preference: ['opt_sms'],
      name: 'Ghazali',
    });
  });
});
