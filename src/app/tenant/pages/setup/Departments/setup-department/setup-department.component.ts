import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import {
  Department,
  DepartmentCreatePayload,
  DepartmentUpdatePayload,
} from '../../../../../interfaces/department';
import { TenantDepartmentService } from '../../../../../services/tenant-department.service';

@Component({
  selector: 'app-setup-department',
  standalone: false,
  templateUrl: './setup-department.component.html',
  styleUrl: './setup-department.component.scss',
})
export class SetupDepartmentComponent implements OnInit {
  private readonly departmentService = inject(TenantDepartmentService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toastr = inject(ToastrService);

  selectedId: number | null = null;
  openedAsEdit = false;

  name = '';
  description = '';
  isActive = true;

  /** Snapshot for partial updates on edit. */
  private originalName = '';
  private originalDescription = '';
  private originalIsActive = true;

  isLoading = false;
  isSaving = false;
  nameTouched = false;

  showConfirmModal = signal(false);
  confirmModalTitle = '';
  confirmModalDescription = '';
  private pendingAction: 'delete' | 'cancel' | null = null;

  get isEditMode(): boolean {
    return this.openedAsEdit;
  }

  get pageTitle(): string {
    return this.isEditMode ? 'Edit department' : 'Add department';
  }

  get nameError(): string | null {
    if (!this.nameTouched) {
      return null;
    }
    return this.name.trim() ? null : 'Department name is required';
  }

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      const numericId = Number(id);
      if (Number.isFinite(numericId) && numericId > 0) {
        this.selectedId = numericId;
        this.openedAsEdit = true;
        this.loadDepartment();
      }
    }
  }

  loadDepartment(): void {
    if (!this.selectedId) {
      return;
    }

    this.isLoading = true;
    this.departmentService.getDepartmentById(this.selectedId).subscribe({
      next: (res) => {
        const dept = this.unwrapDepartment(res);
        this.name = String(dept?.name ?? '').trim();
        this.description = String(dept?.description ?? '');
        this.isActive = dept?.is_active !== false;

        this.originalName = this.name;
        this.originalDescription = this.description;
        this.originalIsActive = this.isActive;
        this.isLoading = false;
      },
      error: (err) => {
        this.isLoading = false;
        this.toastr.error(err?.error?.message || 'Failed to load department');
        this.redirectToListing();
      },
    });
  }

  private unwrapDepartment(res: unknown): Department | null {
    if (!res || typeof res !== 'object') {
      return null;
    }
    const record = res as Record<string, unknown>;
    if (record['data'] && typeof record['data'] === 'object') {
      return record['data'] as Department;
    }
    return res as Department;
  }

  onActiveChange(active: boolean): void {
    this.isActive = active;
  }

  onNameBlur(): void {
    this.nameTouched = true;
  }

  save(): void {
    this.nameTouched = true;
    const trimmedName = this.name.trim();
    if (!trimmedName) {
      this.toastr.error('Department name is required');
      return;
    }

    if (this.isSaving || this.isLoading) {
      return;
    }

    if (this.isEditMode && this.selectedId) {
      this.updateDepartment(trimmedName);
      return;
    }

    this.createDepartment(trimmedName);
  }

  private createDepartment(trimmedName: string): void {
    this.isSaving = true;

    const payload: DepartmentCreatePayload = {
      name: trimmedName,
      is_active: this.isActive,
    };

    const description = this.description.trim();
    if (description) {
      payload.description = description;
    }

    this.departmentService.createDepartment(payload).subscribe({
      next: (res: any) => {
        this.isSaving = false;
        this.toastr.success(res?.message || 'Department created successfully');
        this.redirectToListing();
      },
      error: (err) => {
        this.isSaving = false;
        this.toastr.error(err?.error?.message || 'Failed to create department');
      },
    });
  }

  private updateDepartment(trimmedName: string): void {
    if (!this.selectedId) {
      return;
    }

    const payload: DepartmentUpdatePayload = {};

    if (trimmedName !== this.originalName) {
      payload.name = trimmedName;
    }

    const nextDescription = this.description.trim();
    const originalDescription = this.originalDescription.trim();
    if (nextDescription !== originalDescription) {
      payload.description = nextDescription ? nextDescription : null;
    }

    if (this.isActive !== this.originalIsActive) {
      payload.is_active = this.isActive;
    }

    if (Object.keys(payload).length === 0) {
      this.toastr.success('No changes to save');
      this.redirectToListing();
      return;
    }

    this.isSaving = true;
    this.departmentService.updateDepartment(this.selectedId, payload).subscribe({
      next: (res: any) => {
        this.isSaving = false;
        this.toastr.success(res?.message || 'Department updated successfully');
        this.redirectToListing();
      },
      error: (err) => {
        this.isSaving = false;
        this.toastr.error(err?.error?.message || 'Failed to update department');
      },
    });
  }

  redirectToListing(): void {
    this.router.navigate(['/departments']);
  }

  goToListing(): void {
    this.router.navigate(['/departments']);
  }

  onCancel(): void {
    this.pendingAction = 'cancel';
    this.confirmModalTitle = 'Discard Changes';
    this.confirmModalDescription =
      'Are you sure you want to leave this page? Any unsaved changes will be lost.';
    this.showConfirmModal.set(true);
  }

  onDelete(): void {
    this.pendingAction = 'delete';
    this.confirmModalTitle = 'Delete department';
    this.confirmModalDescription =
      'Are you sure you want to delete this department? This action cannot be undone.';
    this.showConfirmModal.set(true);
  }

  onConfirmed(): void {
    this.showConfirmModal.set(false);

    switch (this.pendingAction) {
      case 'delete':
        this.confirmDelete();
        break;
      case 'cancel':
        this.goToListing();
        break;
    }

    this.pendingAction = null;
  }

  onClosed(): void {
    this.showConfirmModal.set(false);
    this.pendingAction = null;
  }

  private confirmDelete(): void {
    if (!this.selectedId) {
      return;
    }

    this.isLoading = true;
    this.departmentService.deleteDepartment(this.selectedId).subscribe({
      next: (res: any) => {
        this.isLoading = false;
        this.toastr.success(res?.message || 'Department deleted successfully');
        this.redirectToListing();
      },
      error: (err) => {
        this.isLoading = false;
        this.toastr.error(err?.error?.message || 'Failed to delete department');
      },
    });
  }
}
