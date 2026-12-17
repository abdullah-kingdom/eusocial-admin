import { Component, HostListener, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TenantJobPositionService } from '../../../../../services/tenant-job-position.service';
import { TenantDepartmentService } from '../../../../../services/tenant-department.service';
import { ToastrService } from 'ngx-toastr';
import { environment } from '../../../../../../environments/environment.prod';
import { BulkSelectionState, toNumericIds } from '../../../../../shared/dynamic-listing/bulk-selection.state';
import {
  GlobalFilterField,
  GlobalFilterValue,
} from '../../../../../shared/global-filter/global-filter.types';
import { TenantPermissionService } from '../../../../../services/tenant-permission.service';
import { PERMISSIONS } from '../../../../../constants/permissions';

/** Single permission under a module (new API shape). */
export interface JobPositionPermissionItem {
  id: number;
  name: string;
}

/** Module + its permissions (new API shape). */
export interface JobPositionPermissionGroup {
  module: {
    name: string;
  };
  permissions: JobPositionPermissionItem[];
}

@Component({
  selector: 'app-setup-job-position-listing',
  standalone: false,
  templateUrl: './setup-job-position-listing.component.html',
  styleUrl: './setup-job-position-listing.component.scss',
})
export class SetupJobPositionListingComponent {
  private readonly permissionService = inject(TenantPermissionService);

  readonly canCreate = this.permissionService.hasPermissionName(PERMISSIONS.JOB_POSITIONS.CREATE);
  readonly canEdit = this.permissionService.hasPermissionName(PERMISSIONS.JOB_POSITIONS.EDIT);
  readonly canDelete = this.permissionService.hasPermissionName(PERMISSIONS.JOB_POSITIONS.DELETE);
  jobPositions: any[] = [];
  isLoading = false;
  page = 1;
  lastPage = 1;
  total = 0;
  filters: any = {};
  filterFields = [
    {
      key: 'name',
      label: 'Name',
      type: 'text',
      placeholder: 'Search job positions',
    },
  ];
  private defaultLimit = environment.limit;

  bulkSelection = new BulkSelectionState();
  deleting = false;
  showDeleteConfirmModal = false;
  showBulkDeleteConfirmModal = false;
  private pendingDeleteId: number | null = null;
  private pendingDeleteName = '';

  /** Display-only row menu. Does not change list data. */
  openMenuId: number | null = null;
  menuTop = 0;
  menuLeft = 0;

  /** Client-side label filter over the current page. Name search still uses the API. */
  departmentFilter = '';
  /** Department names for the filter dropdown (from Departments API when available). */
  private departmentFilterOptions: string[] = [];

  private readonly tenantDepartment = inject(TenantDepartmentService);

  /**
   * Stable fields reference for app-global-filter.
   * A getter that returns a new array each CD cycle retriggers the filter
   * fields effect and immediately closes the Department dropdown.
   */
  readonly listingFilterFields: GlobalFilterField[] = [
    {
      key: 'name',
      label: 'Name',
      type: 'text',
      placeholder: 'Search positions',
    },
    {
      key: 'department',
      label: 'Department',
      type: 'select',
      placeholder: 'All departments',
      standaloneSelect: true,
      options: [],
    },
  ];

  get deleteConfirmDescription(): string {
    const name = this.pendingDeleteName.trim();
    const label = name ? `"${name}"` : 'this job position';
    return `Are you sure you want to delete ${label}? This action cannot be undone.`;
  }

  get bulkDeleteConfirmDescription(): string {
    const count = this.bulkSelection.count();
    return `Delete ${count} selected job position${count === 1 ? '' : 's'}? This action cannot be undone.`;
  }

  constructor( private tenantJobPosition: TenantJobPositionService, private router: Router, private toastr: ToastrService) {}

  ngOnInit(): void {
    this.loadDepartmentFilterOptions();
    this.loadJobPositions();
  }

  private loadDepartmentFilterOptions(): void {
    this.tenantDepartment.getDepartments({ page: 1, limit: 100 }).subscribe({
      next: (res) => {
        const names = (Array.isArray(res?.data) ? res.data : [])
          .map((dept) => String(dept?.name ?? '').trim())
          .filter(Boolean);
        this.departmentFilterOptions = [...new Set(names)].sort((a, b) =>
          a.localeCompare(b),
        );
        this.syncDepartmentFilterOptions();
      },
      error: () => {
        // Fall back to names derived from the current job-position page.
        this.departmentFilterOptions = [];
        this.syncDepartmentFilterOptions();
      },
    });
  }

  /** Mutate options in place so the global-filter fields input keeps a stable reference. */
  private syncDepartmentFilterOptions(): void {
    const departmentField = this.listingFilterFields.find(
      (field) => field.key === 'department',
    );
    if (!departmentField) {
      return;
    }
    departmentField.options = this.departmentOptions().map((name) => ({
      id: name,
      name,
      value: name,
    }));
  }

