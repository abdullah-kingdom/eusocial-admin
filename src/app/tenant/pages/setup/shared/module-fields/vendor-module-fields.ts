import { SetupModuleFieldGroup, WEEKDAY_LABELS } from './setup-module-fields.model';

const weekdayOptions = WEEKDAY_LABELS.map((label) => ({ label, value: label }));

/** Setup → Vendors: predefined Module Fields (client Figma, Vendor Form Builder). */
export const VENDOR_MODULE_FIELD_GROUPS: SetupModuleFieldGroup[] = [
  {
    id: 'basic-info',
    heading: 'Basic info',
    entries: [
      { key: 'vendor_name', label: 'Vendor name', icon: 'id-card', fields: [{ type: 'text', label: 'Vendor name' }] },
      {
        key: 'phone',
        label: 'Phone',
        icon: 'phone',
        fields: [
          {
            type: 'number',
            label: 'Phone',
            config: { fieldKey: 'phone' },
          },
        ],
      },
      { key: 'email', label: 'Email', icon: 'mail', fields: [{ type: 'email', label: 'Email' }] },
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
      { key: 'tax_id', label: 'Tax ID', icon: 'id-card', fields: [{ type: 'text', label: 'Tax ID' }] },
    ],
  },
  {
    id: 'contacts',
    heading: 'Contacts',
    entries: [
      { key: 'contact_name', label: 'Contact name', icon: 'user', fields: [{ type: 'text', label: 'Contact name' }] },
      {
        key: 'department',
        label: 'Department',
        icon: 'users',
        fields: [
          {
            type: 'select',
            label: 'Department',
            config: {
              optionSource: {
                type: 'dynamic',
                endpoint: 'departments',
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
    id: 'order-delivery',
    heading: 'Order & delivery',
    entries: [
      {
        key: 'delivery_deadline',
        label: 'Delivery deadline',
        icon: 'calendar',
        fields: [{ type: 'radio', label: 'Delivery deadline', config: { options: weekdayOptions } }],
      },
      {
        key: 'delivery_days',
        label: 'Delivery days',
        icon: 'calendar',
        fields: [{ type: 'checkbox', label: 'Delivery days', config: { options: weekdayOptions } }],
      },
      {
        key: 'ordering_method',
        label: 'Ordering method',
        icon: 'send',
        fields: [
          {
            type: 'select',
            label: 'Ordering method',
            config: {
              selectionType: 'multi',
              options: [
                { label: 'Phone Call', value: 'Phone Call' },
                { label: 'Online Portal', value: 'Online Portal' },
                { label: 'Email', value: 'Email' },
              ],
            },
          },
        ],
      },
      { key: 'minimum_order', label: 'Minimum order', icon: 'money', fields: [{ type: 'price', label: 'Minimum order' }] },
      { key: 'lead_times', label: 'Lead times', icon: 'clock', fields: [{ type: 'text', label: 'Lead times' }] },
      { key: 'shipping_rules', label: 'Shipping rules', icon: 'truck', fields: [{ type: 'textarea', label: 'Shipping rules' }] },
    ],
  },
  {
    id: 'billing-compliance',
    heading: 'Billing & compliance',
    entries: [
      {
        key: 'payment_terms',
        label: 'Payment terms',
        icon: 'money',
        fields: [
          {
            type: 'select',
            label: 'Payment terms',
            config: {
              options: [
                { label: 'Due on Receipt', value: 'Due on Receipt' },
                { label: 'COD (Cash on Delivery)', value: 'COD (Cash on Delivery)' },
                { label: 'Advance Payment', value: 'Advance Payment' },
              ],
            },
          },
        ],
      },
      { key: 'instructions', label: 'Instructions', icon: 'list', fields: [{ type: 'textarea', label: 'Instructions' }] },
    ],
  },
  {
    id: 'documents',
    heading: 'Documents',
    entries: [
      { key: 'contracts', label: 'Contracts', icon: 'file', fields: [{ type: 'image', label: 'Contracts' }] },
      { key: 'w9s', label: 'W-9s', icon: 'file', fields: [{ type: 'image', label: 'W-9s' }] },
      { key: 'price_lists', label: 'Price lists', icon: 'file', fields: [{ type: 'image', label: 'Price lists' }] },
    ],
  },
];
