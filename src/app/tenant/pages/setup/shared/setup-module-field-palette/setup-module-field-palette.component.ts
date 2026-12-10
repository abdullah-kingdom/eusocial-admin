import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
  SimpleChanges,
} from '@angular/core';
import { NgFor } from '@angular/common';
import { CdkDropList, DragDropModule } from '@angular/cdk/drag-drop';
import { FormField } from '../../../../form-builder/models/form-field.model';
import {
  buildSetupModuleEntryDragData,
  countSetupModuleEntries,
  isSetupModuleEntryAdded,
  SetupModuleBlockDragData,
  SetupModuleFieldEntry,
  SetupModuleFieldGroup,
  SetupModuleFieldIcon,
} from '../module-fields/setup-module-fields.model';

/**
 * "Module Fields" tab of the Setup User / Item / Vendor field library.
 * Uses the same palette drop-list id as the Custom Fields palette, so the
 * setup canvas treats these drags exactly like palette drags
 * (createFieldFromTemplate → new id, normal builder field).
 */
@Component({
  selector: 'app-setup-module-field-palette',
  standalone: true,
  imports: [NgFor, DragDropModule],
  templateUrl: './setup-module-field-palette.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetupModuleFieldPaletteComponent implements OnChanges {
  @Input({ required: true }) groups: SetupModuleFieldGroup[] = [];
  /** Current builder fields, for the "Added" state. */
  @Input() schema: FormField[] = [];
  @Input() dropListId = 'sidebarList';
  @Input() connectedDropLists: Array<CdkDropList<FormField[]> | string> = [];
  @Input() disabled = false;

  /** Drag data per entry key; rebuilt after each drag so every drop gets fresh option ids. */
  private dragData = new Map<string, Omit<FormField, 'id'> | SetupModuleBlockDragData>();
  private addedKeys = new Set<string>();

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['groups']) {
      this.dragData.clear();
      for (const group of this.groups) {
        for (const entry of group.entries) {
          this.dragData.set(entry.key, buildSetupModuleEntryDragData(entry));
        }
      }
    }
    if (changes['groups'] || changes['schema']) {
      this.addedKeys = new Set(
        this.groups
          .flatMap((group) => group.entries)
          .filter((entry) => isSetupModuleEntryAdded(entry, this.schema || []))
          .map((entry) => entry.key),
      );
    }
  }

  get totalCount(): number {
    return countSetupModuleEntries(this.groups);
  }

  isAdded(entry: SetupModuleFieldEntry): boolean {
    return this.addedKeys.has(entry.key);
  }

  entryDragData(entry: SetupModuleFieldEntry): unknown {
    return this.dragData.get(entry.key);
  }

  onDragEnded(entry: SetupModuleFieldEntry): void {
    this.dragData.set(entry.key, buildSetupModuleEntryDragData(entry));
  }

  iconPaths(icon: SetupModuleFieldIcon): string[] {
    return MODULE_FIELD_ICON_PATHS[icon] ?? MODULE_FIELD_ICON_PATHS.list;
  }
}