  /**
   * Map `job.permissions` to module groups for the listing column.
   * Supports the new nested API response; safely ignores empty modules.
   */
  getPermissionGroups(job: any): JobPositionPermissionGroup[] {
    const raw = Array.isArray(job?.permissions) ? job.permissions : [];
    if (!raw.length) {
      return [];
    }

    const first = raw[0];

    // New shape: [{ module: { name }, permissions: [{ id, name }] }]
    if (first?.module != null && Array.isArray(first?.permissions)) {
      return raw
        .map((group: any) => {
          const moduleName = String(
            group?.module?.name ?? group?.module ?? '',
          ).trim();
          const permissions = (Array.isArray(group?.permissions) ? group.permissions : [])
            .map((perm: any) => ({
              id: Number(perm?.id),
              name: String(perm?.name ?? '').trim(),
            }))
            .filter(
              (perm: JobPositionPermissionItem) =>
                !!perm.name && Number.isFinite(perm.id) && perm.id > 0,
            );

          return {
            module: { name: moduleName },
            permissions,
          } as JobPositionPermissionGroup;
        })
        .filter(
          (group: JobPositionPermissionGroup) =>
            !!group.module.name && group.permissions.length > 0,
        );
    }

    // Legacy flat shape: [{ id, name }] — keep listing usable during transition
    const flatPermissions = raw
      .map((perm: any) => ({
        id: Number(perm?.id),
        name: String(perm?.name ?? '').trim(),
      }))
      .filter(
        (perm: JobPositionPermissionItem) =>
          !!perm.name && Number.isFinite(perm.id) && perm.id > 0,
      );

    if (!flatPermissions.length) {
      return [];
    }

    return [
      {
        module: { name: 'Permissions' },
        permissions: flatPermissions,
      },
    ];
  }

  trackPermissionGroup(_index: number, group: JobPositionPermissionGroup): string {
    return group?.module?.name || String(_index);
  }

  trackPermission(_index: number, perm: JobPositionPermissionItem): number | string {
    return perm?.id ?? _index;
  }

  getPermissionCount(job: any): number {
    return this.getPermissionGroups(job).reduce(
      (total, group) => total + group.permissions.length,
      0,
    );
  }

  /** First few permission names for the compact cell preview. */
  getPermissionPreview(job: any, limit: number = 3): string[] {
    const names: string[] = [];
    for (const group of this.getPermissionGroups(job)) {
      for (const perm of group.permissions) {
        if (names.length >= limit) {
          return names;
        }
        names.push(perm.name);
      }
    }
    return names;
  }

  // ── Permissions detail modal (UI only) ─────────────────────────

  permissionsModalOpen = false;
  permissionsModalTitle = '';
  permissionsModalGroups: JobPositionPermissionGroup[] = [];
  permissionsModalSearch = '';

  get filteredPermissionsModalGroups(): JobPositionPermissionGroup[] {
    const query = this.permissionsModalSearch.trim().toLowerCase();
    if (!query) {
      return this.permissionsModalGroups;
    }

    return this.permissionsModalGroups
      .map((group) => {
        const moduleMatch = group.module.name.toLowerCase().includes(query);
        const permissions = moduleMatch
          ? group.permissions
          : group.permissions.filter((perm) =>
              perm.name.toLowerCase().includes(query),
            );
        return { ...group, permissions };
      })
      .filter((group) => group.permissions.length > 0);
  }

  get permissionsModalTotalCount(): number {
    return this.permissionsModalGroups.reduce(
      (total, group) => total + group.permissions.length,
      0,
    );
  }

  openPermissionsModal(job: any, event?: Event): void {
    event?.stopPropagation();
    const groups = this.getPermissionGroups(job);
    if (!groups.length) {
      return;
    }

    this.permissionsModalTitle = String(job?.name || 'Job Position').trim() || 'Job Position';
    this.permissionsModalGroups = groups;
    this.permissionsModalSearch = '';
    this.permissionsModalOpen = true;
  }

  closePermissionsModal(): void {
    this.permissionsModalOpen = false;
    this.permissionsModalTitle = '';
    this.permissionsModalGroups = [];
    this.permissionsModalSearch = '';
  }

  onPermissionsModalSearch(event: Event): void {
    this.permissionsModalSearch = (event.target as HTMLInputElement).value;
  }

