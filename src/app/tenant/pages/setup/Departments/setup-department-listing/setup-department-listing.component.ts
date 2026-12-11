import { Component, HostListener, OnDestroy, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { Subscription } from 'rxjs';
import { PERMISSIONS } from '../../../../../constants/permissions';
import { Department } from '../../../../../interfaces/department';
import {
  BulkSelectionState,
  toNumericIds,
} from '../../../../../shared/dynamic-listing/bulk-selection.state';
import { DEFAULT_PAGE_SIZE } from '../../../../../shared/dynamic-listing/page-size.utils';
import {
  GlobalFilterField,
  GlobalFilterValue,
} from '../../../../../shared/global-filter/global-filter.types';
import { TenantDepartmentService } from '../../../../../services/tenant-department.service';
import { TenantPermissionService } from '../../../../../services/tenant-permission.service';

type ActiveFilterValue = '' | 'true' | 'false';

@Component({
  selector: 'app-setup-department-listing',
  standalone: false,
  templateUrl: './setup-department-listing.component.html',
  styleUrl: './setup-department-listing.component.scss',
})
export class SetupDepartmentListingComponent implements OnInit, OnDestroy {
  private readonly permissionService = inject(TenantPermissionService);
  private readonly departmentService = inject(TenantDepartmentService);
  private readonly router = inject(Router);
  private readonly toastr = inject(ToastrService);

  readonly canCreate = this.permissionService.hasPermissionName(PERMISSIONS.DEPARTMENTS.CREATE);
  readonly canEdit = this.permissionService.hasPermissionName(PERMISSIONS.DEPARTMENTS.EDIT);
  readonly canDelete = this.permissionService.hasPermissionName(PERMISSIONS.DEPARTMENTS.DELETE);

  departments: Department[] = [];
  isLoading = false;
  deleting = false;
  page = 1;
  lastPage = 1;
  total = 0;
  pageSize = DEFAULT_PAGE_SIZE;

  searchQuery = '';
  activeFilter: ActiveFilterValue = '';

  /** Same Active select pattern as Users/Items/Vendors Setup listings. */
  readonly listingFilterFields: GlobalFilterField[] = [
    {
      key: 'search',
      label: 'Search',
      type: 'text',
      placeholder: 'Search by name or description',
    },
    {
      key: 'is_active',
      label: 'Active',
      type: 'select',
      placeholder: 'All statuses',
      standaloneSelect: true,
      options: [
        { id: 'true', name: 'Active', value: 'true' },
        { id: 'false', name: 'Inactive', value: 'false' },
      ],
    },
  ];

  bulkSelection = new BulkSelectionState();
  showDeleteConfirmModal = false;
  showBulkDeleteConfirmModal = false;
  private pendingDeleteId: number | null = null;
  private pendingDeleteName = '';

  openMenuId: number | null = null;
  /** Fixed-position row menu (escapes table overflow clipping). */
  menuTop = 0;
  menuLeft = 0;

  /** Row ids currently saving an Active toggle. */
  private readonly togglingActiveIds = new Set<number>();

  private loadSub: Subscription | null = null;

  get deleteConfirmDescription(): string {
    const name = this.pendingDeleteName.trim();
    const label = name ? `"${name}"` : 'this department';
    return `Are you sure you want to delete ${label}? This action cannot be undone.`;
  }

  get bulkDeleteConfirmDescription(): string {
    const count = this.bulkSelection.count();
    return `Delete ${count} selected department${count === 1 ? '' : 's'}? This action cannot be undone.`;
  }

  ngOnInit(): void {
    this.loadDepartments();
  }

  ngOnDestroy(): void {
    this.loadSub?.unsubscribe();
  }

  loadDepartments(page: number = this.page): void {
    this.isLoading = true;
    this.loadSub?.unsubscribe();

    const params: {
      page: number;
      limit: number;
      search?: string;
      is_active?: boolean;
    } = {
      page,
      limit: this.pageSize,
    };

    const search = this.searchQuery.trim();
    if (search) {
      params.search = search;
    }

    if (this.activeFilter === 'true') {
      params.is_active = true;
    } else if (this.activeFilter === 'false') {
      params.is_active = false;
    }

    this.loadSub = this.departmentService.getDepartments(params).subscribe({
      next: (res) => {
        this.departments = Array.isArray(res?.data) ? res.data : [];
        this.total = Number(res?.meta?.total) || 0;
        this.page = Number(res?.meta?.page) || page;
        this.lastPage = Number(res?.meta?.lastPage) || 1;
        this.isLoading = false;
      },
      error: (err) => {
        this.departments = [];
        this.total = 0;
        this.isLoading = false;
        this.bulkSelection.clear();
        this.toastr.error(err?.error?.message || 'Failed to load departments');
      },
    });
  }

  onListingFilterSearch(raw: GlobalFilterValue): void {
    this.searchQuery = String(raw['search'] ?? '').trim();
    const activeRaw = raw['is_active'];
    if (activeRaw === true || activeRaw === 'true') {
      this.activeFilter = 'true';
    } else if (activeRaw === false || activeRaw === 'false') {
      this.activeFilter = 'false';
    } else {
      this.activeFilter = '';
    }
    this.bulkSelection.clear();
    this.page = 1;
    this.loadDepartments(1);
  }

  onListingFilterClear(): void {
    this.searchQuery = '';
    this.activeFilter = '';
    this.bulkSelection.clear();
    this.page = 1;
    this.loadDepartments(1);
  }

  prevPage(): void {
    if (this.page > 1) {
      this.bulkSelection.clear();
      this.loadDepartments(this.page - 1);
    }
  }

  nextPage(): void {
    if (this.page < this.lastPage) {
      this.bulkSelection.clear();
      this.loadDepartments(this.page + 1);
    }
  }

  onPageSizeChange(size: number): void {
    if (!size || size === this.pageSize) {
      return;
    }
    this.pageSize = size;
    this.page = 1;
    this.bulkSelection.clear();
    this.loadDepartments(1);
  }

  goToCreate(): void {
    this.router.navigate(['/departments', 'create']);
  }

  goToEdit(id: number): void {
    this.openMenuId = null;
    this.router.navigate(['/departments', 'edit', id]);
  }

  positionsCount(dept: Department): number | null {
    const numeric = dept?.positions_count;
    if (typeof numeric === 'number' && Number.isFinite(numeric)) {
      return numeric;
    }
    if (Array.isArray(dept?.positions)) {
      return dept.positions.length;
    }
    return null;
  }

  positionsLabel(dept: Department): string {
    const count = this.positionsCount(dept);
    if (count == null) {
      return '—';
    }
    return count === 1 ? '1 position' : `${count} positions`;
  }

  descriptionLabel(dept: Department): string {
    const text = String(dept?.description ?? '').trim();
    return text || '—';
  }

  isActive(dept: Department): boolean {
    return dept?.is_active === true;
  }

  isTogglingActive(dept: Department): boolean {
    const id = Number(dept?.id);
    return Number.isFinite(id) && this.togglingActiveIds.has(id);
  }

  onActiveToggle(dept: Department, event: Event): void {
    event.stopPropagation();
    if (!this.canEdit) {
      return;
    }

    const id = Number(dept?.id);
    if (!Number.isFinite(id) || id <= 0 || this.togglingActiveIds.has(id)) {
      return;
    }

    const previous = this.isActive(dept);
    const next = !previous;

    // Optimistic UI
    dept.is_active = next;
    this.togglingActiveIds.add(id);

    this.departmentService.updateDepartment(id, { is_active: next }).subscribe({
      next: () => {
        this.togglingActiveIds.delete(id);
      },
      error: (err) => {
        dept.is_active = previous;
        this.togglingActiveIds.delete(id);
        this.toastr.error(err?.error?.message || 'Failed to update active status');
      },
    });
  }

  openDeleteConfirm(dept: Department): void {
    const id = Number(dept?.id);
    if (!Number.isFinite(id) || id <= 0) {
      return;
    }
    this.pendingDeleteId = id;
    this.pendingDeleteName = String(dept?.name || '').trim();
    this.openMenuId = null;
    this.showDeleteConfirmModal = true;
  }

  closeDeleteConfirmModal(): void {
    this.showDeleteConfirmModal = false;
    this.pendingDeleteId = null;
    this.pendingDeleteName = '';
  }

  onConfirmDelete(): void {
    const id = this.pendingDeleteId;
    this.closeDeleteConfirmModal();
    if (!id) {
      return;
    }
    this.deleteDepartment(id);
  }

  deleteDepartment(id: number): void {
    this.deleting = true;
    this.departmentService.deleteDepartment(id).subscribe({
      next: () => {
        this.toastr.success('Department deleted successfully');
        this.deleting = false;
        this.bulkSelection.clear();
        this.reloadAfterDelete(this.departments.length <= 1);
      },
      error: (err) => {
        this.deleting = false;
        this.toastr.error(err?.error?.message || 'Failed to delete department');
      },
    });
  }

  isSelected(dept: Department): boolean {
    const id = Number(dept?.id);
    return !Number.isNaN(id) && this.bulkSelection.isSelected(id);
  }

  toggleSelect(dept: Department): void {
    const id = Number(dept?.id);
    if (!Number.isNaN(id)) {
      this.bulkSelection.toggle(id);
    }
  }

  selectableIds(): number[] {
    return toNumericIds(this.departments.map((dept) => dept?.id));
  }

  isAllSelected(): boolean {
    return this.bulkSelection.isAllSelected(this.selectableIds());
  }

  isIndeterminate(): boolean {
    return this.bulkSelection.isIndeterminate(this.selectableIds());
  }

  toggleSelectAll(): void {
    this.bulkSelection.toggleAll(this.selectableIds());
  }

  openBulkDeleteConfirm(): void {
    if (!this.bulkSelection.hasSelection()) {
      return;
    }
    this.showBulkDeleteConfirmModal = true;
  }

  closeBulkDeleteConfirmModal(): void {
    this.showBulkDeleteConfirmModal = false;
  }

  onConfirmBulkDelete(): void {
    const ids = [...this.bulkSelection.selectedIds()];
    if (!ids.length) {
      return;
    }

    const allVisibleSelected =
      this.departments.length > 0 && this.bulkSelection.count() === this.departments.length;

    this.closeBulkDeleteConfirmModal();
    this.deleting = true;

    this.departmentService.bulkDeleteDepartments(ids).subscribe({
      next: () => {
        this.toastr.success('Departments deleted successfully');
        this.bulkSelection.clear();
        this.deleting = false;
        this.reloadAfterDelete(allVisibleSelected);
      },
      error: (err) => {
        this.deleting = false;
        this.toastr.error(err?.error?.message || 'Failed to delete departments');
      },
    });
  }

  private reloadAfterDelete(pageEmpty: boolean): void {
    if (pageEmpty && this.page > 1) {
      this.loadDepartments(this.page - 1);
    } else {
      this.loadDepartments(this.page);
    }
  }

  @HostListener('document:click')
  closeRowMenu(): void {
    this.openMenuId = null;
  }

  toggleRowMenu(deptId: number, event: Event): void {
    event.stopPropagation();
    if (this.openMenuId === deptId) {
      this.openMenuId = null;
      return;
    }

    const target = event.currentTarget as HTMLElement | null;
    const rect = target?.getBoundingClientRect();
    const menuWidth = 192;
    const menuHeight = 120;
    const gap = 6;
    const margin = 8;

    let top = (rect?.bottom ?? 0) + gap;
    const above = (rect?.top ?? 0) - gap - menuHeight;
    if (top + menuHeight > window.innerHeight - margin && above >= margin) {
      top = above;
    }

    let left = (rect?.right ?? 0) - menuWidth;
    left = Math.min(left, window.innerWidth - menuWidth - margin);
    left = Math.max(margin, left);

    this.menuTop = top;
    this.menuLeft = left;
    this.openMenuId = deptId;
  }

  openMenuDepartment(): Department | null {
    if (this.openMenuId == null) {
      return null;
    }
    return this.departments.find((dept) => dept.id === this.openMenuId) ?? null;
  }
}
