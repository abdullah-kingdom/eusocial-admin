import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import {
  Category,
  CategoryCreatePayload,
  CategoryUpdatePayload,
} from '../../../../../interfaces/category';
import { TenantCategoryService } from '../../../../../services/tenant-category.service';

@Component({
  selector: 'app-setup-category',
  standalone: false,
  templateUrl: './setup-category.component.html',
  styleUrl: './setup-category.component.scss',
})
export class SetupCategoryComponent implements OnInit {
  private readonly categoryService = inject(TenantCategoryService);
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
    return this.isEditMode ? 'Edit category' : 'Add category';
  }

  get nameError(): string | null {
    if (!this.nameTouched) {
      return null;
    }
    return this.name.trim() ? null : 'Category name is required';
  }

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      const numericId = Number(id);
      if (Number.isFinite(numericId) && numericId > 0) {
        this.selectedId = numericId;
        this.openedAsEdit = true;
        this.loadCategory();
      }
    }
  }

  loadCategory(): void {
    if (!this.selectedId) {
      return;
    }

    this.isLoading = true;
    this.categoryService.getCategoryById(this.selectedId).subscribe({
      next: (res) => {
        const category = this.unwrapCategory(res);
        this.name = String(category?.name ?? '').trim();
        this.description = String(category?.description ?? '');
        this.isActive = category?.is_active !== false;

        this.originalName = this.name;
        this.originalDescription = this.description;
        this.originalIsActive = this.isActive;
        this.isLoading = false;
      },
      error: (err) => {
        this.isLoading = false;
        this.toastr.error(err?.error?.message || 'Failed to load category');
        this.redirectToListing();
      },
    });
  }

  private unwrapCategory(res: unknown): Category | null {
    if (!res || typeof res !== 'object') {
      return null;
    }
    const record = res as Record<string, unknown>;
    if (record['data'] && typeof record['data'] === 'object') {
      return record['data'] as Category;
    }
    return res as Category;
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
      this.toastr.error('Category name is required');
      return;
    }

    if (this.isSaving || this.isLoading) {
      return;
    }

    if (this.isEditMode && this.selectedId) {
      this.updateCategory(trimmedName);
      return;
    }

    this.createCategory(trimmedName);
  }

  private createCategory(trimmedName: string): void {
    this.isSaving = true;

    const payload: CategoryCreatePayload = {
      name: trimmedName,
      is_active: this.isActive,
    };

    const description = this.description.trim();
    if (description) {
      payload.description = description;
    }

    this.categoryService.createCategory(payload).subscribe({
      next: (res: any) => {
        this.isSaving = false;
        this.toastr.success(res?.message || 'Category created successfully');
        this.redirectToListing();
      },
      error: (err) => {
        this.isSaving = false;
        this.toastr.error(err?.error?.message || 'Failed to create category');
      },
    });
  }

  private updateCategory(trimmedName: string): void {
    if (!this.selectedId) {
      return;
    }

    const payload: CategoryUpdatePayload = {};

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
    this.categoryService.updateCategory(this.selectedId, payload).subscribe({
      next: (res: any) => {
        this.isSaving = false;
        this.toastr.success(res?.message || 'Category updated successfully');
        this.redirectToListing();
      },
      error: (err) => {
        this.isSaving = false;
        this.toastr.error(err?.error?.message || 'Failed to update category');
      },
    });
  }

  redirectToListing(): void {
    this.router.navigate(['/categories']);
  }

  goToListing(): void {
    this.router.navigate(['/categories']);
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
    this.confirmModalTitle = 'Delete category';
    this.confirmModalDescription =
      'Are you sure you want to delete this category? This action cannot be undone.';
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
    this.categoryService.deleteCategory(this.selectedId).subscribe({
      next: (res: any) => {
        this.isLoading = false;
        this.toastr.success(res?.message || 'Category deleted successfully');
        this.redirectToListing();
      },
      error: (err) => {
        this.isLoading = false;
        this.toastr.error(err?.error?.message || 'Failed to delete category');
      },
    });
  }
}