  // 🔹 Fetch all job positions
  loadJobPositions(page: number = 1) {

    this.isLoading = true;
     const activeFilters = Object.fromEntries(
      Object.entries(this.filters).filter(([_, value]) => value)
    );

     const apiCall = Object.keys(activeFilters).length
    ? this.tenantJobPosition.searchJobPositions(activeFilters, this.defaultLimit)
    : this.tenantJobPosition.getJobPositions(page, this.defaultLimit);

    apiCall.subscribe({
      next: (res) => {
        this.jobPositions = res.data;
        this.total = Number(res?.meta?.total) || 1;
        this.page = Number(res?.meta?.page) || 1;
        this.lastPage = Number(res?.meta?.lastPage) || 1;
        this.isLoading = false;
        this.syncDepartmentFilterOptions();
      },
      error: () => {
        this.jobPositions = [];
        this.total = 0;
        this.syncDepartmentFilterOptions();
        this.isLoading = false;
        this.bulkSelection.clear();
      },
    });

    // this.tenantJobPosition.getJobPositions(page).subscribe({

    //   next: (res: any) => {

    //     const rows = Array.isArray(res?.data)
    //       ? res.data
    //       : [];

    //     this.jobPositions = [...rows].sort((a: any, b: any) => {

    //       const aTime = a?.created_at
    //         ? new Date(a.created_at).getTime()
    //         : 0;

    //       const bTime = b?.created_at
    //         ? new Date(b.created_at).getTime()
    //         : 0;

    //       if (aTime && bTime && aTime !== bTime) {
    //         return bTime - aTime;
    //       }

    //       return (b?.id || 0) - (a?.id || 0);
    //     });

    //     this.total = Number(res?.meta?.total || 0);
    //     this.page = Number(res?.meta?.page || 1);
    //     this.lastPage = Number(res?.meta?.lastPage || 1);

    //     this.isLoading = false;
    //   },

    //   error: () => {

    //     this.isLoading = false;
    //     alert('Failed to load job positions');
    //   }
    // });
  }



//   deleteJob(id: number) {

//   const confirmDelete = confirm('Are you sure you want to delete this job position?');

//   if (!confirmDelete) return;

//   this.isLoading = true;

//   this.tenantJobPosition.deleteJobPosition(id).subscribe({
//     next: () => {
//       this.isLoading = false;

//       // Remove from UI instantly (no reload needed)
//       this.jobPositions = this.jobPositions.filter(job => job.id !== id);

//       // alert('Deleted successfully');
//       this.toastr.success('Job deleted successfully');
//     },
//     error: (err) => {
//       this.isLoading = false;
//       alert('Delete failed');
//       this.toastr.error(err?.error?.message || 'Failed to delete Job');
//     }
//   });
// }

  openDeleteConfirm(job: any): void {
    const id = Number(job?.id);
    if (!Number.isFinite(id) || id <= 0) {
      return;
    }

    this.pendingDeleteId = id;
    this.pendingDeleteName = String(job?.name || '').trim();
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
    this.deleteJob(id);
  }

deleteJob(id: number) {

  this.deleting = true;

  this.tenantJobPosition.deleteJobPosition(id).subscribe({
    next: () => {

      this.toastr.success('Job deleted successfully');

      this.deleting = false;

      this.bulkSelection.clear();

      this.jobPositions = this.jobPositions.filter(job => job.id !== id);

      if (this.jobPositions.length === 0 && this.page > 1) {

        this.tenantJobPosition.getJobPositions(this.page - 1)
          .subscribe((res: any) => {
            this.jobPositions = res?.data || [];
            this.page = res?.meta?.page || 1;
            this.lastPage = res?.meta?.lastPage || 1;
          });

      } else {

        this.tenantJobPosition.getJobPositions(this.page)
          .subscribe((res: any) => {
            this.jobPositions = res?.data || [];
          });

      }

    },

    error: (err) => {
      this.deleting = false;
      this.toastr.error(err?.error?.message || 'Failed to delete Job');
    }
  });
}

  isSelected(job: any): boolean {
    const id = Number(job?.id);
    return !Number.isNaN(id) && this.bulkSelection.isSelected(id);
  }

  toggleSelect(job: any): void {
    const id = Number(job?.id);
    if (!Number.isNaN(id)) {
      this.bulkSelection.toggle(id);
    }
  }

  selectableJobPositionIds(): number[] {
    return toNumericIds(this.visibleJobPositions().map((job) => job?.id));
  }

  isAllSelected(): boolean {
    return this.bulkSelection.isAllSelected(this.selectableJobPositionIds());
  }

  isIndeterminate(): boolean {
    return this.bulkSelection.isIndeterminate(this.selectableJobPositionIds());
  }

