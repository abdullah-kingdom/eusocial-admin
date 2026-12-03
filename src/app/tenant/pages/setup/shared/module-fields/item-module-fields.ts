import { SetupModuleFieldGroup } from './setup-module-fields.model';

/** Setup → Items: predefined Module Fields (client Figma, Item Form Builder). */
export const ITEM_MODULE_FIELD_GROUPS: SetupModuleFieldGroup[] = [
  {
    id: 'general-sizing',
    heading: 'General & sizing',
    entries: [
      { key: 'item_name', label: 'Item name', icon: 'box', fields: [{ type: 'text', label: 'Item name' }] },
      { key: 'item_number', label: 'Item #', icon: 'hash', fields: [{ type: 'text', label: 'Item #' }] },
      { key: 'category', label: 'Category', icon: 'tag', fields: [{ type: 'select', label: 'Category' }] },
      { key: 'image', label: 'Image', icon: 'image', fields: [{ type: 'image', label: 'Image' }] },
      { key: 'size', label: 'Size', icon: 'ruler', fields: [{ type: 'length', label: 'Size' }] },
      {
        key: 'pack_size_uom',
        label: 'Pack size / UOM',
        icon: 'box',
        fields: [
          { type: 'number', label: 'Pack size' },
          { type: 'select', label: 'Unit of measure' },
        ],
      },
    ],
  },
  {
    id: 'pricing-vendors',
    heading: 'Pricing & vendors',
    entries: [
      {
        key: 'vendor',
        label: 'Vendor',
        icon: 'truck',
        fields: [
          {
            type: 'select',
            label: 'Vendor',
            // Same Dynamic Options path as other module selects (e.g. Manager).
            // Empty options means every vendor record — All Vendors.
            config: {
              optionSource: {
                type: 'dynamic',
                endpoint: 'vendors',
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
      { key: 'cost', label: 'Cost', icon: 'money', fields: [{ type: 'price', label: 'Cost' }] },
    ],
  },
  {
    id: 'inventory-par',
    heading: 'Inventory & par',
    entries: [
      { key: 'par_level', label: 'Par level', icon: 'gauge', fields: [{ type: 'number', label: 'Par level' }] },
      { key: 'reorder_point', label: 'Reorder point', icon: 'alert', fields: [{ type: 'number', label: 'Reorder point' }] },
      { key: 'storage_location', label: 'Storage location', icon: 'warehouse', fields: [{ type: 'select', label: 'Storage location' }] },
    ],
  },
  {
    id: 'notes-specs',
    heading: 'Notes & specs',
    entries: [
      { key: 'special_handling', label: 'Special handling', icon: 'list', fields: [{ type: 'textarea', label: 'Special handling' }] },
      {
        key: 'compliance_allergen_tags',
        label: 'Compliance / allergen tags',
        icon: 'shield-check',
        fields: [{ type: 'checkbox', label: 'Compliance / allergen tags' }],
      },
    ],
  },
];
