import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize } from 'rxjs';
import { TenantItemService } from '../../../../../services/tenant-item.service';
import { TenantCategoryService } from '../../../../../services/tenant-category.service';
import { Category } from '../../../../../interfaces/category';
import { ReportingGroupService } from '../../../../../services/reporting-group.service';
import { environment } from '../../../../../../environments/environment.prod';
import { FormStorageService } from '../../../../forms/services/form-storage.service';
import { normalizeFieldOrder } from '../../../../form-builder/utils/form-field.factory';
import { DynamicField, DynamicFieldType } from '../../../../../interfaces/dynamic-field';
import { GlobalFilterField } from '../../../../../shared/global-filter/global-filter';
import {
  getVisibleColumns,
  mapVisibleColumnsToFilterFields,
  pruneFiltersByAllowedKeys,
} from '../../../../../shared/dynamic-listing/dynamic-listing.helpers';
import { adaptSetupActiveListingFilters } from '../../shared/setup-active-field.utils';
import {
  adaptSetupReportingGroupListingFilters,
  applySetupReportingGroupListingDisplay,
  enrichSetupReportingGroupListingFields,
} from '../../shared/setup-reporting-group-field.utils';
import {
  applySetupCategoryListingDisplay,
  enrichSetupCategoryListingFields,
  ensureSetupCategoryListingFilter,
} from '../../shared/setup-category-field.utils';
import { BulkSelectionState } from '../../../../../shared/dynamic-listing/bulk-selection.state';
import { loadDynamicDropdownOptions } from '../../../../../shared/dynamic-listing/dynamic-field-options.loader';
import { ToastrService } from 'ngx-toastr';
import { TenantPermissionService } from '../../../../../services/tenant-permission.service';
import { PERMISSIONS } from '../../../../../constants/permissions';

const ITEMS_LISTING_FILTER_EXCLUDE_TYPES: DynamicFieldType[] = ['image'];

