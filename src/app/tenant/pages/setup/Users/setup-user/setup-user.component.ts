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
import { TenantUserService } from '../../../../../services/tenant-user.service';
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
import { USER_MODULE_FIELD_GROUPS } from '../../shared/module-fields/user-module-fields';
import {
  applySetupActiveToPatchData,
  applySetupActiveToPayload,
  hideSetupActiveFieldInForm,
  readSetupActiveFromRecord,
  setupActivePatchValue,
} from '../../shared/setup-active-field.utils';

/** Query param marking the browser-history entry of the open Form Builder. */
const FORM_BUILDER_QUERY_PARAM = 'formBuilder';

@Component({
  selector: 'app-setup-user',
  standalone: false,
  templateUrl: './setup-user.component.html',
  styleUrl: './setup-user.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetupUserComponent {
  private readonly toastr = inject(ToastrService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly formStorageService = inject(FormStorageService);
  private readonly userService = inject(TenantUserService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly layoutChrome = inject(TenantLayoutChromeService);
  private readonly location = inject(Location);

  private readonly dynamicForm = viewChild(DynamicFormComponent);
  private readonly canvasComponent = viewChild.required('canvasComponent', { read: SetupFormLayoutCanvasComponent });

  readonly loading = signal(false);
  /** True while create/update user API is in flight. */
  readonly submitting = signal(false);
  readonly formFields = signal<DynamicField[]>([]);
  /** Stored schema.sections for fill-form row layout (empty = default stack). */
  readonly fillLayoutStored = signal<unknown[]>([]);
  readonly userId = signal('');
  readonly latestFormValue = signal<DynamicFormValue>({});
  /** Raw API record for edit-page header identity (name / meta). */
  readonly loadedRecord = signal<Record<string, unknown> | null>(null);
  /** Header Active toggle — mirrors the Form Builder Active field value. */
  readonly userActive = signal(true);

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

  readonly paletteListId = 'userSetupPaletteList';
  readonly canvasListId = 'userSetupCanvasList';
  /** Module Fields tab of the builder's field library (users only). */
  readonly moduleFieldGroups = USER_MODULE_FIELD_GROUPS;

  private formName = 'Users Dynamic Form';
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
  readonly showEmptyState = computed(
    () => !this.loading() && !this.hasFormFields() && !this.builderVisible()
  );
  readonly isEditMode = computed(() => !!this.userId());
  readonly builderHeaderTitle = computed(() =>
    this.isEditMode() ? 'User form' : 'New user form',
  );
  readonly entityHeaderIdentity = computed(() => {
    const id = this.userId();
    if (!id) {
      return null;
    }
    const fields = this.formFields();
    const record = this.loadedRecord();
    return buildSetupEntityHeaderIdentity({
      entityKind: 'user',
      entityId: id,
      fields,
      record,
      // Resolve Role / Job Position select IDs to labels for the edit subtitle.
      formValues: this.resolveHeaderMetaFormValues(
        fields,
        this.latestFormValue(),
        record,
      ),
    });
  });
  readonly pageTitle = computed(() => {
    if (!this.isEditMode()) {
      return 'Add user';
    }
    return this.entityHeaderIdentity()?.title || 'Edit user';
  });
  readonly pageAvatarInitials = computed(
    () => this.entityHeaderIdentity()?.initials || '',
  );
  readonly pageSubtitle = computed(
    () => this.entityHeaderIdentity()?.subtitle || '',
  );
  readonly showUserFormLoader = computed(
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
    this.userId.set(this.route.snapshot.paramMap.get('id') || '');
    this.loadFormFields();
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

    this.syncActiveFieldToForm(this.userActive());

    if (!form.validate()) {
      this.toastr.error('Please fill in all required fields.');
      return;
    }

    const formValues = applySetupActiveToPayload(
      this.mapFormValuesToFieldIds(form.value),
      this.formFields(),
      this.userActive(),
    );
    const id = this.userId();

    this.submitting.set(true);

    const request$ = id
      ? this.userService.updateUser(Number(id), formValues)
      : this.userService.createUser(formValues);

    request$
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.toastr.success(id ? 'User updated successfully' : 'User created successfully');
          this.router.navigate(['/users']);
        },
        error: (err) => {
          if (!id) {
            console.error('Create user error:', err);
          }
          this.toastr.error(
            err?.error?.message || (id ? 'Failed to update user' : 'Failed to create user'),
          );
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
      .loadForm('users')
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
                normalizeFieldOrder(saved.fields || []),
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
      .loadForm('users')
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
                normalizeFieldOrder(saved.fields || []),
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
      .saveForm('users', {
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
      .loadForm('users')
      .pipe(
        switchMap((res) => {
          if (!res) {
            this.fillLayoutStored.set([]);
            return of([] as DynamicField[]);
          }

          this.fillLayoutStored.set(res.sections || []);
          const fields = normalizeFieldOrder(
            res.fields || [],
          ) as DynamicField[];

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
          const fillFields = hideSetupActiveFieldInForm(fields);
          this.formFields.set(fillFields);

          const remappedValues = remapDynamicFormValuesByFieldId(
            preservedValues,
            previousFields,
            fillFields,
          );

          if (Object.keys(remappedValues).length) {
            setTimeout(() => this.dynamicForm()?.patchValue(remappedValues));
          }

          if (this.userId()) {
            this.loadUser(
              afterBuilderSave && this.loadedRecord()
                ? new Set(previousFields.map((field) => field.id))
                : undefined,
            );
          } else {
            setTimeout(() => this.syncActiveFieldToForm(this.userActive()));
          }
        },
        error: () => {
          this.formFields.set([]);
        },
      });
  }

  /**
   * @param keepValuesForFieldIds Fields whose on-page values must be kept
   *   (only fields added in the Form Builder are filled from the record).
   */
  private loadUser(keepValuesForFieldIds?: Set<string>): void {
    this.userService
      .getUserById(Number(this.userId()))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res: { data: Record<string, unknown> }) => {
          const user = { ...res.data };

          if (user['plain_password']) {
            user['password'] = user['plain_password'];
          }

          const fields = this.formFields();
          this.userActive.set(readSetupActiveFromRecord(user, fields));

          this.loadedRecord.set(user);
          const patchData = applySetupActiveToPatchData(
            this.buildUserPatchData(user, fields),
            fields,
            user,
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

  private buildUserPatchData(
    user: Record<string, unknown>,
    fields: DynamicField[],
  ): DynamicFormValue {
    const patchData: DynamicFormValue = {};

    for (const field of fields) {
      const value = this.resolveFieldValue(user, field);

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

  readonly showConfirmModal = signal(false);
  confirmModalTitle = '';
  confirmModalDescription = '';

  private pendingAction: 'delete' | 'cancel' | null = null;

  onFormDelete() {
    this.pendingAction = 'delete';

    this.confirmModalTitle = 'Delete User';
    this.confirmModalDescription =
      'Are you sure you want to delete this user?';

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
        this.deleteUser();
        break;

      case 'cancel':
        this.router.navigate(['/users']);
        break;
    }

    this.pendingAction = null;
  }

  onClosed() {
    this.showConfirmModal.set(false);
    this.pendingAction = null;
  }

  private deleteUser() {
    const id = this.userId();

    if (!id) return;

    this.userService
      .deleteUser(Number(id))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.toastr.success('User deleted successfully');
          this.router.navigate(['/users']);
        },
        error: (err) => {
          this.toastr.error(
            err?.error?.message || 'Failed to delete user'
          );
        },
      });
  }

  goToUserListing(): void {
    this.router.navigate(['/users']);
  }

  onUserActiveChange(active: boolean): void {
    const next = active === true;
    this.userActive.set(next);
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

  /**
   * Header subtitle meta (Role, Job Position, etc.) stores select IDs in the
   * form model. Prefer option labels / nested record names so the subtitle
   * shows "Admin · Line cook" instead of "2 · 6".
   */
  private resolveHeaderMetaFormValues(
    fields: DynamicField[],
    formValues: DynamicFormValue,
    record: Record<string, unknown> | null,
  ): DynamicFormValue {
    const enriched: DynamicFormValue = { ...formValues };
    const metaKeyRe =
      /(job[_\s-]?position|job[_\s-]?title|role|position|department|team|group)/i;

    for (const field of fields) {
      const keys = [field.id, field.name, field.label]
        .map((value) => String(value ?? '').trim())
        .filter(Boolean);
      if (!metaKeyRe.test(keys.join(' '))) {
        continue;
      }

      const raw =
        formValues[field.name] ??
        formValues[field.id] ??
        record?.[field.name] ??
        record?.[field.id];

      const label =
        this.resolveSelectDisplayLabel(field, raw) ||
        (raw != null && raw !== ''
          ? this.resolveRelatedRecordLabel(record, field, raw)
          : '');

      if (!label) {
        continue;
      }

      enriched[field.name] = label;
      if (field.id && field.id !== field.name) {
        enriched[field.id] = label;
      }
    }

    return enriched;
  }

  private resolveSelectDisplayLabel(
    field: DynamicField,
    value: unknown,
  ): string {
    if (value == null || value === '') {
      return '';
    }

    if (typeof value === 'object' && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      const nested = record['name'] ?? record['label'] ?? record['title'];
      if (nested != null && nested !== '') {
        return String(nested).trim();
      }
    }

    const rawIds = Array.isArray(value) ? value : [value];
    const labels: string[] = [];

    for (const rawId of rawIds) {
      if (rawId == null || rawId === '') {
        continue;
      }

      if (typeof rawId === 'object') {
        const record = rawId as Record<string, unknown>;
        const nested = record['name'] ?? record['label'] ?? record['title'];
        if (nested != null && nested !== '') {
          labels.push(String(nested).trim());
          continue;
        }
      }

      const idText = String(rawId);
      const options = field.options ?? [];
      for (const option of options) {
        if (option == null || typeof option !== 'object') {
          continue;
        }
        const opt = option as { id?: unknown; value?: unknown; label?: unknown };
        const optionId = opt.value ?? opt.id;
        if (optionId == null || String(optionId) !== idText) {
          continue;
        }
        const label = String(opt.label ?? '').trim();
        if (label) {
          labels.push(label);
          break;
        }
      }
    }

    return labels.join(', ');
  }

  private resolveRelatedRecordLabel(
    record: Record<string, unknown> | null,
    field: DynamicField,
    rawValue: unknown,
  ): string {
    if (!record) {
      return '';
    }

    const directCandidates = [record[field.name], record[field.id]];
    const relatedCandidates = [
      record['role'],
      record['Role'],
      record['job_position'],
      record['jobPosition'],
      record['job_title'],
      record['jobTitle'],
      record['position'],
      record['Position'],
    ];

    const targetIds = new Set(
      (Array.isArray(rawValue) ? rawValue : [rawValue])
        .map((item) => {
          if (item != null && typeof item === 'object') {
            return String((item as { id?: unknown }).id ?? '');
          }
          return item == null || item === '' ? '' : String(item);
        })
        .filter(Boolean),
    );

    for (const candidate of directCandidates) {
      const name = this.readRelatedName(candidate);
      if (name) {
        return name;
      }
    }

    // Generic relation keys must match the select value ID.
    if (!targetIds.size) {
      return '';
    }

    for (const candidate of relatedCandidates) {
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        continue;
      }
      const related = candidate as Record<string, unknown>;
      if (related['id'] == null || !targetIds.has(String(related['id']))) {
        continue;
      }
      const name = this.readRelatedName(related);
      if (name) {
        return name;
      }
    }

    return '';
  }

  private readRelatedName(value: unknown): string {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return '';
    }
    const record = value as Record<string, unknown>;
    const name = record['name'] ?? record['label'] ?? record['title'];
    return name != null ? String(name).trim() : '';
  }

}
