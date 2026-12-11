import { Component, inject, signal } from '@angular/core';
import { TenantJobPositionService } from '../../../../../services/tenant-job-position.service';
import { TenantDepartmentService } from '../../../../../services/tenant-department.service';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { Department } from '../../../../../interfaces/department';
import { DropdownOverlayService } from '../../../../../shared/directives/dropdown-panel/dropdown-overlay.service';

export interface JobPermissionItem {
  id: number;
  name: string;
}

export interface JobPermissionModule {
  name: string;
  permissions: JobPermissionItem[];
}

export interface JobDepartmentOption {
  id: number;
  name: string;
  is_active: boolean;
}

@Component({
  selector: 'app-setup-job-position',
  standalone: false,
  templateUrl: './setup-job-position.component.html',
  styleUrl: './setup-job-position.component.scss',
})
export class SetupJobPositionComponent {
  constructor(
    private tenantJobPosition: TenantJobPositionService,
    private tenantDepartment: TenantDepartmentService,
    private router: Router,
    private route: ActivatedRoute,
    private toastr: ToastrService,
  ) {}

  selectedJobId: number | null = null;
  /** True when this session started from /edit/:id (not after create → permissions). */
  openedAsEdit = false;
  jobTitle = '';
  /** Optional department assignment (`departmentId` on create/update). */
  departmentId: number | null = null;
  departmentOptions: JobDepartmentOption[] = [];
  departmentSearchQuery = '';
  isLoadingDepartments = false;
  private readonly dropdownOverlay = inject(DropdownOverlayService);
  selectedPermissionIds: number[] = [];
  permissionsTouched = false;

  permissionModules: JobPermissionModule[] = [];
  activeModuleIndex = 0;
  moduleSearch = '';

  /** Display-only names from the loaded job. Not sent back to the API. */
  assignedPeople: string[] = [];

  isLoading = false;
  isLoadingPermissions = false;
  isSavingPermissions = false;
  permissionsLoadError = false;

  showConfirmModal = signal(false);
  confirmModalTitle = '';
  confirmModalDescription = '';
  private pendingAction: 'delete' | 'cancel' | null = null;

  get isEditMode(): boolean {
    return this.openedAsEdit;
  }

  get pageTitle(): string {
    return this.isEditMode ? 'Edit job position' : 'Add job position';
  }

  get totalPermissionCount(): number {
    return this.permissionModules.reduce((total, module) => total + module.permissions.length, 0);
  }

  readonly matrixColumns = ['View', 'Create', 'Edit', 'Delete'] as const;

  get filteredModules(): JobPermissionModule[] {
    const query = this.moduleSearch.trim().toLowerCase();
    if (!query) {
      return this.permissionModules;
    }
    return this.permissionModules.filter((module) =>
      module.name.toLowerCase().includes(query),
    );
  }

  get activeModule(): JobPermissionModule | null {
    const modules = this.filteredModules;
    if (!modules.length) {
      return null;
    }
    const index = Math.min(this.activeModuleIndex, modules.length - 1);
    return modules[index] ?? null;
  }

  get selectedCount(): number {
    return this.selectedPermissionIds.length;
  }

  get activeModuleSelectedCount(): number {
    const module = this.activeModule;
    if (!module) {
      return 0;
    }
    return module.permissions.filter((p) =>
      this.selectedPermissionIds.includes(p.id),
    ).length;
  }

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');

    if (id) {
      this.selectedJobId = +id;
      this.openedAsEdit = true;
      this.loadJobDetails();
    }

