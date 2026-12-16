import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Location } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ToastrService } from 'ngx-toastr';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize, map, of, skip, switchMap } from 'rxjs';
import { loadDynamicDropdownOptions } from '../../../../../shared/dynamic-listing/dynamic-field-options.loader';
import { TenantItemService } from '../../../../../services/tenant-item.service';
import { TenantCategoryService } from '../../../../../services/tenant-category.service';
import { Category } from '../../../../../interfaces/category';
import { ReportingGroupService } from '../../../../../services/reporting-group.service';
import { FormStorageService } from '../../../../forms/services/form-storage.service';
import { FormField } from '../../../../form-builder/models/form-field.model';
import { normalizeFieldOrder } from '../../../../form-builder/utils/form-field.factory';
import {
  duplicateFormField,
  isFormFieldBulkDeletable,
} from '../../../../form-builder/utils/form-field-operations';
import { applyBulkFieldDelete } from '../../../../form-builder/utils/bulk-field-delete.utils';
import { FormBuilderTab } from '../../../../forms/components/form-builder-workspace/form-builder-workspace.component';
import { SetupFormLayoutCanvasComponent } from '../../../../forms/components/setup-form-layout-canvas/setup-form-layout-canvas.component';
import { DynamicFormComponent } from '../../../../../shared/dynamic-form/dynamic-form.component';
import { remapDynamicFormValuesByFieldId } from '../../../../../shared/dynamic-form/dynamic-form.builder';
import {
  DynamicField,
  DynamicFormValue,
} from '../../../../../interfaces/dynamic-field';
import { TenantLayoutChromeService } from '../../../../tenant-layout/tenant-layout-chrome.service';
import { availableRowWidthPresetsForField } from '../../../../pages/extra-management/forms/utils/field-builder-adapter.utils';
import {
  buildDefaultSetupSections,
  buildDynamicLayoutSections,
  findSetupFieldRow,
  flattenSetupSections,
  hydrateSetupSections,
  insertDuplicatedSetupField,
  removeFieldFromSetupSections,
  serializeSetupSections,
  setupRowCanAddColumn,
  updateFieldInSetupSections,
  type SetupFormSection,
} from '../../../../forms/utils/setup-form-layout.utils';
import { buildSetupEntityHeaderIdentity } from '../../shared/setup-entity-header/setup-entity-header.utils';
import {
  applyComplianceAllergenMultiSelect,
  ITEM_MODULE_FIELD_GROUPS,
} from '../../shared/module-fields/item-module-fields';
import {
  applySetupActiveToPatchData,
  applySetupActiveToPayload,
  hideSetupActiveFieldInForm,
  readSetupActiveFromRecord,
  setupActivePatchValue,
} from '../../shared/setup-active-field.utils';
import {
  applySetupReportingGroupToPatchData,
  applySetupReportingGroupToPayload,
  hideSetupReportingGroupFieldInForm,
  isSetupReportingGroupField,
  readSetupReportingGroupFromRecord,
  setupReportingGroupPatchValue,
} from '../../shared/setup-reporting-group-field.utils';
import {
  applySetupCategoryToPayload,
  hideSetupCategoryFieldInForm,
  readSetupCategoryIdFromRecord,
  readSetupCategoryNameFromRecord,
} from '../../shared/setup-category-field.utils';

/** Query param marking the browser-history entry of the open Form Builder. */
const FORM_BUILDER_QUERY_PARAM = 'formBuilder';

