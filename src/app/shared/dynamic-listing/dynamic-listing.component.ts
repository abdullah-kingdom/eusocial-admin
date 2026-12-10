import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { DynamicField } from '../../interfaces/dynamic-field';
import { LocationCacheService } from '../../services/location-cache.service';
import {
  formatListingCellValue,
  getDependentLocationFieldIdsToClear,
  getListingBadgeClass,
  getListingFieldLocationKind,
  getListingImageSrc,
  getListingImageSrcs,
  getListingLocationFieldIds,
  getListingSignatureSrc,
  getOrderedVisibleFieldIds,
  getRecordTrackId,
  resolveInitialVisibleFieldIds,
  saveVisibleColumnIds,
  splitCommaSeparatedValue,
} from './dynamic-listing.helpers';
import { BulkSelectionState, toNumericIds } from './bulk-selection.state';
import {
  isSetupActiveCellValue,
  isSetupActiveField,
} from '../../tenant/pages/setup/shared/setup-active-field.utils';

@Component({
  selector: 'app-dynamic-listing',
  standalone: false,
  templateUrl: './dynamic-listing.component.html',
  styleUrl: './dynamic-listing.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DynamicListingComponent {
  private readonly locationCache = inject(LocationCacheService);
  private readonly destroyRef = inject(DestroyRef);

  readonly getRecordTrackId = getRecordTrackId;
  readonly getListingBadgeClass = getListingBadgeClass;
  readonly splitCommaSeparatedValue = splitCommaSeparatedValue;
  readonly isSetupActiveField = isSetupActiveField;
  readonly isSetupActiveCellValue = isSetupActiveCellValue;

  readonly columnModalOpen = signal(false);
  readonly columnModalSearch = signal('');
  readonly signaturePreviewUrl = signal<string | null>(null);
  readonly signaturePreviewLabel = signal('Signature');

  readonly filteredModalColumns = computed(() => {
    const query = this.columnModalSearch().trim().toLowerCase();
    const fields = this.sortedFields();

    if (!query) {
      return fields;
    }

    return fields.filter((field) => field.label.toLowerCase().includes(query));
  });

  readonly fields = input.required<DynamicField[]>();
  readonly records = input.required<Record<string, unknown>[]>();
  readonly storageKey = input('');
  readonly defaultVisibleCount = input(4);
  readonly showActions = input(true);
  /** When false, hides the edit action while keeping delete (if enabled). */
  readonly showEditAction = input(true);
  /** When false, hides the delete action while keeping edit (if enabled). */
  readonly showDeleteAction = input(true);
  readonly emptyMessage = input('No records found');
  readonly selectable = input(false);
  readonly bulkSelection = input<BulkSelectionState | undefined>(undefined);
  /** Form Template–style shell/table chrome. Default keeps legacy listing look. */
  readonly appearance = input<'default' | 'modern'>('default');
  /** Field name to render as user name with avatar (e.g., 'name' for users listing). */
  readonly userNameField = input('');
  readonly isModern = computed(() => this.appearance() === 'modern');

  readonly editRecord = output<Record<string, unknown>>();
  readonly deleteRecord = output<Record<string, unknown>>();
  readonly visibleColumnsChange = output<DynamicField[]>();

  readonly sortedFields = signal<DynamicField[]>([]);
  readonly visibleFieldIds = signal<Set<string>>(new Set());

  readonly showActionsColumn = computed(
    () => this.showActions() && (this.showEditAction() || this.showDeleteAction()),
  );

  readonly selectedIds = computed(() => this.bulkSelection()?.selectedIds() ?? []);

  readonly selectableRecordIds = computed(() =>
    toNumericIds(this.records().map((record) => record['id'])),
  );

  readonly hasSelectableRecords = computed(() => this.selectableRecordIds().length > 0);

  readonly isAllSelected = computed(() => {
    const state = this.bulkSelection();
    return !!state && state.isAllSelected(this.selectableRecordIds());
  });

  readonly isIndeterminate = computed(() => {
    const state = this.bulkSelection();
    return !!state && state.isIndeterminate(this.selectableRecordIds());
  });

  readonly locationFieldIds = computed(() =>
    getListingLocationFieldIds(this.sortedFields()),
  );

  readonly hasCountryColumnVisible = computed(() => {
    const countryId = this.locationFieldIds().countryId;
    return !!countryId && this.visibleFieldIds().has(countryId);
  });

  readonly hasStateColumnVisible = computed(() => {
    const stateId = this.locationFieldIds().stateId;
    return !!stateId && this.visibleFieldIds().has(stateId);
  });

  readonly visibleColumns = computed(() => {
    const visibleIds = this.visibleFieldIds();
    return this.sortedFields().filter((field) => visibleIds.has(field.id));
  });

  readonly hasRecords = computed(() => this.records().length > 0);

  /**
   * Row actions three-dot menu (same pattern as Setup Job Position /
   * Reporting Group listings). Fixed-positioned so it is never clipped by
   * the table's overflow container and repositions on scroll/resize.
   */
  readonly openMenuRecord = signal<Record<string, unknown> | null>(null);
  readonly menuPosition = signal<{ top: number; left: number } | null>(null);
  private menuTrigger: HTMLElement | null = null;
  private menuListening = false;
  private readonly onViewportChange = (): void => this.repositionOpenMenu();

  constructor() {
    this.destroyRef.onDestroy(() => this.detachMenuListeners());
    effect(() => {
      this.initializeColumns(this.fields());
    });
  }

  isColumnVisible(fieldId: string): boolean {
    return this.visibleFieldIds().has(fieldId);
  }

  isColumnDisabled(field: DynamicField): boolean {
    const kind = getListingFieldLocationKind(field);

    if (kind === 'states') {
      return !this.hasCountryColumnVisible();
    }

    if (kind === 'cities') {
      return !this.hasStateColumnVisible();
    }

    return false;
  }

  openColumnModal(): void {
    this.columnModalOpen.set(true);
  }

  closeColumnModal(): void {
    this.columnModalOpen.set(false);
    this.columnModalSearch.set('');
  }

  onColumnModalSearch(event: Event): void {
    this.columnModalSearch.set((event.target as HTMLInputElement).value);
  }

  onColumnToggle(field: DynamicField, checked: boolean): void {
    if (checked && this.isColumnDisabled(field)) {
      return;
    }

    this.visibleFieldIds.update((current) => {
      const next = new Set(current);
      const locationIds = this.locationFieldIds();

      if (checked) {
        next.add(field.id);
        return next;
      }

      const idsToRemove = new Set<string>([field.id]);
      for (const dependentId of getDependentLocationFieldIdsToClear(
        field,
        locationIds,
      )) {
        idsToRemove.add(dependentId);
      }

      let remainingCount = 0;
      for (const id of next) {
        if (!idsToRemove.has(id)) {
          remainingCount += 1;
        }
      }

      if (remainingCount === 0) {
        return current;
      }

      for (const id of idsToRemove) {
        next.delete(id);
      }

      return next;
    });

    this.persistColumnPreferences();
    this.emitVisibleColumnsChange();
  }

  getCellValue(record: Record<string, unknown>, field: DynamicField): string {
    return formatListingCellValue(record, field, this.locationCache.countries(), {
      currencyPrefix: true,
    });
  }

  getImageSrc(record: Record<string, unknown>, field: DynamicField): string | null {
    return getListingImageSrc(record, field);
  }

  getImageSrcs(record: Record<string, unknown>, field: DynamicField): string[] {
    return getListingImageSrcs(record, field);
  }

  getSignatureSrc(record: Record<string, unknown>, field: DynamicField): string | null {
    return getListingSignatureSrc(record, field);
  }

  getUserInitials(record: Record<string, unknown>): string {
    const name = record['name'] as string || '';
    if (!name) return '—';
    const parts = name.trim().split(' ');
    if (parts.length === 1) {
      return parts[0].charAt(0).toUpperCase();
    }
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  openSignaturePreview(record: Record<string, unknown>, field: DynamicField): void {
    const url = this.getSignatureSrc(record, field);
    if (!url) {
      return;
    }
    this.signaturePreviewLabel.set(field.label || 'Signature');
    this.signaturePreviewUrl.set(url);
  }

  closeSignaturePreview(): void {
    this.signaturePreviewUrl.set(null);
  }

  onEdit(record: Record<string, unknown>): void {
    this.editRecord.emit(record);
  }

  onDelete(record: Record<string, unknown>): void {
    this.deleteRecord.emit(record);
  }

  isMenuOpen(record: Record<string, unknown>): boolean {
    return this.openMenuRecord() === record;
  }

  @HostListener('document:click')
  closeRowMenu(): void {
    this.openMenuRecord.set(null);
    this.menuPosition.set(null);
    this.menuTrigger = null;
    this.detachMenuListeners();
  }

  toggleRowMenu(record: Record<string, unknown>, event: Event): void {
    event.stopPropagation();
    if (this.openMenuRecord() === record) {
      this.closeRowMenu();
      return;
    }

    const trigger = event.currentTarget as HTMLElement | null;
    this.menuTrigger = trigger;
    this.menuPosition.set(this.placeMenu(trigger, 96, 192));
    this.openMenuRecord.set(record);
    this.attachMenuListeners();
    setTimeout(() => this.repositionOpenMenu());
  }

  private repositionOpenMenu(): void {
    const trigger = this.menuTrigger;
    if (!this.openMenuRecord() || !trigger) {
      return;
    }
    const menu = document.querySelector(
      '[data-dynamic-listing-row-menu]',
    ) as HTMLElement | null;
    const height = menu?.offsetHeight || 96;
    const width = menu?.offsetWidth || 192;
    this.menuPosition.set(this.placeMenu(trigger, height, width));
  }

  private placeMenu(
    trigger: HTMLElement | null,
    height: number,
    width: number,
  ): { top: number; left: number } {
    const rect = trigger?.getBoundingClientRect();
    const margin = 8;
    const gap = 6;
    let top = (rect?.bottom ?? 0) + gap;
    const above = (rect?.top ?? 0) - gap - height;
    if (top + height > window.innerHeight - margin && above >= margin) {
      top = above;
    }
    top = Math.max(margin, Math.min(top, window.innerHeight - margin - height));
    let left = (rect?.right ?? width + margin) - width;
    left = Math.max(margin, Math.min(left, window.innerWidth - margin - width));
    return { top, left };
  }

  private attachMenuListeners(): void {
    if (this.menuListening) {
      return;
    }
    document.addEventListener('scroll', this.onViewportChange, true);
    window.addEventListener('resize', this.onViewportChange);
    this.menuListening = true;
  }

  private detachMenuListeners(): void {
    if (!this.menuListening) {
      return;
    }
    document.removeEventListener('scroll', this.onViewportChange, true);
    window.removeEventListener('resize', this.onViewportChange);
    this.menuListening = false;
  }

  isSelectableRecord(record: Record<string, unknown>): boolean {
    const id = record['id'];
    return id != null && id !== '' && !Number.isNaN(Number(id));
  }

  isRecordSelected(record: Record<string, unknown>): boolean {
    if (!this.isSelectableRecord(record)) {
      return false;
    }
    return this.selectedIds().includes(Number(record['id']));
  }

  onToggleRecordSelection(record: Record<string, unknown>): void {
    const state = this.bulkSelection();
    if (!state || !this.isSelectableRecord(record)) {
      return;
    }
    state.toggle(Number(record['id']));
  }

  onToggleSelectAll(): void {
    const state = this.bulkSelection();
    if (!state) {
      return;
    }
    state.toggleAll(this.selectableRecordIds());
  }

  private initializeColumns(fields: DynamicField[]): void {
    const { sortedFields, visibleFieldIds, persistDefaults } = resolveInitialVisibleFieldIds(
      fields,
      this.storageKey(),
      this.defaultVisibleCount(),
    );

    this.sortedFields.set(sortedFields);
    this.visibleFieldIds.set(new Set(visibleFieldIds));

    if (persistDefaults) {
      this.persistColumnPreferences();
    }

    this.emitVisibleColumnsChange();
  }

  private emitVisibleColumnsChange(): void {
    queueMicrotask(() => {
      this.visibleColumnsChange.emit(this.visibleColumns());
    });
  }

  private persistColumnPreferences(): void {
    saveVisibleColumnIds(
      this.storageKey(),
      getOrderedVisibleFieldIds(this.sortedFields(), this.visibleFieldIds()),
    );
  }
}
