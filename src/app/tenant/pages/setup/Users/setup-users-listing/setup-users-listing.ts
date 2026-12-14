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
import { TenantUserService } from '../../../../../services/tenant-user.service';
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
import { BulkSelectionState } from '../../../../../shared/dynamic-listing/bulk-selection.state';
import { loadDynamicDropdownOptions } from '../../../../../shared/dynamic-listing/dynamic-field-options.loader';
import { ToastrService } from 'ngx-toastr';
import { TenantPermissionService } from '../../../../../services/tenant-permission.service';
import { PERMISSIONS } from '../../../../../constants/permissions';

const USERS_LISTING_FILTER_EXCLUDE_TYPES: DynamicFieldType[] = ['image'];

/** Static listing column — not part of the Form Builder schema. */
const USERS_LAST_ACTIVE_COLUMN_ID = '__users_last_active';
const USERS_LAST_ACTIVE_COLUMN: DynamicField = {
  id: USERS_LAST_ACTIVE_COLUMN_ID,
  name: 'last_active',
  label: 'Last Active',
  type: 'date',
};

@Component({
  selector: 'app-setup-users-listing',
  standalone: false,
  templateUrl: './setup-users-listing.html',
  styleUrl: './setup-users-listing.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetupUsersListing {
  private readonly userService = inject(TenantUserService);
  private readonly toastr = inject(ToastrService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly formStorageService = inject(FormStorageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly permissionService = inject(TenantPermissionService);

  readonly canCreate = this.permissionService.hasPermissionName(PERMISSIONS.USERS.CREATE);
  readonly canEdit = this.permissionService.hasPermissionName(PERMISSIONS.USERS.EDIT);
  readonly canDelete = this.permissionService.hasPermissionName(PERMISSIONS.USERS.DELETE);

  readonly users = signal<Record<string, unknown>[]>([]);
  readonly formFields = signal<DynamicField[]>([]);
  readonly displayUsers = computed(() => {
    const fields = this.formFields();
    return this.users().map((record) =>
      this.mapRecordToFieldNames(record, fields),
    );
  });
  readonly filterFields = signal<GlobalFilterField[]>([]);
  readonly loading = signal(false);
  readonly page = signal(1);
  readonly lastPage = signal(1);
  readonly total = signal(0);

  readonly columnStorageKey = 'tenant-users-listing-columns';
  readonly defaultVisibleCount = 4;
  readonly usersListingFilterOptions = {
    excludeTypes: USERS_LISTING_FILTER_EXCLUDE_TYPES,
    // last_active is a static display column (API meta), not a searchable form field.
    excludeNamePattern: /password|last_active/i,
    excludeLabelPattern: /password|last\s*active/i,
  };

  readonly hasFormFields = computed(() => this.formFields().length > 0);
  readonly hasFilterFields = computed(() => this.filterFields().length > 0);
  readonly showEmptyConfigMessage = computed(() => !this.loading() && !this.hasFormFields());
  readonly showPagination = computed(() => !this.loading() && this.users().length > 0);
  readonly showDeleteConfirmModal = signal(false);

  readonly deleteConfirmTitle = 'Delete User';
  readonly deleteConfirmDescription =
    'Please confirm that you want to delete this user. All related information will be permanently removed.';

  readonly bulkSelection = new BulkSelectionState();
  readonly deleting = signal(false);
  readonly showBulkDeleteConfirmModal = signal(false);
  readonly bulkDeleteConfirmDescription = computed(() => {
    const count = this.bulkSelection.count();
    return `Delete ${count} selected user${count === 1 ? '' : 's'}? This action cannot be undone.`;
  });

  private readonly pageSize = signal(environment.limit || 15);
  private pendingDeleteId: number | null = null;
  private filters: Record<string, unknown> = {};
  private lastVisibleColumnIds: string[] = [];

  readonly pageSizeValue = computed(() => this.pageSize());

  ngOnInit(): void {
    this.loadFormFields();
    this.loadUsers(this.page());
  }

  onVisibleColumnsChange(columns: DynamicField[]): void {
    this.applyVisibleColumns(columns);
  }

  goToCreate(): void {
    this.router.navigate(['/users', 'create']);
  }

  goToEdit(record: Record<string, unknown>): void {
    const id = record['id'];
    if (id == null) {
      return;
    }

    this.router.navigate(['edit', id], { relativeTo: this.route });
  }

  deleteUser(record: Record<string, unknown>): void {
    const id = Number(record['id']);
    if (!id) {
      return;
    }

    this.pendingDeleteId = id;
    this.showDeleteConfirmModal.set(true);
  }

  onConfirmDeleteUser(): void {
    const id = this.pendingDeleteId;
    if (!id) {
      return;
    }

    this.userService
      .deleteUser(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.toastr.success('User deleted successfully');
          this.bulkSelection.clear();
          if (this.users().length === 1 && this.page() > 1) {
            this.loadUsers(this.page() - 1);
          } else {
            this.loadUsers(this.page());
          }
        },
        error: (err) => {
          this.toastr.error(err?.error?.message || 'Failed to delete user');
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
      this.users().length > 0 && this.bulkSelection.count() === this.users().length;

    this.closeBulkDeleteConfirmModal();
    this.deleting.set(true);

    this.userService
      .bulkDeleteUsers(ids)
      .pipe(
        finalize(() => this.deleting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.toastr.success('Users deleted successfully');
          this.bulkSelection.clear();
          this.reloadAfterDelete(allVisibleSelected);
        },
        error: (err) => {
          this.toastr.error(err?.error?.message || 'Failed to delete users');
        },
      });
  }

  private reloadAfterDelete(pageEmpty: boolean): void {
    if (pageEmpty && this.page() > 1) {
      this.loadUsers(this.page() - 1);
    } else {
      this.loadUsers(this.page());
    }
  }

  prevPage(): void {
    if (this.page() > 1) {
      this.bulkSelection.clear();
      this.loadUsers(this.page() - 1);
    }
  }

  nextPage(): void {
    if (this.page() < this.lastPage()) {
      this.bulkSelection.clear();
      this.loadUsers(this.page() + 1);
    }
  }

  onPageSizeChange(size: number): void {
    if (!size || size === this.pageSize()) {
      return;
    }
    this.pageSize.set(size);
    this.page.set(1);
    this.bulkSelection.clear();
    this.loadUsers(1);
  }

  onFilterSearch(filters: Record<string, unknown>): void {
    const allowedKeys = this.getAllowedFilterKeys();
    this.filters = pruneFiltersByAllowedKeys(filters, allowedKeys);
    this.bulkSelection.clear();
    this.page.set(1);
    this.loadUsers(this.page());
  }

  onFilterClear(): void {
    this.filters = {};
    this.bulkSelection.clear();
    this.page.set(1);
    this.loadUsers(this.page());
  }

  private loadFormFields(): void {
    this.formStorageService
      .loadForm('users')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          if (!res) {
            this.formFields.set([]);
            return;
          }

          const fields = this.withLastActiveColumn(
            normalizeFieldOrder(
              (res.fields || []).filter((field) => field.name !== 'password'),
            ) as DynamicField[],
          );

          this.formFields.set(fields);

          const visibleColumns = this.ensureLastActiveVisible(
            getVisibleColumns(
              fields,
              this.columnStorageKey,
              this.defaultVisibleCount,
            ),
            fields,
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
        // Options are mutated in place on the field objects. Emit a new array
        // reference so the OnPush listing re-renders and shows labels, not IDs.
        this.formFields.update((fields) => [...fields]);
        this.syncFilterFieldsFromVisibleColumns(columns);
      });
  }

  private syncFilterFieldsFromVisibleColumns(columns: DynamicField[]): void {
    const nextFilterFields = adaptSetupActiveListingFilters(
      mapVisibleColumnsToFilterFields(columns, this.usersListingFilterOptions),
    );
    const allowedKeys = new Set(nextFilterFields.map((field) => field.key));
    const previousFilterKeys = Object.keys(this.filters);
    const prunedFilters = pruneFiltersByAllowedKeys(this.filters, allowedKeys);
    const filtersChanged = previousFilterKeys.length !== Object.keys(prunedFilters).length;

    this.filterFields.set(nextFilterFields);
    this.filters = prunedFilters;

    if (filtersChanged) {
      this.page.set(1);
      this.loadUsers(this.page());
    }
  }

  private loadUsers(page: number): void {
    this.loading.set(true);

    const allowedKeys = this.getAllowedFilterKeys();
    const activeFilters = pruneFiltersByAllowedKeys(this.filters, allowedKeys);

    const apiCall = Object.keys(activeFilters).length
      ? this.userService.searchUsers(
          this.mapFiltersToFieldIds(activeFilters),
          this.pageSize(),
        )
      : this.userService.getUsers(page, this.pageSize());

    apiCall
      .pipe(
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (res) => {
          this.users.set(res.data || []);
          this.total.set(Number(res?.meta?.total || 0));
          this.page.set(Number(res?.meta?.page || 1));
          this.lastPage.set(Number(res?.meta?.lastPage || 1));
        },
        error: () => {
          this.users.set([]);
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

    // Always bind the static Last Active column to the API `last_active` value.
    mapped['last_active'] = formatUsersListingLastActive(
      record['last_active'] ?? record['lastActive'],
    );

    return mapped;
  }

  /** Append the static Last Active column when the form schema does not already define one. */
  private withLastActiveColumn(fields: DynamicField[]): DynamicField[] {
    const hasLastActive = fields.some((field) => {
      const name = String(field.name ?? '');
      const label = String(field.label ?? '');
      return (
        /last[_\s-]?active/i.test(name) ||
        /last[_\s-]?active/i.test(label) ||
        field.id === USERS_LAST_ACTIVE_COLUMN_ID
      );
    });

    if (hasLastActive) {
      return fields;
    }

    return [...fields, { ...USERS_LAST_ACTIVE_COLUMN }];
  }

  /** Keep Last Active visible by default even when outside the first N columns. */
  private ensureLastActiveVisible(
    visibleColumns: DynamicField[],
    allFields: DynamicField[],
  ): DynamicField[] {
    if (visibleColumns.some((field) => field.id === USERS_LAST_ACTIVE_COLUMN_ID)) {
      return visibleColumns;
    }

    const lastActive = allFields.find(
      (field) => field.id === USERS_LAST_ACTIVE_COLUMN_ID,
    );
    return lastActive ? [...visibleColumns, lastActive] : visibleColumns;
  }

  private mapFiltersToFieldIds(
    filters: Record<string, unknown>,
  ): Record<string, unknown> {
    const mapped: Record<string, unknown> = {};

    for (const [name, value] of Object.entries(filters)) {
      const field = this.formFields().find((item) => item.name === name);
      const key = field ? this.getFieldKey(field) : name;
      mapped[key] = value;
    }

    return mapped;
  }
}

/**
 * Format API `last_active` for the listing column.
 * Matches the Setup user header date/time style (without the "Last active" prefix,
 * since the column label already provides that).
 */
function formatUsersListingLastActive(value: unknown): string {
  if (value == null || value === '') {
    return '—';
  }

  const text = String(value).trim();
  if (!text) {
    return '—';
  }

  const date = new Date(text);
  if (Number.isNaN(date.getTime())) {
    return text;
  }

  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const time = date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

  if (sameDay) {
    return `today, ${time}`;
  }

  const day = date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
  return `${day}, ${time}`;
}