    this.loadDepartments();
    this.loadPermissions();
  }

  /** Active departments for new assignment; inactive kept only when already assigned. */
  get selectableDepartments(): JobDepartmentOption[] {
    return this.departmentOptions.filter(
      (dept) => dept.is_active || dept.id === this.departmentId,
    );
  }

  get filteredSelectableDepartments(): JobDepartmentOption[] {
    const query = this.departmentSearchQuery.trim().toLowerCase();
    if (!query) {
      return this.selectableDepartments;
    }
    return this.selectableDepartments.filter((dept) =>
      this.departmentOptionLabel(dept).toLowerCase().includes(query),
    );
  }

  get departmentDisplayLabel(): string {
    if (!this.departmentId) {
      return 'No department';
    }
    const selected = this.departmentOptions.find((dept) => dept.id === this.departmentId);
    return selected ? this.departmentOptionLabel(selected) : 'No department';
  }

  departmentOptionLabel(dept: JobDepartmentOption): string {
    return dept.is_active ? dept.name : `${dept.name} (Inactive)`;
  }

  onDepartmentSearch(event: Event): void {
    this.departmentSearchQuery = (event.target as HTMLInputElement).value;
  }

  selectDepartment(dept: JobDepartmentOption | null): void {
    this.departmentId = dept?.id ?? null;
    this.departmentSearchQuery = '';
    this.dropdownOverlay.close();
  }

  clearDepartment(event: Event): void {
    event.stopPropagation();
    this.departmentId = null;
    this.departmentSearchQuery = '';
  }

  loadDepartments(): void {
    this.isLoadingDepartments = true;
    this.tenantDepartment.getDepartments({ page: 1, limit: 100 }).subscribe({
      next: (res) => {
        const rows = Array.isArray(res?.data) ? res.data : [];
        this.departmentOptions = rows
          .map((dept) => this.toDepartmentOption(dept))
          .filter((dept): dept is JobDepartmentOption => !!dept);
        this.isLoadingDepartments = false;
        this.ensureAssignedDepartmentOption();
      },
      error: () => {
        this.isLoadingDepartments = false;
        this.departmentOptions = [];
      },
    });
  }

  private toDepartmentOption(dept: Department | null | undefined): JobDepartmentOption | null {
    if (!dept) {
      return null;
    }
    const id = Number(dept.id);
    if (!Number.isFinite(id) || id <= 0) {
      return null;
    }
    return {
      id,
      name: String(dept.name ?? '').trim() || `Department ${id}`,
      is_active: dept.is_active !== false,
    };
  }

  private ensureAssignedDepartmentOption(): void {
    if (!this.departmentId) {
      return;
    }
    if (this.departmentOptions.some((dept) => dept.id === this.departmentId)) {
      return;
    }

    this.tenantDepartment.getDepartmentById(this.departmentId).subscribe({
      next: (res) => {
        const raw =
          res && typeof res === 'object' && 'data' in (res as object)
            ? (res as { data?: Department }).data
            : (res as Department);
        const option = this.toDepartmentOption(raw ?? null);
        if (option && !this.departmentOptions.some((dept) => dept.id === option.id)) {
          this.departmentOptions = [option, ...this.departmentOptions];
        }
      },
      error: () => {
        // Keep departmentId; dropdown may show blank label until reload.
      },
    });
  }


  private extractCreatedId(res: any): number | null {
    const candidate =
      res?.data?.id ??
      res?.data?.jobPositionId ??
      res?.id ??
      res?.jobPositionId;

    const id = Number(candidate);
    return Number.isFinite(id) && id > 0 ? id : null;
  }

  // ─── Permissions load / normalize ──────────────────────────────────

  loadPermissions(): void {
    this.isLoadingPermissions = true;
    this.permissionsLoadError = false;

    this.tenantJobPosition.getPermissions().subscribe({
      next: (res: any) => {
        this.permissionModules = this.normalizePermissionModules(res?.data);
        this.isLoadingPermissions = false;
        this.syncSelectedPermissionsWithCatalog();

        if (this.filteredModules.length) {
          this.activeModuleIndex = 0;
        }
      },
      error: () => {
        this.isLoadingPermissions = false;
        this.permissionsLoadError = true;
        this.permissionModules = [];
        this.toastr.error('Failed to load permissions');
      },
    });
  }

  /**
   * Supports both API shapes:
   * 1) Grouped: [{ module: { name }, permissions: [{ id, name }] }]
   * 2) Flat legacy: [{ id, name: "create-user" }]
   */
  private normalizePermissionModules(data: any): JobPermissionModule[] {
    if (!Array.isArray(data) || data.length === 0) {
      return [];
    }

    const first = data[0];

    // New grouped structure
    if (first?.module && Array.isArray(first?.permissions)) {
      return data
        .map((item: any) => ({
          name: String(item?.module?.name || item?.module || 'Module').trim(),
          permissions: (item.permissions || [])
            .map((p: any) => ({
              id: Number(p.id),
              name: String(p.name || '').trim(),
            }))
            .filter((p: JobPermissionItem) => Number.isFinite(p.id) && p.id > 0),
        }))
        .filter((m: JobPermissionModule) => m.name && m.permissions.length > 0);
    }

    // Legacy flat list: create-user → module "user", action "create"
    const grouped: Record<string, JobPermissionItem[]> = {};

    data.forEach((perm: any) => {
      const id = Number(perm?.id);
      if (!Number.isFinite(id) || id <= 0) {
        return;
      }

      const rawName = String(perm?.name || '');
      const parts = rawName.split('-');
      const action = parts[0] || rawName;
      const moduleKey = parts.slice(1).join('-') || 'general';
      const moduleName = moduleKey
        .split('-')
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');

      if (!grouped[moduleName]) {
        grouped[moduleName] = [];
      }

      grouped[moduleName].push({
        id,
        name: action.charAt(0).toUpperCase() + action.slice(1),
      });
    });

    return Object.entries(grouped).map(([name, permissions]) => ({
      name,
      permissions,
    }));
  }

  // ─── Edit: load existing job + selected permissions ────────────────

  loadJobDetails(): void {
    if (!this.selectedJobId) {
      return;
    }

    // No EU loader on route entry — keep shell visible while details fetch.
    this.tenantJobPosition.getJobPositionById(this.selectedJobId).subscribe({
      next: (res: any) => {
        const job = res?.data ?? res;
        this.jobTitle = job?.name || '';
        this.assignedPeople = this.extractAssignedPeople(job);
        this.selectedPermissionIds = this.extractPermissionIdsFromJob(job);
        this.departmentId = this.extractDepartmentIdFromJob(job);
        this.permissionsTouched = false;
        this.ensureAssignedDepartmentOption();

        if (this.permissionModules.length) {
          this.syncSelectedPermissionsWithCatalog();
        }
      },
      error: () => {
        this.toastr.error('Failed to load job details');
      },
    });
  }

  private extractDepartmentIdFromJob(job: any): number | null {
    if (!job || typeof job !== 'object') {
      return null;
    }

    const candidates = [
      job.departmentId,
      job.department_id,
      job.department?.id,
      typeof job.department === 'number' || typeof job.department === 'string'
        ? job.department
        : null,
    ];

    for (const candidate of candidates) {
      const id = Number(candidate);
      if (Number.isFinite(id) && id > 0) {
        return id;
      }
    }
    return null;
  }

  /**
   * Pull selected permission IDs from the job edit payload.
   * Prefer IDs over names. Supports:
   * - permissionIds: number[]
   * - nested: [{ module, permissions: [{ id }] }]
   * - flat: [{ id, name }]
   */
  private extractPermissionIdsFromJob(job: any): number[] {
    if (!job || typeof job !== 'object') {
      return [];
    }

    const fromIds = this.normalizeIdList(
      job.permissionIds ?? job.permission_ids ?? job.selectedPermissionIds,
    );
    if (fromIds.length) {
      return fromIds;
    }

    const raw = job.permissions;
    if (!Array.isArray(raw) || raw.length === 0) {
      return [];
    }

    const first = raw[0];

    // Nested module groups (same shape as listing /permissions catalog)
    if (
      first &&
      typeof first === 'object' &&
      (first as { module?: unknown }).module != null &&
      Array.isArray((first as { permissions?: unknown }).permissions)
    ) {
      const nestedIds: number[] = [];
      for (const group of raw) {
        const perms = Array.isArray(group?.permissions) ? group.permissions : [];
        for (const perm of perms) {
          const id = Number(perm?.id ?? perm?.permissionId ?? perm?.permission_id);
          if (Number.isFinite(id) && id > 0) {
            nestedIds.push(id);
          }
        }
      }
      return Array.from(new Set(nestedIds));
    }

    // Flat permission objects or bare ids
    return this.normalizeIdList(raw);
  }

  private normalizeIdList(raw: unknown): number[] {
    if (!Array.isArray(raw) || raw.length === 0) {
      return [];
    }

    const ids: number[] = [];
    for (const item of raw) {
      if (typeof item === 'number' || typeof item === 'string') {
        const id = Number(item);
        if (Number.isFinite(id) && id > 0) {
          ids.push(id);
        }
        continue;
      }
      if (item && typeof item === 'object') {
        const id = Number(
          (item as { id?: unknown; permissionId?: unknown; permission_id?: unknown }).id ??
            (item as { permissionId?: unknown }).permissionId ??
            (item as { permission_id?: unknown }).permission_id,
        );
        if (Number.isFinite(id) && id > 0) {
          ids.push(id);
        }
      }
    }

    return Array.from(new Set(ids));
  }

  /**
   * Once the master permission catalog is available, keep selections that exist
   * in that catalog (matched by permission ID only).
   */
  private syncSelectedPermissionsWithCatalog(): void {
    if (!this.permissionModules.length || !this.selectedPermissionIds.length) {
      return;
    }

    const catalogIds = new Set<number>();
    for (const module of this.permissionModules) {
      for (const perm of module.permissions) {
        if (Number.isFinite(perm.id) && perm.id > 0) {
          catalogIds.add(perm.id);
        }
      }
    }

    if (!catalogIds.size) {
      return;
    }

    this.selectedPermissionIds = this.selectedPermissionIds.filter((id) =>
      catalogIds.has(id),
    );
  }

  // ─── Permission selection ──────────────────────────────────────────

  selectModule(index: number): void {
    this.activeModuleIndex = index;
  }

  onModuleSearchChange(): void {
    this.activeModuleIndex = 0;
  }

  isPermissionSelected(id: number): boolean {
    return this.selectedPermissionIds.includes(id);
  }

  togglePermission(id: number, checked: boolean): void {
    this.permissionsTouched = true;

    if (checked) {
      if (!this.selectedPermissionIds.includes(id)) {
        this.selectedPermissionIds = [...this.selectedPermissionIds, id];
      }
      return;
    }

    this.selectedPermissionIds = this.selectedPermissionIds.filter((p) => p !== id);
  }

  onPermissionCheckboxChange(event: Event, id: number): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.togglePermission(id, checked);
  }

  isModuleFullySelected(module: JobPermissionModule | null): boolean {
    if (!module?.permissions?.length) {
      return false;
    }
    return module.permissions.every((p) => this.selectedPermissionIds.includes(p.id));
  }

  isModulePartiallySelected(module: JobPermissionModule | null): boolean {
    if (!module?.permissions?.length) {
      return false;
    }
    const selected = module.permissions.filter((p) =>
      this.selectedPermissionIds.includes(p.id),
    ).length;
    return selected > 0 && selected < module.permissions.length;
  }

  toggleSelectAllForActiveModule(checked: boolean): void {
    const module = this.activeModule;
    if (!module) {
      return;
    }

    this.permissionsTouched = true;
    const ids = module.permissions.map((p) => p.id);

    if (checked) {
      const merged = new Set([...this.selectedPermissionIds, ...ids]);
      this.selectedPermissionIds = Array.from(merged);
      return;
    }

    this.selectedPermissionIds = this.selectedPermissionIds.filter(
      (id) => !ids.includes(id),
    );
  }

  onSelectAllChange(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.toggleSelectAllForActiveModule(checked);
  }

  permissionForAction(module: JobPermissionModule, action: string): JobPermissionItem | null {
    const target = action.toLowerCase();
    return (
      module.permissions.find((perm) => this.permissionActionKey(perm.name) === target) ?? null
    );
  }

  permissionLabel(name: string): string {
    const key = this.permissionActionKey(name);
    if (key === 'see submissions') {
      return 'See submissions';
    }
    if (key === 'assign') {
      return 'Assign';
    }
    return name;
  }

  extraPermissions(module: JobPermissionModule): JobPermissionItem[] {
    const standard = new Set(this.matrixColumns.map((column) => column.toLowerCase()));
    return module.permissions.filter(
      (perm) => !standard.has(this.permissionActionKey(perm.name)),
    );
  }

  moduleSubtitle(name: string): string {
    const key = name.trim().toLowerCase();
    const subtitles: Record<string, string> = {
      users: 'People and their accounts',
      'job positions': 'Positions and their permissions',
      'job position': 'Positions and their permissions',
      departments: 'Teams and organizational units',
      department: 'Teams and organizational units',
      locations: 'Sites and areas',
      location: 'Sites and areas',
      vendors: 'Suppliers and contacts',
      vendor: 'Suppliers and contacts',
      'form templates': 'Forms in Data Inputs',
      'form template': 'Forms in Data Inputs',
    };
    return subtitles[key] ?? '';
  }

  isColumnFullySelected(action: string): boolean {
    const permissions = this.columnPermissions(action);
    return (
      permissions.length > 0 &&
      permissions.every((perm) => this.selectedPermissionIds.includes(perm.id))
    );
  }

  isColumnPartiallySelected(action: string): boolean {
    const permissions = this.columnPermissions(action);
    if (!permissions.length) {
      return false;
    }
    const selected = permissions.filter((perm) =>
      this.selectedPermissionIds.includes(perm.id),
    ).length;
    return selected > 0 && selected < permissions.length;
  }

  onColumnToggle(action: string, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    for (const perm of this.columnPermissions(action)) {
      this.togglePermission(perm.id, checked);
    }
  }

  private columnPermissions(action: string): JobPermissionItem[] {
    return this.permissionModules.flatMap((module) => {
      const perm = this.permissionForAction(module, action);
      return perm ? [perm] : [];
    });
  }

  private permissionActionKey(name: string): string {
    const normalized = name.trim().toLowerCase().replace(/[_-]+/g, ' ');
    if (normalized.includes('submission')) {
      return 'see submissions';
    }
    if (/^(view|read|see)\b/.test(normalized)) {
      return 'view';
    }
    if (/^(create|add)\b/.test(normalized)) {
      return 'create';
    }
    if (/^(edit|update)\b/.test(normalized)) {
      return 'edit';
    }
    if (/^(delete|remove)\b/.test(normalized)) {
      return 'delete';
    }
    if (/^assign\b/.test(normalized)) {
      return 'assign';
    }
    return normalized;
  }

  private extractAssignedPeople(job: any): string[] {
    const raw =
      job?.users ?? job?.employees ?? job?.assignedUsers ?? job?.people ?? job?.members;
    if (!Array.isArray(raw)) {
      return [];
    }

    return raw
      .map((item: any) => {
        if (typeof item === 'string') {
          return item.trim();
        }
        const name =
          item?.name ??
          item?.fullName ??
          item?.full_name ??
          [item?.firstName ?? item?.first_name, item?.lastName ?? item?.last_name]
            .filter(Boolean)
            .join(' ');
        return String(name || '').trim();
      })
      .filter((name: string) => !!name);
  }

  moduleSelectedCount(module: JobPermissionModule): number {
    return module.permissions.filter((p) =>
      this.selectedPermissionIds.includes(p.id),
    ).length;
  }

  // ─── Save name + permissions ───────────────────────────────────────

  savePermissions(): void {
    if (!this.jobTitle.trim()) {
      this.toastr.error('Job title is required');
      return;
    }

    if (this.selectedPermissionIds.length === 0) {
      this.permissionsTouched = true;
      this.toastr.error('Please select at least one permission');
      return;
    }

    if (this.isSavingPermissions || this.isLoadingPermissions) {
      return;
    }

    if (this.selectedJobId) {
      this.persistJob();
      return;
    }

    this.createJobThenPersist();
  }

  /**
   * Create still posts the job first (permissions are stored on update),
   * then writes the selected permissions with the same update payload.
   * If update fails, the created id is kept so a retry does not duplicate the job.
   */
  private createJobThenPersist(): void {
    this.isSavingPermissions = true;
    this.isLoading = true;

    const payload: {
      name: string;
      permissionIds: number[];
      departmentId?: number;
    } = {
      name: this.jobTitle.trim(),
      permissionIds: [] as number[],
    };

    if (this.departmentId) {
      payload.departmentId = this.departmentId;
    }

    this.tenantJobPosition.createJobPosition(payload).subscribe({
      next: (res: any) => {
        const createdId = this.extractCreatedId(res);

        if (!createdId) {
          this.isSavingPermissions = false;
          this.isLoading = false;
          this.toastr.error('Job created but ID was not returned. Please edit it from the list.');
          this.redirectToListing();
          return;
        }

        this.selectedJobId = createdId;
        this.persistJob();
      },
      error: (err) => {
        this.isSavingPermissions = false;
        this.isLoading = false;
        this.toastr.error(err?.error?.message || 'Failed to create Job Position');
      },
    });
  }

  private persistJob(): void {
    if (!this.selectedJobId) {
      this.isSavingPermissions = false;
      this.isLoading = false;
      this.toastr.error('Job Position ID is missing. Please try again.');
      return;
    }

    const payload: {
      name: string;
      permissionIds: number[];
      departmentId: number | null;
    } = {
      name: this.jobTitle.trim(),
      permissionIds: [...this.selectedPermissionIds],
      // Explicit null clears an existing assignment when the user clears the dropdown.
      departmentId: this.departmentId,
    };

    this.isSavingPermissions = true;
    this.isLoading = true;

    this.tenantJobPosition.updateJobPosition(this.selectedJobId, payload).subscribe({
      next: () => {
        this.isSavingPermissions = false;
        this.isLoading = false;
        this.toastr.success(
          this.isEditMode
            ? 'Job Position permissions updated successfully'
            : 'Job Position created successfully',
        );
        this.redirectToListing();
      },
      error: (err) => {
        // Keep selections intact so the user can retry.
        this.isSavingPermissions = false;
        this.isLoading = false;
        this.toastr.error(err?.error?.message || 'Failed to save permissions');
      },
    });
  }

  // ─── Shared actions ────────────────────────────────────────────────

  redirectToListing(): void {
    this.router.navigate(['/job-position']);
  }

  goToJobListing(): void {
    this.router.navigate(['/job-position']);
  }

  resetForm(): void {
    this.pendingAction = 'cancel';
    this.confirmModalTitle = 'Discard Changes';
    this.confirmModalDescription =
      'Are you sure you want to leave this page? Any unsaved changes will be lost.';
    this.showConfirmModal.set(true);
  }

  deleteJob(): void {
    this.pendingAction = 'delete';
    this.confirmModalTitle = 'Delete Job';
    this.confirmModalDescription =
      'Are you sure you want to delete this job? This action cannot be undone.';
    this.showConfirmModal.set(true);
  }

  onConfirmed(): void {
    this.showConfirmModal.set(false);

    switch (this.pendingAction) {
      case 'delete':
        this.confirmDeleteJob();
        break;
      case 'cancel':
        this.goToJobListing();
        break;
    }

    this.pendingAction = null;
  }

  confirmDeleteJob(): void {
    if (!this.selectedJobId) {
      return;
    }

    this.isLoading = true;

    this.tenantJobPosition.deleteJobPosition(this.selectedJobId).subscribe({
      next: () => {
        this.isLoading = false;
        this.toastr.success('Job Deleted Successfully');
        this.redirectToListing();
      },
      error: (err) => {
        this.isLoading = false;
        this.toastr.error(err?.error?.message || 'Failed to Delete Job');
      },
    });
  }

  onClosed(): void {
    this.showConfirmModal.set(false);
  }
}