@Component({
  selector: 'app-setup-item',
  standalone: false,
  templateUrl: './setup-item.component.html',
  styleUrl: './setup-item.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetupItemComponent {
  private readonly toastr = inject(ToastrService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly formStorageService = inject(FormStorageService);
  private readonly itemService = inject(TenantItemService);
  private readonly categoryService = inject(TenantCategoryService);
  private readonly reportingGroupService = inject(ReportingGroupService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly layoutChrome = inject(TenantLayoutChromeService);
  private readonly location = inject(Location);

  private readonly dynamicForm = viewChild(DynamicFormComponent);
  private readonly canvasComponent = viewChild.required('canvasComponent', { read: SetupFormLayoutCanvasComponent });

  readonly loading = signal(false);
  /** True while create/update item API is in flight. */
  readonly submitting = signal(false);
  readonly formFields = signal<DynamicField[]>([]);
  /** Stored schema.sections for fill-form row layout (empty = default stack). */
  readonly fillLayoutStored = signal<unknown[]>([]);
  readonly itemId = signal('');
  readonly latestFormValue = signal<DynamicFormValue>({});
  /** Raw API record for edit-page header identity (name / meta). */
  readonly loadedRecord = signal<Record<string, unknown> | null>(null);
  /** Header Active toggle — mirrors the Form Builder Active field value. */
  readonly itemActive = signal(true);

  /**
   * Reporting Group selection for the Item. Stores the selected category ID
   * (subgroup) or null. The full selection (group + category) is tracked in
   * selectedReportingGroupOption.
   */
  readonly selectedReportingCategoryId = signal<string | null>(null);
  readonly selectedReportingGroupOption = signal<{
    groupId: string;
    groupName: string;
    categoryId: string | null;
    categoryName: string | null;
  } | null>(null);
  readonly reportingGroupsLoading = signal(false);
  readonly reportingGroupDropdownOpen = signal(false);

  /** Direct Item ↔ Category relationship (`category_id`). */
  readonly selectedCategoryId = signal<number | null>(null);
  readonly selectedCategoryLabel = signal<string | null>(null);
  readonly categoryOptions = signal<Category[]>([]);
  readonly categoriesLoading = signal(false);
  readonly categoryDropdownOpen = signal(false);

  readonly builderVisible = signal(false);
  readonly builderLoading = signal(false);

  /** Collapse app sidebar while the Form Builder is open; clear on destroy. */
  private readonly syncBuilderChrome = effect(() => {
    this.layoutChrome.setFormBuilderActive(this.builderVisible());
  });

  readonly builderSections = signal<SetupFormSection[]>([]);
  readonly builderSchema = signal<FormField[]>([]);
  readonly selectedFieldId = signal<string | null>(null);
  readonly activeTab = signal<FormBuilderTab>('fields');
  readonly showPreviewModal = signal(false);
  readonly showBuilderExitConfirm = signal(false);
  readonly builderVersionsLoading = signal(false);
  readonly bulkDeleteMode = signal(false);
  readonly bulkSelectedFieldIds = signal<string[]>([]);
  readonly showBulkDeleteConfirm = signal(false);

  readonly paletteListId = 'itemSetupPaletteList';
  readonly canvasListId = 'itemSetupCanvasList';
  /** Module Fields tab of the builder's field library (items only). */
  readonly moduleFieldGroups = ITEM_MODULE_FIELD_GROUPS;

  private formName = 'Items Dynamic Form';
  private formId: string | number | null = null;
  private savedSnapshot = '';
  private schemaReady = false;
  /** Exit confirm was raised by browser Back (URL already left the builder entry). */
  private builderExitFromHistory = false;

  readonly formLayoutSections = computed(() =>
    buildDynamicLayoutSections(this.formFields(), this.fillLayoutStored()),
  );

  /** Row layout for the builder preview, so Width in row matches the canvas. */
  readonly previewStoredSections = computed(() =>
    serializeSetupSections(this.builderSections()),
  );

  readonly paletteConnectedDropLists = computed(() => {
    const ids: string[] = [];
    for (const section of this.builderSections()) {
      for (const row of section.rows) {
        ids.push(`setupCanvas_${section.id}_${row.id}`);
        if (setupRowCanAddColumn(row) && !this.bulkDeleteMode()) {
          ids.push(`setupAddCol_${section.id}_${row.id}`);
        }
      }
      if (!this.bulkDeleteMode()) {
        ids.push(`setupNewRow_${section.id}`);
      }
    }
    return ids;
  });

  readonly selectedFieldAvailableWidthPresets = computed(() => {
    const fieldId = this.selectedFieldId();
    if (!fieldId) {
      return ['third', 'half', 'full'] as Array<'third' | 'half' | 'full'>;
    }
    const location = findSetupFieldRow(this.builderSections(), fieldId);
    if (!location) {
      return ['third', 'half', 'full'] as Array<'third' | 'half' | 'full'>;
    }
    return availableRowWidthPresetsForField(location.row.fields, fieldId);
  });

  readonly selectedFieldWidthCapacityHint = computed((): string | null => {
    if (this.selectedFieldAvailableWidthPresets().length >= 3) {
      return null;
    }
    return 'This width cannot fit because the row is already occupied.';
  });

  readonly hasFormFields = computed(() => this.formFields().length > 0);
  readonly isEditMode = computed(() => !!this.itemId());
  readonly builderHeaderTitle = computed(() =>
    this.isEditMode() ? 'Item form' : 'New item form',
  );
  readonly entityHeaderIdentity = computed(() => {
    const id = this.itemId();
    if (!id) {
      return null;
    }
    return buildSetupEntityHeaderIdentity({
      entityKind: 'item',
      entityId: id,
      fields: this.formFields(),
      record: this.loadedRecord(),
      formValues: this.latestFormValue(),
    });
  });
  readonly pageTitle = computed(() => {
    if (!this.isEditMode()) {
      return 'New item';
    }
    return this.entityHeaderIdentity()?.title || 'Edit item';
  });
  readonly pageAvatarInitials = computed(
    () => this.entityHeaderIdentity()?.initials || '',
  );
  readonly pageSubtitle = computed(
    () => this.entityHeaderIdentity()?.subtitle || '',
  );
  readonly showEmptyState = computed(
    () => !this.loading() && !this.hasFormFields() && !this.builderVisible()
  );
  readonly showItemFormLoader = computed(
    () => this.loading() && !this.builderVisible()
  );
  readonly bulkSelectedCount = computed(() => this.bulkSelectedFieldIds().length);
  readonly bulkDeleteConfirmMessage = computed(() => {
    const count = this.bulkSelectedCount();
    const noun = count === 1 ? 'field' : 'fields';
    return `Delete ${count} selected ${noun}? This action cannot be undone.`;
  });

  /**
   * Stats for the "Form sections" heading.
   * Counts sections, total fields, and max fields per row.
   */
  readonly formSectionsStats = computed(() => {
    const sections = this.builderSections();
    const sectionCount = sections.length;
    let totalFields = 0;
    let maxFieldsPerRow = 0;

    for (const section of sections) {
      for (const row of section.rows) {
        const fieldCount = row.fields.length;
        totalFields += fieldCount;
        if (fieldCount > maxFieldsPerRow) {
          maxFieldsPerRow = fieldCount;
        }
      }
    }

    return {
      sectionCount,
      totalFields,
      maxFieldsPerRow,
    };
  });

  /**
   * Add a new section by delegating to the canvas component.
   * This is called from the "Add Section" button above the canvas.
   */
  addNewSection(): void {
    this.canvasComponent().addSection();
  }

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.layoutChrome.setFormBuilderActive(false);
    });
  }

  ngOnInit(): void {
    this.itemId.set(this.route.snapshot.paramMap.get('id') || '');
    this.loadFormFields();
    this.loadReportingGroups();
    this.loadCategories();
    this.syncBuilderWithBrowserHistory();
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.builderVisible() && this.hasBuilderUnsavedChanges()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  onDynamicFormChange(value: DynamicFormValue): void {
    this.latestFormValue.set(value);
  }

  onFormSubmit(): void {
    if (this.submitting()) {
      return;
    }

    const form = this.dynamicForm();
    if (!form) {
      return;
    }

    // Keep Form Builder fields in sync with header controls before validate/submit.
    this.syncActiveFieldToForm(this.itemActive());
    this.syncReportingGroupFieldToForm(this.selectedReportingCategoryId());

    if (!form.validate()) {
      this.toastr.error('Please fill in all required fields.');
      return;
    }

    const formValues = applySetupCategoryToPayload(
      applySetupReportingGroupToPayload(
        applySetupActiveToPayload(
          this.mapFormValuesToFieldIds(form.value),
          this.formFields(),
          this.itemActive(),
        ),
        this.formFields(),
        this.selectedReportingCategoryId(),
      ),
      this.formFields(),
      this.selectedCategoryId(),
    );

    const id = this.itemId();

    this.submitting.set(true);

    const request$ = id
      ? this.itemService.updateItem(Number(id), formValues)
      : this.itemService.createItem(formValues);

    request$
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.toastr.success(id ? 'Item updated successfully' : 'Item created successfully');
          this.router.navigate(['/items']);
        },
        error: (err) => {
          if (!id) {
            console.error('Create item error:', err);
          }
          this.toastr.error(err?.error?.message || (id ? 'Failed to update item' : 'Failed to create item'));
        },
      });
  }

  onEditForm(): void {
    if (this.builderVisible() || this.builderLoading()) {
      return;
    }

    this.builderLoading.set(true);
    this.resetBuilderState();

    this.formStorageService
      .loadForm('items')
      .pipe(
        finalize(() => this.builderLoading.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: saved => {
          if (saved) {
            this.formName = saved.formName || this.formName;
            this.formId = saved.formId ?? null;
            this.applyBuilderSections(
              hydrateSetupSections(
                applyComplianceAllergenMultiSelect(normalizeFieldOrder(saved.fields || [])),
                saved.sections,
              ),
            );
          } else {
            this.applyBuilderSections(buildDefaultSetupSections([]));
          }

          this.schemaReady = true;
          this.updateBuilderSnapshot();
          this.builderVisible.set(true);
          if (!this.route.snapshot.queryParamMap.has(FORM_BUILDER_QUERY_PARAM)) {
            this.setBuilderQueryParam(true);
          }
        },
        error: error => {
          console.error('Failed to load form schema:', error);
          this.toastr.error('Failed to load form configuration');
          this.applyBuilderSections(buildDefaultSetupSections([]));
          this.schemaReady = true;
          this.updateBuilderSnapshot();
        },
      });
  }

  onCloseBuilder(): void {
    if (this.hasBuilderUnsavedChanges()) {
      this.showBuilderExitConfirm.set(true);
      return;
    }

    this.closeBuilder();
  }

  onConfirmBuilderExit(): void {
    this.showBuilderExitConfirm.set(false);
    this.closeBuilder();
  }

  onCancelBuilderExit(): void {
    this.showBuilderExitConfirm.set(false);
    if (this.builderExitFromHistory) {
      // Browser Back was cancelled: restore the builder history entry.
      this.builderExitFromHistory = false;
      this.setBuilderQueryParam(true);
    }
  }

  onBuilderSectionsChange(sections: SetupFormSection[]): void {
    this.applyBuilderSections(sections);
  }

  onSelectField(field: FormField): void {
    if (this.bulkDeleteMode()) {
      return;
    }

    this.selectedFieldId.set(field.id);
    this.activeTab.set('settings');
  }

  onClearBuilderSelection(): void {
    this.selectedFieldId.set(null);
    this.activeTab.set('fields');
  }

  enterBulkDeleteMode(): void {
    this.bulkDeleteMode.set(true);
    this.bulkSelectedFieldIds.set([]);
    this.showBulkDeleteConfirm.set(false);
    this.selectedFieldId.set(null);
    this.activeTab.set('fields');
  }

  cancelBulkDeleteMode(): void {
    this.bulkDeleteMode.set(false);
    this.bulkSelectedFieldIds.set([]);
    this.showBulkDeleteConfirm.set(false);
  }

  onToggleBulkFieldSelection(field: FormField): void {
    if (!this.bulkDeleteMode() || !isFormFieldBulkDeletable(field)) {
      return;
    }

    const current = this.bulkSelectedFieldIds();
    if (current.includes(field.id)) {
      this.bulkSelectedFieldIds.set(current.filter(id => id !== field.id));
      return;
    }

    this.bulkSelectedFieldIds.set([...current, field.id]);
  }

  requestBulkDelete(): void {
    if (!this.bulkDeleteMode() || this.bulkSelectedCount() === 0) {
      return;
    }

    this.showBulkDeleteConfirm.set(true);
  }

  onConfirmBulkDelete(): void {
    const selectedIds = this.bulkSelectedFieldIds();
    if (selectedIds.length === 0) {
      this.showBulkDeleteConfirm.set(false);
      return;
    }

    const result = applyBulkFieldDelete(selectedIds, this.builderSchema());
    this.showBulkDeleteConfirm.set(false);

    if (result.blockReason) {
      this.toastr.warning(result.blockReason);
      return;
    }

    if (result.deletedCount === 0) {
      return;
    }

    let sections = this.builderSections();
    for (const id of selectedIds) {
      sections = removeFieldFromSetupSections(sections, id);
    }
    if (!sections.length) {
      sections = buildDefaultSetupSections([]);
    }
    this.applyBuilderSections(sections);

    const selectedId = this.selectedFieldId();
    if (selectedId && !result.schema.some(item => item.id === selectedId)) {
      this.selectedFieldId.set(null);
    }

    this.cancelBulkDeleteMode();
  }

  onCancelBulkDeleteConfirm(): void {
    this.showBulkDeleteConfirm.set(false);
  }

  onDuplicateField(field: FormField): void {
    if (this.bulkDeleteMode()) {
      return;
    }

    const result = duplicateFormField(field, this.builderSchema());
    if (!result.duplicate) {
      return;
    }

    this.applyBuilderSections(
      insertDuplicatedSetupField(
        this.builderSections(),
        field.id,
        result.duplicate,
      ),
    );
    this.onSelectField(result.duplicate);
  }

  onDeleteField(field: FormField): void {
    if (this.bulkDeleteMode()) {
      return;
    }

    const sections = removeFieldFromSetupSections(
      this.builderSections(),
      field.id,
    );
    this.applyBuilderSections(
      sections.length ? sections : buildDefaultSetupSections([]),
    );

    const selectedId = this.selectedFieldId();
    if (selectedId === field.id) {
      this.selectedFieldId.set(null);
      this.activeTab.set('fields');
    }
  }

  onActiveTabChange(tab: FormBuilderTab): void {
    if (this.bulkDeleteMode() && tab === 'settings') {
      return;
    }

    this.activeTab.set(tab);
  }

  onRestoreVersion(_fields: FormField[]): void {
    this.selectedFieldId.set(null);
    this.activeTab.set('fields');
    this.builderLoading.set(true);

    this.formStorageService
      .loadForm('items')
      .pipe(
        finalize(() => this.builderLoading.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: saved => {
          if (saved) {
            this.formName = saved.formName || this.formName;
            this.formId = saved.formId ?? null;
            this.applyBuilderSections(
              hydrateSetupSections(
                applyComplianceAllergenMultiSelect(normalizeFieldOrder(saved.fields || [])),
                saved.sections,
              ),
            );
            this.updateBuilderSnapshot();
          }
        },
        error: () => {
          this.toastr.error('Restore succeeded but failed to reload schema');
        },
      });
  }

  onDynamicOptionsLoading(_loading: boolean): void {
    // Reserved for future loading indicators inside the inline builder.
  }

  onVersionsLoadingChange(loading: boolean): void {
    this.builderVersionsLoading.set(loading);
  }

  updateField(updated: FormField): void {
    if (this.bulkDeleteMode()) {
      return;
    }

    const location = findSetupFieldRow(this.builderSections(), updated.id);
    const allowed = location
      ? availableRowWidthPresetsForField(location.row.fields, updated.id)
      : (['third', 'half', 'full'] as const);
    const preset =
      (updated.width ?? 12) <= 4
        ? 'third'
        : (updated.width ?? 12) <= 6
          ? 'half'
          : 'full';
    const safeUpdated: FormField =
      allowed.includes(preset as 'third' | 'half' | 'full')
        ? updated
        : {
            ...updated,
            width:
              location?.row.fields.find((field) => field.id === updated.id)
                ?.width ?? updated.width,
          };

    this.applyBuilderSections(
      updateFieldInSetupSections(this.builderSections(), safeUpdated),
    );

    const normalizedField = this.builderSchema().find(
      (field) => field.id === safeUpdated.id,
    );
    if (normalizedField) {
      this.selectedFieldId.set(normalizedField.id);
      this.activeTab.set('settings');
    }
  }

  saveBuilderForm(): void {
    if (this.bulkDeleteMode()) {
      return;
    }

    const orderedSchema = flattenSetupSections(this.builderSections());
    this.applyBuilderSections(
      hydrateSetupSections(
        orderedSchema,
        serializeSetupSections(this.builderSections()),
      ),
    );
    this.builderLoading.set(true);
    this.formStorageService
      .saveForm('items', {
        formName: this.formName,
        formId: this.formId,
        fields: orderedSchema,
        sections: serializeSetupSections(this.builderSections()),
        markAsDraft: false,
      })
      .pipe(
        finalize(() => this.builderLoading.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: () => {
          this.updateBuilderSnapshot();
          this.toastr.success('Form saved successfully');
          this.closeBuilder();
          this.loadFormFields(true);
        },
        error: error => {
          this.toastr.error(error.error?.message || 'Failed to save form configuration');
        },
      });
  }

  openPreviewModal(): void {
    this.showPreviewModal.set(true);
  }

  closePreviewModal(): void {
    this.showPreviewModal.set(false);
  }

  private closeBuilder(): void {
    this.builderVisible.set(false);
    this.resetBuilderState();
    this.builderExitFromHistory = false;
    // Leave the builder history entry so browser Back/Forward stay in sync.
    if (this.route.snapshot.queryParamMap.has(FORM_BUILDER_QUERY_PARAM)) {
      this.location.back();
    }
  }

  /**
   * Browser Back/Forward for the inline Form Builder. Opening it adds a
   * `?formBuilder=1` entry on the same route (this component and the hidden
   * Create/Edit form stay alive); leaving that entry closes the builder.
   */
  private syncBuilderWithBrowserHistory(): void {
    if (this.route.snapshot.queryParamMap.has(FORM_BUILDER_QUERY_PARAM)) {
      // Reload / deep link with the flag: open the page normally and drop it.
      this.setBuilderQueryParam(false);
    }

    this.route.queryParamMap
      .pipe(skip(1), takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const builderInUrl = params.has(FORM_BUILDER_QUERY_PARAM);
        if (!builderInUrl && this.builderVisible()) {
          if (this.hasBuilderUnsavedChanges()) {
            this.builderExitFromHistory = true;
            this.showBuilderExitConfirm.set(true);
          } else {
            this.closeBuilder();
          }
        } else if (builderInUrl && !this.builderVisible() && !this.builderLoading()) {
          // Browser Forward back onto the builder entry.
          this.onEditForm();
        }
      });
  }

  private setBuilderQueryParam(open: boolean): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [FORM_BUILDER_QUERY_PARAM]: open ? '1' : null },
      queryParamsHandling: 'merge',
      replaceUrl: !open,
    });
  }

  private resetBuilderState(): void {
    this.builderSections.set([]);
    this.builderSchema.set([]);
    this.selectedFieldId.set(null);
    this.activeTab.set('fields');
    this.showPreviewModal.set(false);
    this.savedSnapshot = '';
    this.schemaReady = false;
    this.cancelBulkDeleteMode();
  }

  private applyBuilderSections(sections: SetupFormSection[]): void {
    const next =
      sections.length > 0 ? sections : buildDefaultSetupSections([]);
    this.builderSections.set(next);
    this.builderSchema.set(flattenSetupSections(next));
  }

  /** Drives the builder header's saved / unsaved status text. */
  builderHasUnsavedChanges(): boolean {
    return this.hasBuilderUnsavedChanges();
  }

  private hasBuilderUnsavedChanges(): boolean {
    if (!this.schemaReady) {
      return false;
    }

    return this.serializeBuilderState() !== this.savedSnapshot;
  }

  private updateBuilderSnapshot(): void {
    this.savedSnapshot = this.serializeBuilderState();
  }

  private serializeBuilderState(): string {
    return JSON.stringify({
      fields: this.builderSchema(),
      sections: serializeSetupSections(this.builderSections()),
    });
  }

  /**
   * @param afterBuilderSave Reload after a Form Builder save: keep the values
   *   already entered on this page instead of re-reading the saved record.
   */
  private loadFormFields(afterBuilderSave = false): void {
    this.loading.set(true);

    this.formStorageService
      .loadForm('items')
      .pipe(
        switchMap((res) => {
          if (!res) {
            this.fillLayoutStored.set([]);
            return of([] as DynamicField[]);
          }

          this.fillLayoutStored.set(res.sections || []);
          const fields = applyComplianceAllergenMultiSelect(
            normalizeFieldOrder(res.fields || []) as DynamicField[],
          );

          return loadDynamicDropdownOptions(this.formStorageService, fields).pipe(
            map(() => fields),
          );
        }),
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (fields) => {
          const previousFields = this.formFields();
          const preservedValues = this.latestFormValue();
          const fillFields = hideSetupCategoryFieldInForm(
            hideSetupActiveFieldInForm(
              hideSetupReportingGroupFieldInForm(
                this.enrichReportingGroupFields(fields),
              ),
            ),
          );
          this.formFields.set(fillFields);

          const remappedValues = remapDynamicFormValuesByFieldId(
            preservedValues,
            previousFields,
            fillFields,
          );

          if (Object.keys(remappedValues).length) {
            setTimeout(() => this.dynamicForm()?.patchValue(remappedValues));
          }

          if (this.itemId()) {
            this.loadItem(
              afterBuilderSave && this.loadedRecord()
                ? new Set(previousFields.map((field) => field.id))
                : undefined,
            );
          } else {
            setTimeout(() => {
              this.syncActiveFieldToForm(this.itemActive());
              this.syncReportingGroupFieldToForm(
                this.selectedReportingCategoryId(),
              );
            });
          }
        },
        error: () => {
          this.fillLayoutStored.set([]);
          this.formFields.set([]);
        },
      });
  }

  /**
   * @param keepValuesForFieldIds Fields whose on-page values must be kept
   *   (only fields added in the Form Builder are filled from the record).
   */
  private loadItem(keepValuesForFieldIds?: Set<string>): void {
    this.itemService
      .getItemById(Number(this.itemId()))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res: { data: Record<string, unknown> }) => {
          const item = { ...res.data };

          const fields = this.formFields();
          this.itemActive.set(readSetupActiveFromRecord(item, fields));

          this.loadedRecord.set(item);

          const reportingCategoryId = readSetupReportingGroupFromRecord(item, fields);
          if (reportingCategoryId) {
            this.restoreReportingGroupSelection(reportingCategoryId);
          } else {
            this.selectedReportingCategoryId.set(null);
            this.selectedReportingGroupOption.set(null);
          }

          this.restoreCategorySelection(item, fields);

          const patchData = applySetupReportingGroupToPatchData(
            applySetupActiveToPatchData(
              this.buildItemPatchData(item, fields),
              fields,
              item,
            ),
            fields,
            item,
          );

          if (keepValuesForFieldIds) {
            // After Form Builder save, re-patch ALL values to ensure proper normalization
            // for schema changes (e.g., single-to-multi selection type changes)
            this.latestFormValue.set(patchData);
            setTimeout(() => {
              this.dynamicForm()?.patchValue(patchData);
            });
            return;
          }

          this.latestFormValue.set(patchData);

          setTimeout(() => {
            this.dynamicForm()?.patchValue(patchData);
          });
        },
      });
  }

  private buildItemPatchData(
    item: Record<string, unknown>,
    fields: DynamicField[],
  ): DynamicFormValue {
    const patchData: DynamicFormValue = {};

    for (const field of fields) {
      const value = this.resolveFieldValue(item, field);

      if (field.type === 'checkbox') {
        if (Array.isArray(value)) {
          patchData[field.name] = value;
        } else if (value) {
          patchData[field.name] = [value];
        } else {
          patchData[field.name] = [];
        }
        continue;
      }

      if (field.type === 'select') {
        const normalized = this.normalizeMultiSelectPatchValue(value);

        // Single-select UI still uses a scalar control value.
        patchData[field.name] =
          field.selectionType === 'multi'
            ? normalized
            : normalized.length
              ? normalized[0]
              : '';
        continue;
      }

      patchData[field.name] = value;
    }

    return patchData;
  }

  private getFieldKey(field: DynamicField): string {
    return field.id || field.name;
  }

  private normalizeMultiSelectPatchValue(value: unknown): unknown[] {
    if (Array.isArray(value)) {
      return value.map((item) =>
        item != null && typeof item === 'object'
          ? (item as { id: unknown }).id
          : item,
      );
    }

    if (value == null || value === '') {
      return [];
    }

    if (typeof value === 'object') {
      return [(value as { id: unknown }).id];
    }

    return [value];
  }

  private resolveFieldValue(
    record: Record<string, unknown>,
    field: DynamicField,
  ): unknown {
    const key = this.getFieldKey(field);
    const value = record[key];
    return value === undefined ? record[field.name] : value;
  }

  private mapFormValuesToFieldIds(values: DynamicFormValue): DynamicFormValue {
    const payload: DynamicFormValue = { ...values };

    for (const field of this.formFields()) {
      const key = this.getFieldKey(field);
      const hasNameValue = Object.prototype.hasOwnProperty.call(values, field.name);
      const rawValue = hasNameValue ? values[field.name] : payload[key];

      if (field.type === 'select') {
        const arrayValue = this.normalizeSelectPayloadValue(rawValue);
        payload[key] = arrayValue;
        if (key !== field.name) {
          delete payload[field.name];
        }
        continue;
      }

      if (key === field.name) {
        continue;
      }

      if (hasNameValue) {
        payload[key] = values[field.name];
        delete payload[field.name];
      }
    }

    return payload;
  }

  /** Always persist select values as arrays for single and multi selection. */
  private normalizeSelectPayloadValue(value: unknown): unknown[] {
    if (Array.isArray(value)) {
      return value.filter((item) => item !== '' && item != null);
    }

    if (value == null || value === '') {
      return [];
    }

    if (typeof value === 'object') {
      return [(value as { id: unknown }).id];
    }

    return [value];
  }

  /**
   * Ensures Reporting Group select fields use live category options from
   * ReportingGroupService (localStorage Phase 1), including when the form
   * schema field is named/labelled Reporting Group.
   */
  private enrichReportingGroupFields(fields: DynamicField[]): DynamicField[] {
    const options = this.reportingGroupService.getCategoryOptions().map((option) => ({
      label: option.label,
      value: option.value,
    }));

    return fields.map((field) => {
      if (!isSetupReportingGroupField(field)) {
        return field;
      }

      return {
        ...field,
        options: options as DynamicField['options'],
      };
    });
  }

  readonly showConfirmModal = signal(false);
  confirmModalTitle = '';
  confirmModalDescription = '';

  private pendingAction: 'delete' | 'cancel' | null = null;

  onFormDelete() {
    this.pendingAction = 'delete';

    this.confirmModalTitle = 'Delete Item';
    this.confirmModalDescription =
      'Are you sure you want to delete this item?';

    this.showConfirmModal.set(true);
  }

  onFormCancel() {
    this.pendingAction = 'cancel';

    this.confirmModalTitle = 'Discard Changes';
    this.confirmModalDescription =
      'Are you sure you want to leave this page? Any unsaved changes will be lost.';

    this.showConfirmModal.set(true);
  }

  onConfirmed() {
    this.showConfirmModal.set(false);

    switch (this.pendingAction) {
      case 'delete':
        this.deleteItem();
        break;

      case 'cancel':
        this.router.navigate(['/items']);
        break;
    }

    this.pendingAction = null;
  }

  onClosed() {
    this.showConfirmModal.set(false);
    this.pendingAction = null;
  }

  private deleteItem() {
    const id = this.itemId();

    if (!id) return;

    this.itemService
      .deleteItem(Number(id))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.toastr.success('Item deleted successfully');
          this.router.navigate(['/items']);
        },
        error: (err) => {
          this.toastr.error(
            err?.error?.message || 'Failed to delete item'
          );
        },
      });
  }

  goToItemListing(): void {
    this.router.navigate(['/items']);
  }

  onItemActiveChange(active: boolean): void {
    const next = active === true;
    this.itemActive.set(next);
    this.syncActiveFieldToForm(next);
  }

  private syncActiveFieldToForm(active: boolean): void {
    const patch = setupActivePatchValue(this.formFields(), active);
    if (!patch) {
      return;
    }
    this.dynamicForm()?.patchValue(patch);
    this.latestFormValue.update((current) => ({ ...current, ...patch }));
  }

  private syncReportingGroupFieldToForm(categoryId: string | null): void {
    const patch = setupReportingGroupPatchValue(this.formFields(), categoryId);
    if (!patch) {
      return;
    }
    this.dynamicForm()?.patchValue(patch);
    this.latestFormValue.update((current) => ({ ...current, ...patch }));
  }

  /**
   * Load Reporting Groups from the service for the hierarchical dropdown.
   * The service already has localStorage caching and reload logic.
   */
  private loadReportingGroups(): void {
    this.reportingGroupsLoading.set(true);
    this.reportingGroupService
      .loadGroups()
      .pipe(
        finalize(() => this.reportingGroupsLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          const categoryId =
            this.selectedReportingCategoryId() ??
            readSetupReportingGroupFromRecord(
              this.loadedRecord() ?? {},
              this.formFields(),
            );
          if (categoryId) {
            this.restoreReportingGroupSelection(categoryId);
            this.syncReportingGroupFieldToForm(categoryId);
          }
        },
        error: () => {
          // Service handles empty fallback; we just clear the selection if groups fail.
          this.selectedReportingCategoryId.set(null);
          this.selectedReportingGroupOption.set(null);
        },
      });
  }

  /**
   * Computed list of Reporting Groups for the dropdown UI.
   * Each group includes its nested categories (subgroups).
   */
  readonly reportingGroupsForDropdown = computed(() => {
    return this.reportingGroupService.groups();
  });

  /**
   * Select a Reporting Group or Category (subgroup) from the dropdown.
   * Passing null clears the selection.
   */
  selectReportingGroup(
    groupId: string | null,
    categoryId: string | null,
  ): void {
    if (!groupId) {
      this.selectedReportingCategoryId.set(null);
      this.selectedReportingGroupOption.set(null);
      this.syncReportingGroupFieldToForm(null);
      return;
    }

    const group = this.reportingGroupService.getGroupById(groupId);
    if (!group) {
      return;
    }

    const category = categoryId
      ? group.categories.find((c) => c.id === categoryId)
      : null;

    this.selectedReportingCategoryId.set(categoryId);
    this.selectedReportingGroupOption.set({
      groupId: group.id,
      groupName: group.name,
      categoryId: category?.id ?? null,
      categoryName: category?.name ?? null,
    });
    this.syncReportingGroupFieldToForm(categoryId);

    this.reportingGroupDropdownOpen.set(false);
  }

  /** Toggle the dropdown open state. */
  toggleReportingGroupDropdown(): void {
    this.reportingGroupDropdownOpen.update((open) => !open);
    if (this.reportingGroupDropdownOpen()) {
      this.categoryDropdownOpen.set(false);
    }
  }

  /** Close the dropdown when clicking outside. */
  @HostListener('document:click')
  closeReportingGroupDropdown(): void {
    this.reportingGroupDropdownOpen.set(false);
    this.categoryDropdownOpen.set(false);
  }

  /** Active categories for new assignments, plus inactive current selection when editing. */
  readonly categoriesForDropdown = computed(() => {
    const selectedId = this.selectedCategoryId();
    const options = this.categoryOptions();
    const active = options.filter((category) => category.is_active !== false);
    if (selectedId == null) {
      return active;
    }

    const selected = options.find((category) => Number(category.id) === selectedId);
    if (!selected || selected.is_active !== false) {
      return active;
    }

    // Preserve inactive existing category for display; do not offer other inactive ones.
    return [selected, ...active.filter((category) => Number(category.id) !== selectedId)];
  });

  readonly categoryTriggerLabel = computed(() => {
    if (this.categoriesLoading()) {
      return 'Loading categories...';
    }
    const label = String(this.selectedCategoryLabel() ?? '').trim();
    return label || 'Choose a category';
  });

  toggleCategoryDropdown(): void {
    this.categoryDropdownOpen.update((open) => !open);
    if (this.categoryDropdownOpen()) {
      this.reportingGroupDropdownOpen.set(false);
    }
  }

  selectCategory(category: Category | null): void {
    if (!category) {
      this.selectedCategoryId.set(null);
      this.selectedCategoryLabel.set(null);
      this.categoryDropdownOpen.set(false);
      return;
    }

    const id = Number(category.id);
    if (!Number.isFinite(id) || id <= 0) {
      return;
    }

    // Do not allow newly assigning an inactive category.
    if (category.is_active === false && this.selectedCategoryId() !== id) {
      return;
    }

    this.selectedCategoryId.set(id);
    this.selectedCategoryLabel.set(String(category.name ?? '').trim() || null);
    this.categoryDropdownOpen.set(false);
  }

  clearCategorySelection(): void {
    this.selectCategory(null);
  }

  private loadCategories(): void {
    this.categoriesLoading.set(true);
    this.categoryService
      .getCategories({ page: 1, limit: 200 })
      .pipe(
        finalize(() => this.categoriesLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (res) => {
          const rows = Array.isArray(res?.data) ? res.data : [];
          this.categoryOptions.set(rows);
          this.syncSelectedCategoryLabel();
        },
        error: () => {
          this.categoryOptions.set([]);
        },
      });
  }

  private restoreCategorySelection(
    item: Record<string, unknown>,
    fields: readonly DynamicField[],
  ): void {
    const categoryId = readSetupCategoryIdFromRecord(item, fields);
    const nestedName = readSetupCategoryNameFromRecord(item);

    this.selectedCategoryId.set(categoryId);
    if (nestedName) {
      this.selectedCategoryLabel.set(nestedName);
    } else {
      this.syncSelectedCategoryLabel();
    }

    // Ensure inactive assigned category remains visible in the dropdown list.
    if (categoryId != null) {
      const existing = this.categoryOptions().some(
        (category) => Number(category.id) === categoryId,
      );
      if (!existing) {
        const nested = item['category'];
        const name =
          nestedName ||
          (nested && typeof nested === 'object'
            ? String((nested as { name?: unknown }).name ?? '').trim()
            : '');
        this.categoryOptions.update((rows) => [
          {
            id: categoryId,
            name: name || `Category #${categoryId}`,
            is_active: false,
            description: null,
          },
          ...rows,
        ]);
      }
    }
  }

  private syncSelectedCategoryLabel(): void {
    const selectedId = this.selectedCategoryId();
    if (selectedId == null) {
      if (!this.selectedCategoryLabel()) {
        this.selectedCategoryLabel.set(null);
      }
      return;
    }

    const match = this.categoryOptions().find(
      (category) => Number(category.id) === selectedId,
    );
    if (match) {
      this.selectedCategoryLabel.set(String(match.name ?? '').trim() || null);
    }
  }

  /**
   * Get the display label for the currently selected Reporting Group / Category.
   * Used in the dropdown trigger button.
   */
  readonly selectedReportingGroupLabel = computed(() => {
    const selection = this.selectedReportingGroupOption();
    if (!selection) {
      return 'Choose a group';
    }

    if (selection.categoryName) {
      return `${selection.groupName} / ${selection.categoryName}`;
    }

    return selection.groupName;
  });

  /**
   * Computed groups that have at least one category (subgroup).
   * Used to hide empty groups in the dropdown if desired.
   */
  readonly groupsWithCategories = computed(() => {
    return this.reportingGroupService.groups().filter(
      (group) => group.categories.length > 0,
    );
  });

  /**
   * Restore the Reporting Group selection from a saved category id.
   * Looks up the category across all groups and populates the dropdown state.
   */
  private restoreReportingGroupSelection(categoryId: string): void {
    this.selectedReportingCategoryId.set(categoryId);

    for (const group of this.reportingGroupService.groups()) {
      const category = group.categories.find((c) => c.id === categoryId);
      if (category) {
        this.selectedReportingGroupOption.set({
          groupId: group.id,
          groupName: group.name,
          categoryId: category.id,
          categoryName: category.name,
        });
        this.syncReportingGroupFieldToForm(categoryId);
        return;
      }
    }

    // Groups may still be loading, or the category was deleted.
    this.selectedReportingGroupOption.set(null);
    this.syncReportingGroupFieldToForm(categoryId);
  }

}