@Component({
  selector: 'app-setup-items-listing',
  standalone: false,
  templateUrl: './setup-items-listing.html',
  styleUrl: './setup-items-listing.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetupItemsListing {
  private readonly itemService = inject(TenantItemService);
  private readonly categoryService = inject(TenantCategoryService);
  private readonly reportingGroupService = inject(ReportingGroupService);
  private readonly toastr = inject(ToastrService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly formStorageService = inject(FormStorageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly permissionService = inject(TenantPermissionService);

  readonly canCreate = this.permissionService.hasPermissionName(PERMISSIONS.ITEMS.CREATE);
  readonly canEdit = this.permissionService.hasPermissionName(PERMISSIONS.ITEMS.EDIT);
  readonly canDelete = this.permissionService.hasPermissionName(PERMISSIONS.ITEMS.DELETE);

  readonly items = signal<Record<string, unknown>[]>([]);
  readonly formFields = signal<DynamicField[]>([]);
  readonly reportingGroups = this.reportingGroupService.groups;
  readonly categories = signal<Category[]>([]);
  readonly displayItems = computed(() => {
    const fields = this.formFields();
    const groups = this.reportingGroups();
    const categories = this.categories();
    return this.items().map((record) =>
      applySetupCategoryListingDisplay(
        applySetupReportingGroupListingDisplay(
          this.mapRecordToFieldNames(record, fields),
          fields,
          groups,
        ),
        fields,
        categories,
      ),
    );
  });
  readonly filterFields = signal<GlobalFilterField[]>([]);
  readonly loading = signal(false);
  readonly page = signal(1);
  readonly lastPage = signal(1);
  readonly total = signal(0);

  readonly columnStorageKey = 'tenant-items-listing-columns';
  readonly defaultVisibleCount = 4;
  readonly itemsListingFilterOptions = {
    excludeTypes: ITEMS_LISTING_FILTER_EXCLUDE_TYPES,
  };

  readonly hasFormFields = computed(() => this.formFields().length > 0);
  readonly hasFilterFields = computed(() => this.filterFields().length > 0);
  readonly showEmptyConfigMessage = computed(() => !this.loading() && !this.hasFormFields());
  readonly showPagination = computed(() => !this.loading() && this.items().length > 0);
  readonly showDeleteConfirmModal = signal(false);

  readonly deleteConfirmTitle = 'Delete Item';
  readonly deleteConfirmDescription =
    'Please confirm that you want to delete this item. All related information will be permanently removed.';

  readonly bulkSelection = new BulkSelectionState();
  readonly deleting = signal(false);
  readonly showBulkDeleteConfirmModal = signal(false);
  readonly bulkDeleteConfirmDescription = computed(() => {
    const count = this.bulkSelection.count();
    return `Delete ${count} selected item${count === 1 ? '' : 's'}? This action cannot be undone.`;
  });

  private readonly pageSize = signal(environment.limit || 15);
  private pendingDeleteId: number | null = null;
  private filters: Record<string, unknown> = {};
  private lastVisibleColumnIds: string[] = [];

  readonly pageSizeValue = computed(() => this.pageSize());

  ngOnInit(): void {
    this.loadReportingGroups();
    this.loadCategories();
    this.loadFormFields();
    this.loadItems(this.page());
  }

  onVisibleColumnsChange(columns: DynamicField[]): void {
    this.applyVisibleColumns(columns);
  }

  goToCreate(): void {
    this.router.navigate(['/items', 'create']);
  }

  goToEdit(record: Record<string, unknown>): void {
    const id = record['id'];
    if (id == null) {
      return;
    }

    this.router.navigate(['edit', id], { relativeTo: this.route });
  }

  deleteItem(record: Record<string, unknown>): void {
    const id = Number(record['id']);
    if (!id) {
      return;
    }

    this.pendingDeleteId = id;
    this.showDeleteConfirmModal.set(true);
  }

  onConfirmDeleteItem(): void {
    const id = this.pendingDeleteId;
    if (!id) {
      return;
    }

    this.itemService
      .deleteItem(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.toastr.success('Item deleted successfully');
          this.bulkSelection.clear();
          if (this.items().length === 1 && this.page() > 1) {
            this.loadItems(this.page() - 1);
          } else {
            this.loadItems(this.page());
          }
        },
        error: (err) => {
          this.toastr.error(err?.error?.message || 'Failed to delete item');
        },
      });

    this.closeDeleteConfirmModal();
  }

  closeDeleteConfirmModal(): void {
    this.showDeleteConfirmModal.set(false);
    this.pendingDeleteId = null;
  }

  openBulkDeleteConfirm(): void {
    if (!this.bulkSelection.hasSelection()) {
      return;
    }
    this.showBulkDeleteConfirmModal.set(true);
  }

  closeBulkDeleteConfirmModal(): void {
    this.showBulkDeleteConfirmModal.set(false);
  }

  onConfirmBulkDelete(): void {
    const ids = [...this.bulkSelection.selectedIds()];
    if (!ids.length) {
      return;
    }

    const allVisibleSelected =
      this.items().length > 0 && this.bulkSelection.count() === this.items().length;

    this.closeBulkDeleteConfirmModal();
    this.deleting.set(true);

    this.itemService
      .bulkDeleteItems(ids)
      .pipe(
        finalize(() => this.deleting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.toastr.success('Items deleted successfully');
          this.bulkSelection.clear();
          this.reloadAfterDelete(allVisibleSelected);
        },
        error: (err) => {
          this.toastr.error(err?.error?.message || 'Failed to delete items');
        },
      });
  }

  private reloadAfterDelete(pageEmpty: boolean): void {
    if (pageEmpty && this.page() > 1) {
      this.loadItems(this.page() - 1);
    } else {
      this.loadItems(this.page());
    }
  }

  prevPage(): void {
    if (this.page() > 1) {
      this.bulkSelection.clear();
      this.loadItems(this.page() - 1);
    }
  }

  nextPage(): void {
    if (this.page() < this.lastPage()) {
      this.bulkSelection.clear();
      this.loadItems(this.page() + 1);
    }
  }

  onPageSizeChange(size: number): void {
    if (!size || size === this.pageSize()) {
      return;
    }
    this.pageSize.set(size);
    this.page.set(1);
    this.bulkSelection.clear();
    this.loadItems(1);
  }

  onFilterSearch(filters: Record<string, unknown>): void {
    const allowedKeys = this.getAllowedFilterKeys();
    this.filters = pruneFiltersByAllowedKeys(filters, allowedKeys);
    this.bulkSelection.clear();
    this.page.set(1);
    this.loadItems(this.page());
  }

  onFilterClear(): void {
    this.filters = {};
    this.bulkSelection.clear();
    this.page.set(1);
    this.loadItems(this.page());
  }

  private loadReportingGroups(): void {
    this.reportingGroupService
      .loadGroups()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.formFields.update((fields) =>
            enrichSetupCategoryListingFields(
              enrichSetupReportingGroupListingFields(
                fields,
                this.reportingGroups(),
              ),
              this.categories(),
            ),
          );
          this.syncFilterFieldsFromVisibleColumns(
            getVisibleColumns(
              this.formFields(),
              this.columnStorageKey,
              this.defaultVisibleCount,
            ),
          );
        },
      });
  }

  private loadCategories(): void {
    this.categoryService
      .getCategories({ page: 1, limit: 200 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          const rows = Array.isArray(res?.data) ? res.data : [];
          this.categories.set(rows);
          this.formFields.update((fields) =>
            enrichSetupCategoryListingFields(fields, rows),
          );
          this.syncFilterFieldsFromVisibleColumns(
            getVisibleColumns(
              this.formFields(),
              this.columnStorageKey,
              this.defaultVisibleCount,
            ),
          );
        },
        error: () => {
          this.categories.set([]);
        },
      });
  }

  private loadFormFields(): void {
    this.formStorageService
      .loadForm('items')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          if (!res) {
            this.formFields.set([]);
            return;
          }

          const fields = enrichSetupCategoryListingFields(
            enrichSetupReportingGroupListingFields(
              normalizeFieldOrder(res.fields || []) as DynamicField[],
              this.reportingGroups(),
            ),
            this.categories(),
          );

          this.formFields.set(fields);

          const visibleColumns = getVisibleColumns(
            fields,
            this.columnStorageKey,
            this.defaultVisibleCount,
          );
          this.applyVisibleColumns(visibleColumns);
        },
        error: () => {
          this.formFields.set([]);
          this.filterFields.set([]);
        },
      });
  }

  private applyVisibleColumns(columns: DynamicField[]): void {
    const columnIds = columns.map((column) => column.id);
    const columnsChanged =
      columnIds.length !== this.lastVisibleColumnIds.length ||
      columnIds.some((id, index) => id !== this.lastVisibleColumnIds[index]);

    this.lastVisibleColumnIds = columnIds;
    this.syncFilterFieldsFromVisibleColumns(columns);

    if (!columnsChanged) {
      return;
    }

    loadDynamicDropdownOptions(this.formStorageService, columns)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        // Options are mutated in place on the field objects. Re-apply Reporting
        // Group labels so listing/filter keep Group / Subgroup names, not IDs.
        this.formFields.update((fields) =>
          enrichSetupCategoryListingFields(
            enrichSetupReportingGroupListingFields(
              [...fields],
              this.reportingGroups(),
            ),
            this.categories(),
          ),
        );
        this.syncFilterFieldsFromVisibleColumns(columns);
      });
  }

  private syncFilterFieldsFromVisibleColumns(columns: DynamicField[]): void {
    const nextFilterFields = ensureSetupCategoryListingFilter(
      adaptSetupReportingGroupListingFilters(
        adaptSetupActiveListingFilters(
          mapVisibleColumnsToFilterFields(columns, this.itemsListingFilterOptions),
        ),
        this.reportingGroups(),
      ),
      this.categories(),
    );
    const allowedKeys = new Set(nextFilterFields.map((field) => field.key));
    const previousFilterKeys = Object.keys(this.filters);
    const prunedFilters = pruneFiltersByAllowedKeys(this.filters, allowedKeys);
    const filtersChanged = previousFilterKeys.length !== Object.keys(prunedFilters).length;

    this.filterFields.set(nextFilterFields);
    this.filters = prunedFilters;

    if (filtersChanged) {
      this.page.set(1);
      this.loadItems(this.page());
    }
  }

  private loadItems(page: number): void {
    this.loading.set(true);

    const allowedKeys = this.getAllowedFilterKeys();
    const activeFilters = pruneFiltersByAllowedKeys(this.filters, allowedKeys);
    const mappedFilters = this.mapFiltersToFieldIds(activeFilters);

    // Prefer list API with page + category_id (and other filters) when possible.
    // Fall back to search API for field-id based Form Builder filters.
    const usesLegacyFieldFilters = Object.keys(mappedFilters).some(
      (key) => key !== 'category_id' && key !== 'is_active' && key !== 'search',
    );

    const apiCall =
      Object.keys(mappedFilters).length === 0
        ? this.itemService.getItems(page, this.pageSize())
        : usesLegacyFieldFilters
          ? this.itemService.searchItems(mappedFilters, this.pageSize())
          : this.itemService.getItems(page, this.pageSize(), mappedFilters);

    apiCall
      .pipe(
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (res) => {
          this.items.set(res.data || []);
          this.total.set(Number(res?.meta?.total || 0));
          this.page.set(Number(res?.meta?.page || 1));
          this.lastPage.set(Number(res?.meta?.lastPage || 1));
        },
        error: () => {
          this.items.set([]);
          this.total.set(0);
          this.bulkSelection.clear();
        },
      });
  }

  private getAllowedFilterKeys(): Set<string> {
    return new Set(this.filterFields().map((field) => field.key));
  }

  private getFieldKey(field: DynamicField): string {
    return field.id || field.name;
  }

  private mapRecordToFieldNames(
    record: Record<string, unknown>,
    fields: DynamicField[],
  ): Record<string, unknown> {
    const mapped: Record<string, unknown> = { ...record };

    for (const field of fields) {
      const key = this.getFieldKey(field);
      if (key === field.name) {
        continue;
      }

      if (record[key] !== undefined) {
        mapped[field.name] = record[key];
      }
    }

    return mapped;
  }

  private mapFiltersToFieldIds(
    filters: Record<string, unknown>,
  ): Record<string, unknown> {
    const mapped: Record<string, unknown> = {};

    for (const [name, value] of Object.entries(filters)) {
      if (name === 'category_id') {
        mapped['category_id'] = value;
        continue;
      }

      const field = this.formFields().find((item) => item.name === name);
      const key = field ? this.getFieldKey(field) : name;
      mapped[key] = value;
    }

    return mapped;
  }
}