/** 24×24 outline icon paths (stroke = currentColor). Display only. */
const MODULE_FIELD_ICON_PATHS: Record<SetupModuleFieldIcon, string[]> = {
  user: ['M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0Z', 'M4.5 20.1a7.5 7.5 0 0 1 15 0'],
  mail: ['M3 6.75A1.75 1.75 0 0 1 4.75 5h14.5A1.75 1.75 0 0 1 21 6.75v10.5A1.75 1.75 0 0 1 19.25 19H4.75A1.75 1.75 0 0 1 3 17.25V6.75Z', 'm3.5 7 8.5 6 8.5-6'],
  phone: ['M2.25 6.75c0 8.28 6.72 15 15 15h2.25a2.25 2.25 0 0 0 2.25-2.25v-1.37a1.13 1.13 0 0 0-.85-1.09l-4.42-1.1a1.13 1.13 0 0 0-1.17.42l-.97 1.29a1.13 1.13 0 0 1-1.21.38 12.04 12.04 0 0 1-7.14-7.14 1.13 1.13 0 0 1 .38-1.21l1.29-.97a1.13 1.13 0 0 0 .42-1.17l-1.1-4.42A1.13 1.13 0 0 0 5.87 2.25H4.5A2.25 2.25 0 0 0 2.25 4.5v2.25Z'],
  pin: ['M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z', 'M19.5 10.5c0 7.14-7.5 11.25-7.5 11.25S4.5 17.64 4.5 10.5a7.5 7.5 0 1 1 15 0Z'],
  lock: ['M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75', 'M5.25 10.5h13.5a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5H5.25a1.5 1.5 0 0 1-1.5-1.5V12a1.5 1.5 0 0 1 1.5-1.5Z'],
  shield: ['M12 2.75 4.5 5.5v6c0 4.6 3.2 8.6 7.5 9.75 4.3-1.15 7.5-5.15 7.5-9.75v-6L12 2.75Z'],
  'shield-check': ['M12 2.75 4.5 5.5v6c0 4.6 3.2 8.6 7.5 9.75 4.3-1.15 7.5-5.15 7.5-9.75v-6L12 2.75Z', 'm9 12 2 2 4-4'],
  briefcase: ['M3.75 8.25h16.5v10.5a1.5 1.5 0 0 1-1.5 1.5H5.25a1.5 1.5 0 0 1-1.5-1.5V8.25Z', 'M8.25 8.25v-1.5a2.25 2.25 0 0 1 2.25-2.25h3a2.25 2.25 0 0 1 2.25 2.25v1.5', 'M3.75 13.5h16.5'],
  users: ['M15 19.13a9.38 9.38 0 0 0 6-1.63 4.13 4.13 0 0 0-7.53-2.49', 'M12 6.38a3.38 3.38 0 1 1-6.75 0 3.38 3.38 0 0 1 6.75 0Z', 'M18.75 8.63a2.63 2.63 0 1 1-5.25 0 2.63 2.63 0 0 1 5.25 0Z', 'M2.25 19.24a6.38 6.38 0 0 1 12.75 0'],
  'user-check': ['M14.25 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0Z', 'M3 20.1a7.5 7.5 0 0 1 12-5.99', 'm15.75 18 1.75 1.75 3.5-3.5'],
  clock: ['M12 6v6l4 2', 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'],
  calendar: ['M6.75 3v2.25M17.25 3v2.25', 'M3.75 7.5A2.25 2.25 0 0 1 6 5.25h12a2.25 2.25 0 0 1 2.25 2.25v11.25A2.25 2.25 0 0 1 18 21H6a2.25 2.25 0 0 1-2.25-2.25V7.5Z', 'M3.75 10.5h16.5'],
  globe: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M3.6 9h16.8M3.6 15h16.8', 'M12 3c2.3 2.5 3.5 5.5 3.5 9s-1.2 6.5-3.5 9c-2.3-2.5-3.5-5.5-3.5-9s1.2-6.5 3.5-9Z'],
  language: ['M3.75 5.25h9M8.25 3v2.25', 'M5.25 5.25c.75 3.75 3.75 6.75 6.75 7.5', 'M11.25 5.25c-.75 3.75-3.75 6.75-6.75 7.5', 'm12.75 21 3.75-9 3.75 9M14 18h5'],
  bell: ['M14.86 17.08a23.85 23.85 0 0 0 5.45-1.31A8.97 8.97 0 0 1 18 9.75V9a6 6 0 0 0-12 0v.75a8.97 8.97 0 0 1-2.31 6.02c1.73.64 3.56 1.09 5.45 1.31', 'M14.86 17.08a24.26 24.26 0 0 1-5.72 0 3 3 0 1 0 5.72 0Z'],
  'id-card': ['M3.75 5.25h16.5a1.5 1.5 0 0 1 1.5 1.5v10.5a1.5 1.5 0 0 1-1.5 1.5H3.75a1.5 1.5 0 0 1-1.5-1.5V6.75a1.5 1.5 0 0 1 1.5-1.5Z', 'M10.5 10.5a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z', 'M4.875 16.5a3.38 3.38 0 0 1 6.75 0', 'M14.25 9.75h4.5M14.25 13.5h3'],
  truck: ['M8.25 18.75a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h6m-9 0H3.38a1.13 1.13 0 0 1-1.13-1.13V6.38c0-.62.5-1.13 1.13-1.13h10.24c.62 0 1.13.5 1.13 1.13v12.37', 'M19.5 18.75a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h1.13c.62 0 1.13-.5 1.13-1.13V13.5l-2.63-4.5h-4.37'],
  send: ['M6 12 3.27 3.13a59.77 59.77 0 0 1 18.22 8.87 59.77 59.77 0 0 1-18.22 8.88L6 12Zm0 0h7.5'],
  money: ['M2.25 6.75h19.5v10.5H2.25z', 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z', 'M5.25 9.75v.01M18.75 14.25v.01'],
  list: ['M8.25 6.75h12M8.25 12h12M8.25 17.25h12', 'M3.75 6.75h.01M3.75 12h.01M3.75 17.25h.01'],
  file: ['M19.5 14.25v-2.63a3.38 3.38 0 0 0-3.38-3.37h-1.5a1.13 1.13 0 0 1-1.12-1.13v-1.5a3.38 3.38 0 0 0-3.38-3.37H8.25', 'M10.5 2.25H5.63c-.62 0-1.13.5-1.13 1.13v17.24c0 .62.5 1.13 1.13 1.13h12.74c.62 0 1.13-.5 1.13-1.13V11.25a9 9 0 0 0-9-9Z'],
  tag: ['M9.57 3H5.25A2.25 2.25 0 0 0 3 5.25v4.32c0 .6.24 1.17.66 1.6l9.58 9.58a1.5 1.5 0 0 0 2.12 0l5.38-5.38a1.5 1.5 0 0 0 0-2.12l-9.58-9.58A2.25 2.25 0 0 0 9.57 3Z', 'M6 6h.01'],
  hash: ['M5.25 8.25h15m-16.5 7.5h15M10.5 3.75 7.5 20.25m9-16.5-3 16.5'],
  image: ['M2.25 15.75l5.16-5.16a2.25 2.25 0 0 1 3.18 0l5.16 5.16m-1.5-1.5 1.41-1.41a2.25 2.25 0 0 1 3.18 0l2.91 2.91', 'M3.75 21h16.5a1.5 1.5 0 0 0 1.5-1.5v-15a1.5 1.5 0 0 0-1.5-1.5H3.75a1.5 1.5 0 0 0-1.5 1.5v15a1.5 1.5 0 0 0 1.5 1.5Z', 'M14.25 8.25h.01'],
  ruler: ['M3.75 15.75 15.75 3.75l4.5 4.5-12 12-4.5-4.5Z', 'm8.25 11.25 1.5 1.5m1.5-4.5 1.5 1.5m1.5-4.5 1.5 1.5'],
  box: ['m21 7.5-9-5.25L3 7.5m18 0-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9'],
  gauge: ['M3.75 17.25a8.25 8.25 0 1 1 16.5 0', 'm12 17.25 3.75-5.25'],
  alert: ['M12 9v3.75m0 3.75h.01', 'M10.34 3.94 2.6 17.25A1.88 1.88 0 0 0 4.21 20.1h15.58a1.88 1.88 0 0 0 1.61-2.85L13.66 3.94a1.88 1.88 0 0 0-3.32 0Z'],
  warehouse: [
  'M8.00016 13.9997C8.00016 13.9997 3.3335 9.86634 3.3335 5.99967C3.3335 4.762 3.82516 3.57501 4.70033 2.69984C5.5755 1.82467 6.76249 1.33301 8.00016 1.33301C9.23784 1.33301 10.4248 1.82467 11.3 2.69984C12.1752 3.57501 12.6668 4.762 12.6668 5.99967C12.6668 9.86634 8.00016 13.9997 8.00016 13.9997ZM8.00016 7.33301C8.35378 7.33301 8.69292 7.19253 8.94297 6.94248C9.19302 6.69243 9.3335 6.3533 9.3335 5.99967C9.3335 5.64605 9.19302 5.30691 8.94297 5.05687C8.69292 4.80682 8.35378 4.66634 8.00016 4.66634C7.64654 4.66634 7.3074 4.80682 7.05735 5.05687C6.80731 5.30682 6.66683 5.64605 6.66683 5.99967C6.66683 6.3533 6.80731 6.69243 7.05735 6.94248 7.3074 7.19253 7.64654 7.33301 8.00016 7.33301Z'
],
};
