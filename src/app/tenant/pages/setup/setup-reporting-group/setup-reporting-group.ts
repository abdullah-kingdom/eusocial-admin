import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { ReportingGroupService } from '../../../../services/reporting-group.service';
import { TenantItemService } from '../../../../services/tenant-item.service';
import { FormStorageService } from '../../../forms/services/form-storage.service';
import { DynamicField } from '../../../../interfaces/dynamic-field';
import {
  ReportingGroup,
  ReportingGroupAssignedItem,
  ReportingGroupCategory,
} from '../../../../interfaces/reporting-group';
import { TenantPermissionService } from '../../../../services/tenant-permission.service';
import { PERMISSIONS } from '../../../../constants/permissions';
import { environment } from '../../../../../environments/environment';
import { DEFAULT_PAGE_SIZE } from '../../../../shared/dynamic-listing/page-size.utils';

type ModalMode = 'create-group' | 'edit-group' | 'add-category' | 'edit-category' | 'assign-items' | null;

interface PendingDelete {
  type: 'group' | 'category' | 'item';
  groupId: string;
  categoryId?: string;
  itemId?: number | string;
  label: string;
}

interface CatalogItem {
  id: number | string;
  name: string;
}

@Component({
  selector: 'app-setup-reporting-group',
  standalone: false,
  templateUrl: './setup-reporting-group.html',
  styleUrl: './setup-reporting-group.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetupReportingGroup implements OnInit {
  private readonly reportingGroupService = inject(ReportingGroupService);
  private readonly itemService = inject(TenantItemService);
  private readonly formStorageService = inject(FormStorageService);
  private readonly toastr = inject(ToastrService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly permissionService = inject(TenantPermissionService);

  readonly canCreate = this.permissionService.hasPermissionName(PERMISSIONS.REPORTING_GROUPS.CREATE);
  readonly canEdit = this.permissionService.hasPermissionName(PERMISSIONS.REPORTING_GROUPS.EDIT);
  readonly canDelete = this.permissionService.hasPermissionName(PERMISSIONS.REPORTING_GROUPS.DELETE);

  readonly groups = this.reportingGroupService.groups;
  readonly loading = signal(false);
  readonly page = signal(1);
  readonly lastPage = signal(1);
  readonly total = signal(0);
  private readonly pageSize = signal(environment.limit || DEFAULT_PAGE_SIZE);
  readonly pageSizeValue = computed(() => this.pageSize());
  readonly showPagination = computed(
    () => !this.loading() && this.groups().length > 0,
  );
  readonly expandedGroupIds = signal<Set<string>>(new Set());
  readonly expandedCategoryIds = signal<Set<string>>(new Set());

  readonly modalMode = signal<ModalMode>(null);
  readonly modalName = signal('');
  readonly activeGroupId = signal<string | null>(null);
  readonly activeCategoryId = signal<string | null>(null);
  readonly modalSaving = signal(false);

  readonly catalogItems = signal<CatalogItem[]>([]);
  readonly catalogLoading = signal(false);
  readonly catalogSearch = signal('');
  readonly selectedItemIds = signal<Set<string>>(new Set());
  readonly assignedItemIds = signal<Set<string>>(new Set());

  readonly showDeleteConfirm = signal(false);
  readonly deleteConfirmDescription = signal('');
  private pendingDelete: PendingDelete | null = null;

  readonly hasGroups = computed(
    () => this.total() > 0 || this.groups().length > 0,
  );
  readonly groupSearch = signal('');
  readonly openMenuKey = signal<string | null>(null);
  readonly menuContext = signal<{ group: ReportingGroup; category: ReportingGroupCategory | null } | null>(null);
  readonly menuPosition = signal<{ top: number; left: number } | null>(null);
  private menuTrigger: HTMLElement | null = null;
  private menuListening = false;
  private readonly onViewportChange = (): void => this.repositionOpenMenu();

  /** Current page rows (server-paginated; search is sent to the API). */
  readonly visibleGroups = computed(() => this.groups());

  readonly filteredCatalogItems = computed(() => {
    const query = this.catalogSearch().trim().toLowerCase();
    const items = this.catalogItems();
    if (!query) {
      return items;
    }
    return items.filter((item) => item.name.toLowerCase().includes(query));
  });

  readonly modalTitle = computed(() => {
    switch (this.modalMode()) {
      case 'create-group':
        return 'Create Reporting Group';
      case 'edit-group':
        return 'Edit Reporting Group';
      case 'add-category':
        return 'Add Category';
      case 'edit-category':
        return 'Edit Category';
      case 'assign-items':
        return 'Assign Items';
      default:
        return '';
    }
  });

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.detachMenuListeners());
    this.loadReportingGroups(this.page());
    this.loadCatalogItems();
  }

  onGroupSearchChange(value: string): void {
    this.groupSearch.set(value);
    this.page.set(1);
    this.loadReportingGroups(1);
  }

  prevPage(): void {
    if (this.page() > 1) {
      this.loadReportingGroups(this.page() - 1);
    }
  }

  nextPage(): void {
    if (this.page() < this.lastPage()) {
      this.loadReportingGroups(this.page() + 1);
    }
  }

  onPageSizeChange(size: number): void {
    if (!size || size === this.pageSize()) {
      return;
    }
    this.pageSize.set(size);
    this.page.set(1);
    this.loadReportingGroups(1);
  }

  @HostListener('document:click')
  closeRowMenu(): void {
    this.openMenuKey.set(null);
    this.menuContext.set(null);
    this.menuPosition.set(null);
    this.menuTrigger = null;
    this.detachMenuListeners();
  }

  toggleRowMenu(
    key: string,
    group: ReportingGroup,
    category: ReportingGroupCategory | null,
    event: Event,
  ): void {
    event.stopPropagation();
    if (this.openMenuKey() === key) {
      this.closeRowMenu();
      return;
    }

    const trigger = event.currentTarget as HTMLElement;
    this.menuTrigger = trigger;
    this.menuContext.set({ group, category });
    this.menuPosition.set(this.placeMenu(trigger, 140, 176));
    this.openMenuKey.set(key);
    this.attachMenuListeners();
    setTimeout(() => this.repositionOpenMenu());
  }

  private repositionOpenMenu(): void {
    const trigger = this.menuTrigger;
    if (!this.openMenuKey() || !trigger) {
      return;
    }
    const menu = document.querySelector('[data-reporting-row-menu]') as HTMLElement | null;
    const height = menu?.offsetHeight || 140;
    const width = menu?.offsetWidth || 176;
    this.menuPosition.set(this.placeMenu(trigger, height, width));
  }

  private placeMenu(
    trigger: HTMLElement,
    height: number,
    width: number,
  ): { top: number; left: number } {
    const rect = trigger.getBoundingClientRect();
    const margin = 8;
    const gap = 6;
    let top = rect.bottom + gap;
    const above = rect.top - gap - height;
    if (top + height > window.innerHeight - margin && above >= margin) {
      top = above;
    }
    top = Math.max(margin, Math.min(top, window.innerHeight - margin - height));
    let left = rect.right - width;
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

  groupItemCount(group: ReportingGroup): number {
    return group.categories.reduce((total, category) => total + category.items.length, 0);
  }

  countLabel(count: number, singular: string, plural: string): string {
    if (count <= 0) {
      return 'None';
    }
    return count === 1 ? `1 ${singular}` : `${count} ${plural}`;
  }

  vendorCount(source: object): number | null {
    const record = source as Record<string, unknown>;
    for (const key of ['vendors', 'vendorCount', 'vendors_count', 'vendor_count']) {
      const value = record[key];
      if (typeof value === 'number' && Number.isFinite(value)) {
        return value;
      }
      if (Array.isArray(value)) {
        return value.length;
      }
    }
    return null;
  }

  vendorLabel(source: object): string {
    const count = this.vendorCount(source);
    return this.countLabel(count ?? 0, 'vendor', 'vendors');
  }

  isCreatingGroup(): boolean {
    return this.modalMode() === 'create-group';
  }

  isEditingGroup(groupId: string): boolean {
    return this.modalMode() === 'edit-group' && this.activeGroupId() === groupId;
  }

  isAddingCategory(groupId: string): boolean {
    return this.modalMode() === 'add-category' && this.activeGroupId() === groupId;
  }

  isEditingCategory(categoryId: string): boolean {
    return this.modalMode() === 'edit-category' && this.activeCategoryId() === categoryId;
  }

  onInlineNameKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.saveModal();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.closeModal();
    }
  }

  isGroupExpanded(groupId: string): boolean {
    return this.expandedGroupIds().has(groupId);
  }

  isCategoryExpanded(categoryId: string): boolean {
    return this.expandedCategoryIds().has(categoryId);
  }

  toggleGroup(groupId: string): void {
    const next = new Set(this.expandedGroupIds());
    if (next.has(groupId)) {
      next.delete(groupId);
    } else {
      next.add(groupId);
    }
    this.expandedGroupIds.set(next);
  }

  toggleCategory(categoryId: string): void {
    const next = new Set(this.expandedCategoryIds());
    if (next.has(categoryId)) {
      next.delete(categoryId);
    } else {
      next.add(categoryId);
    }
    this.expandedCategoryIds.set(next);
  }

  openCreateGroup(): void {
    this.activeGroupId.set(null);
    this.activeCategoryId.set(null);
    this.modalName.set('');
    this.modalMode.set('create-group');
  }

  openEditGroup(group: ReportingGroup, event?: Event): void {
    event?.stopPropagation();
    this.activeGroupId.set(group.id);
    this.activeCategoryId.set(null);
    this.modalName.set(group.name);
    this.modalMode.set('edit-group');
  }

  openAddCategory(group: ReportingGroup, event?: Event): void {
    event?.stopPropagation();
    this.activeGroupId.set(group.id);
    this.activeCategoryId.set(null);
    this.modalName.set('');
    this.modalMode.set('add-category');
    this.ensureGroupExpanded(group.id);
  }

  openEditCategory(
    group: ReportingGroup,
    category: ReportingGroupCategory,
    event?: Event
  ): void {
    event?.stopPropagation();
    this.activeGroupId.set(group.id);
    this.activeCategoryId.set(category.id);
    this.modalName.set(category.name);
    this.modalMode.set('edit-category');
  }

  openAssignItems(
    group: ReportingGroup,
    category: ReportingGroupCategory,
    event?: Event
  ): void {
    event?.stopPropagation();
    this.activeGroupId.set(group.id);
    this.activeCategoryId.set(category.id);
    this.modalName.set('');
    this.catalogSearch.set('');
    this.selectedItemIds.set(
      new Set(category.items.map((item) => String(item.id)))
    );
    this.assignedItemIds.set(
      new Set(category.items.map((item) => String(item.id)))
    );
    this.modalMode.set('assign-items');
    this.ensureGroupExpanded(group.id);
    this.ensureCategoryExpanded(category.id);
    this.loadCatalogItems();
  }

  closeModal(): void {
    this.modalMode.set(null);
    this.modalSaving.set(false);
    this.modalName.set('');
    this.activeGroupId.set(null);
    this.activeCategoryId.set(null);
    this.catalogSearch.set('');
    this.selectedItemIds.set(new Set());
  }

  saveModal(): void {
    const mode = this.modalMode();
    if (!mode || mode === 'assign-items') {
      return;
    }

    const name = this.modalName().trim();
    if (!name) {
      this.toastr.error(
        mode.includes('category') ? 'Category name is required.' : 'Group name is required.'
      );
      return;
    }

    this.modalSaving.set(true);

    let request$: import('rxjs').Observable<unknown>;

    if (mode === 'create-group') {
      request$ = this.reportingGroupService.createGroup(name);
    } else if (mode === 'edit-group') {
      const groupId = this.activeGroupId();
      if (!groupId) {
        this.modalSaving.set(false);
        return;
      }
      request$ = this.reportingGroupService.updateGroup(groupId, name);
    } else if (mode === 'add-category') {
      const groupId = this.activeGroupId();
      if (!groupId) {
        this.modalSaving.set(false);
        return;
      }
      request$ = this.reportingGroupService.addCategory(groupId, name);
    } else if (mode === 'edit-category') {
      const categoryId = this.activeCategoryId();
      if (!categoryId) {
        this.modalSaving.set(false);
        return;
      }
      request$ = this.reportingGroupService.updateCategory(categoryId, name);
    } else {
      this.modalSaving.set(false);
      return;
    }

    request$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.toastr.success(
            mode.includes('group')
              ? (mode === 'create-group' ? 'Reporting group created' : 'Reporting group updated')
              : (mode === 'add-category' ? 'Category added' : 'Category updated')
          );
          this.closeModal();

          // Create Group: insert the new row at the top — avoid a full listing reload/flash.
          if (mode === 'create-group') {
            const appended = this.reportingGroupService.tryAppendCreatedGroup(
              response,
              name,
            );
            if (!appended) {
              this.loadReportingGroups(1, name);
              return;
            }
            if (this.page() !== 1) {
              this.page.set(1);
            }
            this.total.update((count) => count + 1);
            this.lastPage.set(
              Math.max(1, Math.ceil(this.total() / this.pageSize())),
            );
            return;
          }

          this.loadReportingGroups(this.page());
        },
        error: (error: unknown) => {
          this.modalSaving.set(false);
          const message =
            error && typeof error === 'object' && 'error' in error
              ? (error as { error?: { message?: string } }).error?.message
              : undefined;
          this.toastr.error(message || 'Unable to save changes');
        },
      });
  }

  saveAssignedItems(): void {
    const categoryId = this.activeCategoryId();
    if (!categoryId) {
      return;
    }

    const selected = this.selectedItemIds();
    const itemIds = this.catalogItems()
      .filter((item) => selected.has(String(item.id)))
      .map((item) => item.id);

    // Keep previously assigned items that may no longer be in the catalog page.
    const groupId = this.activeGroupId();
    if (groupId) {
      const existing =
        this.reportingGroupService
          .getGroupById(groupId)
          ?.categories.find((category) => category.id === categoryId)?.items ?? [];

      for (const item of existing) {
        if (selected.has(String(item.id)) && !itemIds.some((id) => String(id) === String(item.id))) {
          itemIds.push(item.id);
        }
      }
    }

    this.modalSaving.set(true);

    this.reportingGroupService
      .assignItemsToCategory(categoryId, itemIds)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.toastr.success('Items assigned successfully');
          this.closeModal();
          this.loadReportingGroups();
        },
        error: (error: unknown) => {
          this.modalSaving.set(false);
          const message =
            error && typeof error === 'object' && 'error' in error
              ? (error as { error?: { message?: string } }).error?.message
              : undefined;
          this.toastr.error(message || 'Unable to assign items');
        },
      });
  }

  confirmDeleteGroup(group: ReportingGroup, event?: Event): void {
    event?.stopPropagation();
    this.pendingDelete = {
      type: 'group',
      groupId: group.id,
      label: group.name,
    };
    this.deleteConfirmDescription.set(
      `Delete reporting group "${group.name}"? Categories and item assignments under it will also be removed.`
    );
    this.showDeleteConfirm.set(true);
  }

  confirmDeleteCategory(
    group: ReportingGroup,
    category: ReportingGroupCategory,
    event?: Event
  ): void {
    event?.stopPropagation();
    this.pendingDelete = {
      type: 'category',
      groupId: group.id,
      categoryId: category.id,
      label: category.name,
    };
    this.deleteConfirmDescription.set(
      `Delete category "${category.name}"? Assigned items will be removed from this category.`
    );
    this.showDeleteConfirm.set(true);
  }

  confirmRemoveItem(
    group: ReportingGroup,
    category: ReportingGroupCategory,
    item: ReportingGroupAssignedItem,
    event?: Event
  ): void {
    event?.stopPropagation();
    this.pendingDelete = {
      type: 'item',
      groupId: group.id,
      categoryId: category.id,
      itemId: item.id,
      label: item.name,
    };
    this.deleteConfirmDescription.set(
      `Remove item "${item.name}" from this category?`
    );
    this.showDeleteConfirm.set(true);
  }

  onConfirmDelete(): void {
    const pending = this.pendingDelete;
    this.showDeleteConfirm.set(false);
    this.deleteConfirmDescription.set('');
    this.pendingDelete = null;

    if (!pending) {
      return;
    }

    let request$: import('rxjs').Observable<unknown> | null = null;

    if (pending.type === 'group') {
      request$ = this.reportingGroupService.deleteGroup(pending.groupId);
    } else if (pending.type === 'category' && pending.categoryId) {
      request$ = this.reportingGroupService.deleteCategory(pending.categoryId);
    } else if (pending.type === 'item' && pending.categoryId && pending.itemId != null) {
      request$ = this.reportingGroupService.removeItemsFromCategory(
        pending.categoryId,
        [pending.itemId]
      );
    }

    if (!request$) {
      return;
    }

    request$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          const messages: Record<string, string> = {
            group: 'Reporting group deleted',
            category: 'Category deleted',
            item: 'Item removed from category',
          };
          this.toastr.success(messages[pending.type]);
          const pageEmpty =
            pending.type === 'group' && this.groups().length <= 1;
          if (pageEmpty && this.page() > 1) {
            this.loadReportingGroups(this.page() - 1);
          } else {
            this.loadReportingGroups(this.page());
          }
        },
        error: (error: unknown) => {
          const message =
            error && typeof error === 'object' && 'error' in error
              ? (error as { error?: { message?: string } }).error?.message
              : undefined;
          this.toastr.error(message || 'Unable to delete');
        },
      });
  }

  closeDeleteConfirm(): void {
    this.showDeleteConfirm.set(false);
    this.deleteConfirmDescription.set('');
    this.pendingDelete = null;
  }

  toggleCatalogItem(itemId: number | string): void {
    const next = new Set(this.selectedItemIds());
    const key = String(itemId);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }
    this.selectedItemIds.set(next);
  }

  isCatalogItemSelected(itemId: number | string): boolean {
    return this.selectedItemIds().has(String(itemId));
  }

  isItemAssigned(itemId: number | string): boolean {
    return this.assignedItemIds().has(String(itemId));
  }

  trackByGroupId(_: number, group: ReportingGroup): string {
    return group.id;
  }

  trackByCategoryId(_: number, category: ReportingGroupCategory): string {
    return category.id;
  }

  trackByItemId(_: number, item: ReportingGroupAssignedItem): string {
    return String(item.id);
  }

  /**
   * @param promoteName When set (e.g. after create), move that group to the top
   * after load so API sort order does not leave it at the bottom.
   */
  private loadReportingGroups(page = this.page(), promoteName?: string): void {
    this.loading.set(true);
    this.reportingGroupService
      .loadGroups(page, this.pageSize(), this.groupSearch())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.loading.set(false);
          this.total.set(result.meta.total);
          this.page.set(result.meta.page);
          this.lastPage.set(result.meta.lastPage);
          if (promoteName) {
            this.reportingGroupService.promoteGroupToTop(promoteName);
          }
        },
        error: () => {
          this.loading.set(false);
          this.total.set(0);
          this.page.set(1);
          this.lastPage.set(1);
          this.toastr.error('Failed to load reporting groups');
        },
      });
  }

  private ensureGroupExpanded(groupId: string): void {
    const next = new Set(this.expandedGroupIds());
    next.add(groupId);
    this.expandedGroupIds.set(next);
  }

  private ensureCategoryExpanded(categoryId: string): void {
    const next = new Set(this.expandedCategoryIds());
    next.add(categoryId);
    this.expandedCategoryIds.set(next);
  }

  private loadCatalogItems(): void {
    if (this.catalogItems().length > 0) {
      return;
    }

    this.catalogLoading.set(true);

    const schema$ = this.formStorageService.loadForm('items').pipe(
      catchError(() => of(null))
    );

    forkJoin({
      items: this.itemService.getItems(1, 500),
      schema: schema$,
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ items, schema }) => {
          const itemNameKey = this.resolveItemNameKey(
            (schema?.fields || []) as DynamicField[]
          );
          const records = this.extractRecords(items);

          this.catalogItems.set(
            records
              .map((record) => this.toCatalogItem(record, itemNameKey))
              .filter((item): item is CatalogItem => !!item)
          );
          this.catalogLoading.set(false);
        },
        error: () => {
          this.catalogItems.set([]);
          this.catalogLoading.set(false);
          this.toastr.error('Failed to load existing items');
        },
      });
  }

  private extractRecords(response: unknown): Record<string, unknown>[] {
    if (Array.isArray(response)) {
      return response as Record<string, unknown>[];
    }

    if (!response || typeof response !== 'object') {
      return [];
    }

    const record = response as Record<string, unknown>;
    for (const key of ['data', 'results', 'items']) {
      const nested = record[key];
      if (Array.isArray(nested)) {
        return nested as Record<string, unknown>[];
      }
    }

    return [];
  }

  private resolveItemNameKey(fields: DynamicField[]): string {
    const labelMatches = (...labels: string[]) =>
      (field: DynamicField) =>
        labels.includes(String(field.label ?? '').trim().toLowerCase());

    const nameField =
      fields.find((field) => field.name === 'name') ||
      fields.find((field) => field.name === 'item_name') ||
      fields.find(labelMatches('name')) ||
      fields.find(labelMatches('item name'));

    if (!nameField) {
      return '';
    }

    return nameField.id || nameField.name || '';
  }

  private toCatalogItem(
    record: Record<string, unknown>,
    itemNameKey: string
  ): CatalogItem | null {
    const id = record['id'] ?? record['_id'];
    if (id == null || id === '') {
      return null;
    }

    const name = this.resolveItemName(record, itemNameKey);

    return {
      id: id as number | string,
      name: typeof name === 'string' && name.trim() ? name.trim() : `Item ${id}`,
    };
  }

  private resolveItemName(
    record: Record<string, unknown>,
    itemNameKey: string
  ): unknown {
    if (itemNameKey) {
      const value = record[itemNameKey];
      if (typeof value === 'string' && value.trim()) {
        return value;
      }
    }

    const nameCandidates = [
      record['name'],
      record['title'],
      record['itemName'],
      record['item_name'],
      record['label'],
    ];

    return nameCandidates.find(
      (value) => typeof value === 'string' && value.trim()
    );
  }
}
