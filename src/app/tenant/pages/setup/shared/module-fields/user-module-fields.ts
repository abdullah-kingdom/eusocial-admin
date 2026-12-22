import { SetupModuleFieldGroup } from './setup-module-fields.model';

/** Setup → Users: predefined Module Fields (client Figma, User Form Builder). */
export const USER_MODULE_FIELD_GROUPS: SetupModuleFieldGroup[] = [
  {
    id: 'basic-info',
    heading: 'Basic info',
    entries: [
      {
        key: 'name',
        label: 'Name',
        icon: 'user',
        fields: [
          { type: 'text', label: 'First name' },
          { type: 'text', label: 'Last name' },
        ],
      },
      { key: 'email', label: 'Email address', icon: 'mail', fields: [{ type: 'email', label: 'Email address' }] },
      {
        key: 'phone_number',
        label: 'Phone number',
        icon: 'phone',
        fields: [
          {
            type: 'number',
            label: 'Phone number',
            config: { fieldKey: 'phone_number' },
          },
        ],
      },
      {
        key: 'address',
        label: 'Address',
        icon: 'pin',
        fields: [
          { type: 'text', label: 'Address' },
          {
            type: 'select',
            label: 'Country',
            config: {
              optionSource: {
                type: 'dynamic',
                endpoint: 'countries',
                response: {
                  labelKey: 'name',
                  valueKey: 'id',
                  dataPath: 'data',
                },
              },
              options: [],
            },
          },
          {
            type: 'select',
            label: 'State',
            config: {
              optionSource: {
                type: 'dynamic',
                endpoint: 'states',
                response: {
                  labelKey: 'name',
                  valueKey: 'id',
                  dataPath: 'data',
                },
              },
              options: [],
            },
          },
          {
            type: 'select',
            label: 'City',
            config: {
              optionSource: {
                type: 'dynamic',
                endpoint: 'cities',
                response: {
                  labelKey: 'name',
                  valueKey: 'id',
                  dataPath: 'data',
                },
              },
              options: [],
            },
          },
        ],
      },
    ],
  },
  {
    id: 'account-security',
    heading: 'Account & security',
    entries: [
      {
        key: 'username_password',
        label: 'Username / Password',
        icon: 'lock',
        fields: [
          { type: 'text', label: 'Username' },
          { type: 'text', label: 'Password' },
        ],
      },
      { key: 'mfa_preferences', label: 'MFA / 2FA preferences', icon: 'shield', fields: [{ type: 'radio', label: 'MFA / 2FA preferences' }] },
    ],
  },
  {
    id: 'job-skills',
    heading: 'Job & skills',
    entries: [
      {
        key: 'position',
        label: 'Position',
        icon: 'briefcase',
        fields: [{ type: 'select', label: 'Position' }],
        // Position is already part of the default User form.
        defaultAdded: true,
      },
      { key: 'department', label: 'Department / Team', icon: 'users', fields: [{ type: 'select', label: 'Department / Team' }] },
      {
        key: 'manager',
        label: 'Manager / Report to',
        icon: 'user-check',
        fields: [
          {
            type: 'select',
            label: 'Manager / Report to',
            config: {
              optionSource: {
                type: 'dynamic',
                endpoint: 'users',
                response: {
                  labelKey: 'name',
                  valueKey: 'id',
                  dataPath: 'data',
                },
              },
              options: [],
            },
          },
        ],
      },
    ],
  },
  {
    id: 'availability',
    heading: 'Availability',
    entries: [
      {
        key: 'working_hours',
        label: 'Working hours',
        icon: 'clock',
        fields: [
          {
            type: 'range',
            label: 'Working hours',
            // Same 12h Time UI as Form Template Time fields (HH : MM | AM/PM).
            config: { rangeType: 'time', timeFormat: '12' },
          },
        ],
      },
      {
        key: 'time_off',
        label: 'Time-off / blackout dates',
        icon: 'calendar',
        fields: [{ type: 'range', label: 'Time-off / blackout dates', config: { rangeType: 'date' } }],
      },
      {
        key: 'time_zone',
        label: 'Time zone',
        icon: 'globe',
        fields: [
          {
            type: 'select',
            label: 'Time zone',
            config: {
              optionSource: {
                type: 'dynamic',
                endpoint: 'timezones',
                response: {
                  labelKey: 'label',
                  valueKey: 'name',
                  dataPath: 'data',
                },
              },
              // optionSource: {
              //   type: 'api',
              //   endpoint: 'timezones',
              //   response: {
              //     labelKey: 'label',
              //     valueKey: 'name',
              //     dataPath: 'data',
              //   },
              // },
              options: [],
            },
          },
        ],
      },
    ],
  },
  {
    id: 'preferences',
    heading: 'Preferences',
    entries: [
      { key: 'language', label: 'Language', icon: 'language', fields: [{ type: 'select', label: 'Language' }] },
      {
        key: 'notification_preference',
        label: 'Notification preference',
        icon: 'bell',
        fields: [
          {
            type: 'checkbox',
            label: 'Notification preference',
            config: {
              options: [
                { label: 'Email', value: 'Email' },
                { label: 'SMS', value: 'SMS' },
              ],
            },
          },
        ],
      },
    ],
  },
  {
    id: 'integrations',
    heading: 'Integrations',
    entries: [
      { key: 'calendar', label: 'Calendar', icon: 'calendar', fields: [{ type: 'date', label: 'Calendar' }] },
    ],
  },
];