  toggleSelectAll(): void {
    this.bulkSelection.toggleAll(this.selectableJobPositionIds());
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
      this.jobPositions.length > 0 && this.bulkSelection.count() === this.jobPositions.length;

    this.closeBulkDeleteConfirmModal();
    this.deleting = true;

    this.tenantJobPosition.bulkDeleteJobPositions(ids).subscribe({
      next: () => {
        this.toastr.success('Job positions deleted successfully');
        this.bulkSelection.clear();
        this.deleting = false;
        this.reloadAfterDelete(allVisibleSelected);
      },
      error: (err) => {
        this.deleting = false;
        this.toastr.error(err?.error?.message || 'Failed to delete job positions');
      },
    });
  }

  private reloadAfterDelete(pageEmpty: boolean): void {
    if (pageEmpty && this.page > 1) {
      this.loadJobPositions(this.page - 1);
    } else {
      this.loadJobPositions(this.page);
    }
  }

  goToCreate() {
    this.router.navigate(['/job-position', 'create']);
  }

  // 🔹 Navigate to Edit
  goToEdit(id: number) {
    // this.router.navigate(['/tenant/eusocial/job-position/edit', id]);
    this.router.navigate(['/job-position', 'edit', id]);
  }

  getDescription(job: any): string {
    return (
      job?.comment_description ||
      job?.description ||
      job?.comment ||
      '-'
    );
  }

  prevPage(): void {

  if (this.page > 1) {
    this.bulkSelection.clear();
    this.loadJobPositions(this.page - 1);
  }
}

nextPage(): void {
  if (this.page < this.lastPage) {
    this.bulkSelection.clear();
    this.loadJobPositions(this.page + 1);
  }
}

  @HostListener('document:click')
  closeRowMenu(): void {
    this.openMenuId = null;
  }

  toggleRowMenu(jobId: number, event: Event): void {
    event.stopPropagation();
    if (this.openMenuId === jobId) {
      this.openMenuId = null;
      return;
    }

    const target = event.currentTarget as HTMLElement | null;
    const rect = target?.getBoundingClientRect();
    const menuWidth = 192;
    const menuHeight = 160;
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
    this.openMenuId = jobId;
  }

  openMenuJob(): any | null {
    if (this.openMenuId == null) {
      return null;
    }
    return this.jobPositions.find((job) => job.id === this.openMenuId) ?? null;
  }

  departmentOptions(): string[] {
    const names = new Set<string>(this.departmentFilterOptions);
    for (const job of this.jobPositions) {
      const label = this.departmentLabel(job);
      if (label) {
        names.add(label);
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }

  onListingFilterSearch(raw: GlobalFilterValue): void {
    const name = String(raw['name'] ?? '').trim();
    const department = String(raw['department'] ?? '').trim();
    this.departmentFilter = department;
    this.openMenuId = null;
    this.filters = name ? { name } : {};
    this.bulkSelection.clear();
    this.page = 1;
    this.loadJobPositions(this.page);
  }

  onListingFilterClear(): void {
    this.departmentFilter = '';
    this.filters = {};
    this.bulkSelection.clear();
    this.page = 1;
    this.loadJobPositions(this.page);
  }

  visibleJobPositions(): any[] {
    if (!this.departmentFilter) {
      return this.jobPositions;
    }
    return this.jobPositions.filter(
      (job) => this.departmentLabel(job) === this.departmentFilter,
    );
  }

  departmentLabel(job: any): string {
    const raw =
      job?.department?.name ??
      job?.department_name ??
      job?.departmentName ??
      job?.department ??
      '';
    if (raw && typeof raw === 'object') {
      return String(raw.name ?? raw.label ?? '').trim();
    }
    return String(raw || '').trim();
  }

  peopleCount(job: any): number | null {
    const numeric =
      job?.people_count ?? job?.peopleCount ?? job?.users_count ?? job?.usersCount;
    if (typeof numeric === 'number' && Number.isFinite(numeric)) {
      return numeric;
    }
    const list =
      job?.users ?? job?.employees ?? job?.assignedUsers ?? job?.people ?? job?.members;
    return Array.isArray(list) ? list.length : null;
  }

  peopleLabel(job: any): string {
    const count = this.peopleCount(job);
    if (count == null) {
      return '—';
    }
    return count === 1 ? '1 person' : `${count} people`;
  }

  formsAssignedCount(job: any): number | null {
    const raw =
      job?.forms_assigned_count ??
      job?.formsAssignedCount ??
      job?.forms_count ??
      job?.formsCount ??
      job?.assigned_forms_count ??
      job?.forms_assigned ??
      job?.formsAssigned ??
      job?.forms;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return raw;
    }
    if (Array.isArray(raw)) {
      return raw.length;
    }
    return null;
  }

  formsAssignedLabel(job: any): string {
    const count = this.formsAssignedCount(job);
    if (count == null || count === 0) {
      return 'None';
    }
    return count === 1 ? '1 form' : `${count} forms`;
  }

}
