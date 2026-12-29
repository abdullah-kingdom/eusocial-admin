import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChildren,
  OnDestroy,
} from '@angular/core';
import { AbstractControl, FormBuilder, FormGroup } from '@angular/forms';
import {
  extractSelectedSourceIds,
  formatRepeaterInstanceLabel,
  isRepeaterAnswerMap,
  isRuntimeRepeaterField as isConfiguredRuntimeRepeaterField,
  normalizeRepeaterAnswerMap,
  normalizeRepeaterConfig,
  resolveRepeaterSourceItemLabel,
} from '../../tenant/form-builder/utils/repeater-field.utils';
import { Subscription, forkJoin, merge, of } from 'rxjs';
import { catchError, take } from 'rxjs/operators';
import {
  DynamicField,
  DynamicFieldOption,
  DynamicFormValue,
} from '../../interfaces/dynamic-field';
import {
  LocationCacheService,
  LocationKind,
} from '../../services/location-cache.service';
import { TenantJobPositionService } from '../../services/tenant-job-position.service';
import {
  ConditionalFieldEffects,
  buildValuesByFieldId,
  collectValueSourceFieldIds,
  collectWhenFieldIds,
  conditionalEffectsEqual,
  evaluateConditionGroup,
  extractRelatedRecordsFromResponse,
  getPrimarySetValueSource,
  hasSetValueAction,
  normalizeFieldConditionRules,
  normalizeRelatedEndpointKey,
  normalizeValueSource,
  RelatedRecordLookup,
  resolveAllConditionalEffects,
  collectDynamicDefaultSkipFieldIds,
  DynamicDefaultPropertyColumn,
  resolveDynamicDefaultValues,
  resolveSetValueFromAction,
  setValuesEqual,
  shouldApplyDynamicDefaultResolvedValue,
  supportsSetValueFieldType,
  hasPopulatedAnswerValue,
  isDynamicDefaultValueSource,
  normalizeDefaultValueSource,
} from '../conditional-logic';
import { DynamicModuleOptionsService } from '../../tenant/form-builder/services/dynamic-module-options.service';
import { FormStorageService } from '../../tenant/forms/services/form-storage.service';
import {
  getDynamicFieldErrorMessage,
  shouldShowDynamicFieldError,
} from './dynamic-form.validation';
import {
  buildDynamicFormGroupConfig,
  getFieldValidators,
  getInitialFieldValue,
  getOptionValue,
  isMultiSelectField,
  normalizeCheckboxFormValue,
  serializeDynamicFieldsSchema,
  sortDynamicFields,
  syncRepeaterFormGroup,
} from './dynamic-form.builder';
import {
  allowsDecimalPoint,
  getNumberFieldStep,
  isPhoneNumberField,
  sanitizeNumberFieldInput,
} from './number-field.utils';
import { getFieldCharacterLimit } from './character-limit.utils';
import {
  earlierIsoDate,
  getRangePlaceholderFrom as resolveRangePlaceholderFrom,
  getRangePlaceholderTo as resolveRangePlaceholderTo,
  getRangeSideLabel as resolveRangeSideLabel,
  laterIsoDate,
  normalizeRangeTimeFormat,
  normalizeRangeType,
  normalizeRangeValue,
  normalizeTimeTo24h,
  parseRangeNumber,
  RangeFieldValue,
  resolveRangeStep,
  sanitizeRangeNumberInput,
} from './range-field.utils';
import { DropdownOverlayService } from '../directives/dropdown-panel/dropdown-overlay.service';
import { ToastrService } from 'ngx-toastr';
import { FormImageUploadService } from '../../tenant/form-builder/services/form-image-upload.service';
import { ImageFile } from '../../tenant/form-builder/models/image-file.model';
import {
  cloneImageFiles,
  filterAnswerImages,
  getImageUploadRejectionReason,
  IMAGE_ACCEPT_ATTRIBUTE,
  IMAGE_TYPE_ERROR_MESSAGE,
  readImageMultiple,
  resolveImageDisplayUrl,
  resolveMaxFiles,
  resolveMinFiles,
} from '../../tenant/form-builder/utils/image-field.utils';
import {
  getRatingStarValues,
  normalizeMaxRating,
  normalizeRatingValue,
} from './rating-field.utils';
import {
  canvasToSignatureFile,
  clearSignatureCanvas,
  getSignatureDisplayUrl,
  getSignaturePointerPosition,
  hasSignatureValue,
  isSignatureCanvasEmpty,
  normalizeSignatureValue,
  prepareSignatureCanvas,
  SignatureValue,
} from './signature-field.utils';
import {
  composeTimeFrom12h,
  formatTimeFieldDisplay,
  getTimeHour12,
  getTimeMeridiem,
  getTimeMinute,
  normalizeTimeFieldFormat,
  normalizeTimeFieldValue,
  TIME_HOUR_OPTIONS_12,
  TIME_MERIDIEM_OPTIONS,
  TIME_MINUTE_OPTIONS,
  TimeMeridiem,
} from './time-field.utils';
import {
  MeasurementFieldValue,
  normalizeMeasurementValue,
  resolveMeasurementMaxValue,
  resolveMeasurementMinValue,
} from './measurement-field.utils';
import {
  getDefaultUnitCode,
  getUnitSymbol,
  getUnitsForFieldType,
  isMeasurementFieldType,
  MeasurementUnit,
  normalizeMeasurementUnitCode,
  normalizeMeasurementUnitMode,
} from './measurement-units';
import {
  parseVoiceTranscript,
  VoiceApplyResult,
} from '../voice/voice-field.adapter';

export interface DynamicFormSectionLayout {
  id: string;
  name: string;
  rows: DynamicField[][];
}

export interface DynamicFormSectionHeadingItem {
  kind: 'heading';
  id: string;
  name: string;
  key: string;
}

export interface DynamicFormFieldItem {
  kind: 'field';
  field: DynamicField;
  /** True when this field starts a new logical API row. */
  rowStart: boolean;
  key: string;
}

export type DynamicFormLayoutItem = DynamicFormSectionHeadingItem | DynamicFormFieldItem;

@Component({
  selector: 'app-dynamic-form',
  standalone: false,
  templateUrl: './dynamic-form.component.html',
  styleUrl: './dynamic-form.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DynamicFormComponent implements OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly overlayService = inject(DropdownOverlayService);
  private readonly locationCache = inject(LocationCacheService);
  private readonly jobPositionService = inject(TenantJobPositionService);
  private readonly formImageUploadService = inject(FormImageUploadService);
  private readonly dynamicModuleOptions = inject(DynamicModuleOptionsService);
  private readonly formStorage = inject(FormStorageService);
  private readonly toastr = inject(ToastrService);

  readonly selectDropdownGroup = 'dynamic-form-select';

  readonly fields = input.required<DynamicField[]>();
  /**
   * Enables Country → State → City dependency handling. Only Create/Edit pages
   * opt in. Child lists are loaded lazily from /states and /cities when a parent
   * is selected; they are not preloaded.
   */
  readonly enableLocationDependencies = input(false);
  /**
   * Setup User only: when both Department and Job Position/Position selects
   * exist, Job Position options are filtered by the selected Department.
   */
  readonly enableDepartmentJobPositionDependencies = input(false);
  /** When true, only the field matching `activeFieldId` is rendered (Typeform mode). */
  readonly typeformMode = input(false);
  readonly activeFieldId = input<string | null>(null);
  /**
   * Optional sections -> rows -> fields layout, used ONLY by the Employee
   * Portal Regular Form. When empty (default) the classic flat grid renders
   * exactly as before, so every other consumer is unaffected.
   */
  readonly layoutSections = input<DynamicFormSectionLayout[]>([]);
  /**
   * Setup User, Item, and Vendor forms: use each field's stored width
   * (1/3, 1/2, or full) for every field type. Left off everywhere else.
   */
  readonly honorFieldWidth = input(false);
  /** Employee Form Template and its Preview: use saved widths for Long Text Area and Image. */
  readonly respectTextareaAndImageWidth = input(false);
  readonly valueChange = output<DynamicFormValue>();

  /**
   * True when the sectioned Regular Form layout is active. When false the
   * classic flat grid (the default for Tenant Admin and every other consumer)
   * renders exactly as before.
   */
  readonly isSectionedLayout = computed(() => this.layoutSections().length > 0);

  /**
   * Single ordered stream of grid items: section headings interleaved with the
   * fields from each section/row. Rendered directly inside the `[formGroup]`
   * form so every `formControlName` stays within the existing FormGroup context.
   * When not sectioned it is simply the flat field list (classic behavior).
   */
  readonly layoutItems = computed<DynamicFormLayoutItem[]>(() => {
    const sections = this.layoutSections();
    if (!sections.length) {
      return this.sortedFields().map((field) => ({
        kind: 'field' as const,
        field,
        rowStart: false,
        key: `field:${field.id}:${field.name}`,
      }));
    }

    const items: DynamicFormLayoutItem[] = [];
    for (const section of sections) {
      items.push({
        kind: 'heading',
        id: section.id,
        name: section.name,
        key: `heading:${section.id}`,
      });
      for (const row of section.rows) {
        row.forEach((field, index) => {
          items.push({
            kind: 'field',
            field,
            rowStart: index === 0,
            key: `field:${field.id}:${field.name}`,
          });
        });
      }
    }
    return items;
  });

  form!: FormGroup;
  readonly sortedFields = signal<DynamicField[]>([]);
  readonly formReady = signal(false);
  readonly imageUploading = signal<Record<string, boolean>>({});
  readonly signatureUploading = signal<Record<string, boolean>>({});
  readonly imageLightboxUrl = signal<string | null>(null);
  readonly showPasswords = signal<Record<string, boolean>>({});
  readonly selectSearchQueries = signal<Record<string, string>>({});
  private readonly signaturePads = viewChildren<ElementRef<HTMLCanvasElement>>('signaturePad');

  private signatureStroke: {
    fieldName: string;
    drawing: boolean;
    dirty: boolean;
  } | null = null;
  /**
   * Per-field option lists that override the field's own `options` for the
   * dependent location dropdowns (State/City). Empty until a parent is chosen.
   */
  readonly locationOptionOverrides = signal<Record<string, DynamicFieldOption[]>>({});
  readonly conditionalEffects = signal<Record<string, ConditionalFieldEffects>>({});
  private fieldsSchemaKey = '';
  private applyingConditionalState = false;
  private applyingDynamicDefaults = false;
  /**
   * Field ids hydrated from submitted/draft answers — never overwrite with
   * dynamic defaults on later refreshes.
   */
  private readonly answerProtectedFieldIds = new Set<string>();
  /**
   * Field ids the user has manually edited. Durable across related-load
   * refreshes and value-change re-resolves (not solely dirty/touched).
   */
  private readonly userEditedFieldIds = new Set<string>();
  private readonly relatedRecordsByEndpoint = new Map<string, Record<string, unknown>[]>();
  private readonly relatedRecordsLoading = new Set<string>();
  /**
   * Related Data property metadata for Dynamic Default relationship resolution.
   * Keys: `${sourceFieldId}::${property}` and bare `property`.
   */
  private readonly relatedPropertyColumns = new Map<string, DynamicDefaultPropertyColumn>();

  /** Resolved Country/State/City fields for the current schema. */
  private locationFields: Partial<Record<LocationKind, DynamicField>> = {};

  /** Setup User: Department → Job Position dependency fields (when both exist). */
  private departmentField: DynamicField | null = null;
  private jobPositionField: DynamicField | null = null;
  private jobPositionLoadToken = 0;
  readonly jobPositionOptionsLoading = signal(false);

  readonly filteredSelectOptions = computed(() => {
    const queries = this.selectSearchQueries();
    const overrides = this.locationOptionOverrides();
    const result: Record<string, (string | number | DynamicFieldOption)[]> = {};

    for (const field of this.sortedFields()) {
      if (field.type !== 'select') {
        continue;
      }

      const options = overrides[field.name] ?? field.options ?? [];
      const query = (queries[field.name] ?? '').trim().toLowerCase();

      result[field.name] = query
        ? options.filter((option) =>
            this.getOptionLabel(option).toLowerCase().includes(query),
          )
        : options;
    }

    return result;
  });

  private formChangesSub?: Subscription;

  constructor() {
    effect(
      () => {
        this.syncFormToFields(this.fields());
      },
      { allowSignalWrites: true },
    );

    effect(() => {
      if (!this.formReady()) {
        return;
      }

      // Touch ViewChildren so the effect re-runs when pads appear/update.
      const pads = this.signaturePads();
      if (!pads.length) {
        return;
      }

      queueMicrotask(() => this.syncSignaturePadsFromValues());
    });

    effect(() => {
      if (!this.typeformMode() || !this.activeFieldId() || !this.formReady()) {
        return;
      }

      queueMicrotask(() => {
        this.syncSignaturePadsFromValues();
        this.cdr.markForCheck();
      });
    });
  }

  ngOnDestroy(): void {
    this.formChangesSub?.unsubscribe();
  }

  get value(): DynamicFormValue {
    const raw = this.form?.getRawValue() ?? {};
    return this.toLocationSubmitValues(
      this.normalizeImageFormValue(
        normalizeCheckboxFormValue(raw, this.sortedFields()),
      ),
    );
  }

  get invalid(): boolean {
    return this.form?.invalid ?? true;
  }

  getControl(name: string): AbstractControl | null {
    return this.form?.get(name) ?? null;
  }

  validate(): boolean {
    this.markAllAsTouched();
    return this.form?.valid ?? false;
  }

  validateField(fieldId: string): boolean {
    const field = this.sortedFields().find((item) => item.id === fieldId);
    if (!field) {
      return true;
    }

    const control = this.getControl(field.name);
    if (!control || control.disabled) {
      return true;
    }

    control.markAsTouched();
    control.updateValueAndValidity();
    this.cdr.markForCheck();
    return control.valid;
  }

  markAllAsTouched(): void {
    this.form?.markAllAsTouched();
    this.cdr.markForCheck();
  }

  patchValue(values: DynamicFormValue): void {
    if (!this.form || !values) return;

    const normalized: DynamicFormValue = { ...values };
    for (const field of this.sortedFields()) {
      if (!Object.prototype.hasOwnProperty.call(normalized, field.name)) {
        continue;
      }

      if (field.type === 'image') {
        normalized[field.name] = filterAnswerImages(normalized[field.name]);
      } else if (field.type === 'rating') {
        normalized[field.name] = normalizeRatingValue(
          normalized[field.name],
          normalizeMaxRating(field.maxRating),
        );
      } else if (field.type === 'signature') {
        normalized[field.name] = normalizeSignatureValue(normalized[field.name]);
      } else if (field.type === 'time') {
        normalized[field.name] = normalizeTimeFieldValue(normalized[field.name]);
      }
    }

    this.form.patchValue(normalized);
    this.syncAllRepeaterControls();
    this.refreshLocationOptionsFromValues();
    this.refreshDepartmentJobPositionOptionsFromValues();
    this.refreshConditionalEffects();
    this.syncAllRepeaterControls();
    this.emitNormalizedValue();
    this.syncSignaturePadsFromValues();
    this.cdr.markForCheck();
  }

  resetToDefaults(): void {
    if (!this.form) return;

    for (const field of this.sortedFields()) {
      const control = this.form.get(field.name);
      if (!control) {
        continue;
      }
      if (this.isRuntimeRepeaterField(field) && control instanceof FormGroup) {
        for (const key of Object.keys(control.controls)) {
          control.removeControl(key, { emitEvent: false });
        }
        continue;
      }
      control.setValue(this.getInitialValue(field));
    }

    this.syncAllRepeaterControls();
    this.imageUploading.set({});
    this.signatureUploading.set({});
    this.refreshConditionalEffects();
    this.emitNormalizedValue();
    this.syncSignaturePadsFromValues();
    this.cdr.markForCheck();
  }

  getColClass(field: DynamicField): string {
    const width = field.width ?? 6;
    return `col-md-${width}`;
  }

  isFieldVisible(field: DynamicField): boolean {
    const effect = this.conditionalEffects()[field.id];
    return effect ? effect.visible : field.isShow !== false;
  }

  shouldRenderField(field: DynamicField): boolean {
    if (!this.typeformMode()) {
      return true;
    }

    const activeId = this.activeFieldId();
    return !!activeId && field.id === activeId;
  }

  isFieldRequired(field: DynamicField): boolean {
    return this.conditionalEffects()[field.id]?.required ?? !!field.required;
  }

  isFieldDisabled(field: DynamicField): boolean {
    if (this.conditionalEffects()[field.id]?.disabled === true) {
      return true;
    }
    // Job Position stays disabled until a Department is selected (User form).
    if (
      this.enableDepartmentJobPositionDependencies() &&
      this.departmentField &&
      this.jobPositionField &&
      field.id === this.jobPositionField.id &&
      this.isEmptyValue(this.controlValue(this.departmentField))
    ) {
      return true;
    }
    return false;
  }

  isJobPositionOptionsLoading(field: DynamicField): boolean {
    return (
      this.enableDepartmentJobPositionDependencies() &&
      !!this.jobPositionField &&
      field.id === this.jobPositionField.id &&
      this.jobPositionOptionsLoading()
    );
  }

  getConditionalEffects(): Record<string, ConditionalFieldEffects> {
    return this.conditionalEffects();
  }

  applyVoiceTranscript(field: DynamicField, transcript: string): VoiceApplyResult {
    const result = parseVoiceTranscript(field, transcript, {
      getFieldOptions: (item) => this.getFieldOptions(item),
    });

    if (!result.success || result.parsedValue === undefined) {
      return result;
    }

    const control = this.getControl(field.name);
    if (!control || control.disabled) {
      return { success: false, unsupported: true };
    }

    let nextValue = result.parsedValue;

    if (isMeasurementFieldType(field.type)) {
      const current = normalizeMeasurementValue(control.value, field.type, {
        unitMode: normalizeMeasurementUnitMode(field.unitMode),
        unit: field.unit,
      });
      const parsed = normalizeMeasurementValue(result.parsedValue, field.type, {
        unitMode: normalizeMeasurementUnitMode(field.unitMode),
        unit: field.unit,
      });
      nextValue = {
        value: parsed.value,
        unit: current.unit ?? parsed.unit,
      };
    }

    // Multi-select voice merges spoken options with any already clicked values.
    if (
      field.type === 'select' &&
      isMultiSelectField(field) &&
      Array.isArray(nextValue)
    ) {
      const current = Array.isArray(control.value) ? control.value : [];
      const merged = [...current];
      for (const value of nextValue) {
        if (!merged.some((item) => String(item) === String(value))) {
          merged.push(value);
        }
      }
      nextValue = merged;
    }

    control.setValue(nextValue);
    control.markAsDirty();
    control.markAsTouched();
    control.updateValueAndValidity();

    if (field.type === 'select') {
      this.handleLocationSelection(field);
      this.handleDepartmentJobPositionSelection(field);
    }

    this.refreshConditionalEffects();
    this.emitNormalizedValue();
    this.cdr.markForCheck();
    return { success: true };
  }

  getErrorMessage(field: DynamicField): string | null {
    if (this.isRuntimeRepeaterField(field)) {
      const control = this.getControl(field.name);
      // Parent-level message only (e.g. required with zero selected items).
      // Per-instance errors render next to each repeated control.
      if (!control?.errors?.['repeaterRequiredSelection']) {
        return null;
      }
      return getDynamicFieldErrorMessage(
        field,
        control,
        shouldShowDynamicFieldError(control),
      );
    }
    const control = this.getControl(field.name);
    return getDynamicFieldErrorMessage(
      field,
      control,
      shouldShowDynamicFieldError(control),
    );
  }

  /**
   * Runtime repeater expansion is Regular Form / Template Preview only.
   * Typeform mode keeps a non-expanded control path (Phase 2 scope).
   */
  isRuntimeRepeaterField(field: DynamicField): boolean {
    return !this.typeformMode() && isConfiguredRuntimeRepeaterField(field);
  }

  getRepeaterInstances(
    field: DynamicField,
  ): Array<{ id: string; label: string }> {
    if (!this.isRuntimeRepeaterField(field) || !this.form) {
      return [];
    }

    const config = normalizeRepeaterConfig(field.repeaterConfig);
    if (!config) {
      return [];
    }

    const source = this.sortedFields().find(
      (item) => item.id === config.sourceFieldId,
    );
    if (!source) {
      return [];
    }

    const selectedIds = extractSelectedSourceIds(
      this.form.get(source.name)?.value,
    );
    const options = this.getFieldOptions(source);

    return selectedIds.map((id) => ({
      id,
      label: formatRepeaterInstanceLabel(
        resolveRepeaterSourceItemLabel(id, options),
        field.label,
      ),
    }));
  }

  getRepeaterInstanceControl(
    field: DynamicField,
    instanceId: string,
  ): AbstractControl | null {
    return this.form?.get([field.name, instanceId]) ?? null;
  }

  getRepeaterInstanceErrorMessage(
    field: DynamicField,
    instanceId: string,
    instanceLabel: string,
  ): string | null {
    const control = this.getRepeaterInstanceControl(field, instanceId);
    return getDynamicFieldErrorMessage(
      { ...field, label: instanceLabel || field.label },
      control,
      shouldShowDynamicFieldError(control),
    );
  }

  getOptionLabel(option: string | number | DynamicFieldOption): string {
    if (typeof option === 'string' || typeof option === 'number') {
      return String(option);
    }
    return option.label;
  }

  /** Typeform-style A–Z marker for single-select options (presentation only). */
  getTypeformOptionLetter(index: number): string {
    if (index < 0) {
      return '';
    }

    if (index < 26) {
      return String.fromCharCode(65 + index);
    }

    return String(index + 1);
  }

  getOptionValue(option: string | number | DynamicFieldOption, index = 0): string | number {
    return getOptionValue(option, index);
  }

  /**
   * Effective options for a field: a location dependency override when present,
   * otherwise the field's own options. Used by the template for empty-state and
   * label resolution so dependent dropdowns stay in sync with their parent.
   */
  getFieldOptions(field: DynamicField): (string | number | DynamicFieldOption)[] {
    return this.locationOptionOverrides()[field.name] ?? field.options ?? [];
  }

  getImageAcceptAttribute(): string {
    return IMAGE_ACCEPT_ATTRIBUTE;
  }

  getReferenceImages(field: DynamicField): ImageFile[] {
    return cloneImageFiles(field.referenceImages);
  }

  getAnswerImages(field: DynamicField): ImageFile[] {
    return filterAnswerImages(this.form?.get(field.name)?.value);
  }

  isImageMultiple(field: DynamicField): boolean {
    return readImageMultiple(field);
  }

  getImageMaxFiles(field: DynamicField): number {
    return resolveMaxFiles(field);
  }

  getImageMinFiles(field: DynamicField): number {
    return resolveMinFiles(field);
  }

  canAddAnswerImages(field: DynamicField): boolean {
    if (this.isFieldDisabled(field) || this.imageUploading()[field.name]) {
      return false;
    }
    return this.getAnswerImages(field).length < resolveMaxFiles(field);
  }

  getAnswerImageSlotsRemaining(field: DynamicField): number {
    return Math.max(0, resolveMaxFiles(field) - this.getAnswerImages(field).length);
  }

  onAnswerImagesSelected(event: Event, field: DynamicField): void {
    const control = this.form.get(field.name);
    if (!control || control.disabled || this.imageUploading()[field.name]) {
      return;
    }

    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';

    if (!files.length) {
      return;
    }

    const remaining = this.getAnswerImageSlotsRemaining(field);
    if (remaining <= 0) {
      this.toastr.warning(
        `${field.label} allows at most ${resolveMaxFiles(field)} image${resolveMaxFiles(field) === 1 ? '' : 's'}.`,
      );
      return;
    }

    const selected = files.slice(0, remaining);
    if (files.length > remaining) {
      this.toastr.warning(
        `Only ${remaining} more image${remaining === 1 ? '' : 's'} can be uploaded for ${field.label}.`,
      );
    }

    const rejected = selected
      .map((file) => ({ file, reason: getImageUploadRejectionReason(file) }))
      .filter((item) => !!item.reason);

    if (rejected.length) {
      this.toastr.error(rejected[0].reason || IMAGE_TYPE_ERROR_MESSAGE);
    }

    const validFiles = selected.filter((file) => !getImageUploadRejectionReason(file));
    if (!validFiles.length) {
      return;
    }

    this.imageUploading.update((state) => ({ ...state, [field.name]: true }));

    forkJoin(
      validFiles.map((file) =>
        this.formImageUploadService.upload(file, 'answer').pipe(
          catchError((err) => {
            this.toastr.error(
              err?.error?.message || err?.message || 'Failed to upload image.',
            );
            return of(null);
          }),
        ),
      ),
    ).subscribe({
      next: (results) => {
        const uploaded = results.filter((item): item is ImageFile => !!item);
        if (!uploaded.length) {
          return;
        }

        const next = [
          ...filterAnswerImages(control.value),
          ...uploaded.map((image) => ({ ...image, purpose: 'answer' as const })),
        ].slice(0, resolveMaxFiles(field));

        control.setValue(next);
        control.markAsDirty();
        control.markAsTouched();
        this.emitNormalizedValue();
        this.cdr.markForCheck();
      },
      complete: () => {
        this.imageUploading.update((state) => ({ ...state, [field.name]: false }));
        this.cdr.markForCheck();
      },
    });
  }

  removeAnswerImage(field: DynamicField, index: number): void {
    this.removeAnswerImageAt(field, index);
  }

  /**
   * Setup compact Image UI: clear the selected slot with the existing remove
   * path, then open the same file picker used for upload.
   */
  replaceAnswerImage(
    field: DynamicField,
    index: number,
    input: HTMLInputElement,
  ): void {
    if (this.isFieldDisabled(field) || this.imageUploading()[field.name]) {
      return;
    }

    this.removeAnswerImageAt(field, index, () => {
      this.cdr.detectChanges();
      input.click();
    });
  }

  private removeAnswerImageAt(
    field: DynamicField,
    index: number,
    afterRemoved?: () => void,
  ): void {
    const control = this.form.get(field.name);
    if (!control || control.disabled) {
      return;
    }

    const next = filterAnswerImages(control.value);
    if (index < 0 || index >= next.length) {
      return;
    }

    const [removed] = next.splice(index, 1);

    const applyLocalRemove = () => {
      control.setValue(next);
      control.markAsDirty();
      control.markAsTouched();
      this.emitNormalizedValue();
      this.cdr.markForCheck();
      afterRemoved?.();
    };

    const key = removed?.key?.trim();
    if (!key) {
      applyLocalRemove();
      return;
    }

    this.formImageUploadService.deleteImage(key).subscribe({
      next: () => applyLocalRemove(),
      error: (err) => {
        this.toastr.error(
          err?.error?.message || err?.message || 'Failed to delete image.',
        );
        this.cdr.markForCheck();
      },
    });
  }

  getImageDisplayUrl(image: ImageFile): string {
    return resolveImageDisplayUrl(image);
  }

  openImageLightbox(image: ImageFile | string): void {
    const url =
      typeof image === 'string' ? image : resolveImageDisplayUrl(image);
    if (!url) {
      return;
    }
    this.imageLightboxUrl.set(url);
  }

  closeImageLightbox(): void {
    this.imageLightboxUrl.set(null);
  }

  togglePassword(fieldName: string): void {
    this.showPasswords.update((state) => ({
      ...state,
      [fieldName]: !state[fieldName],
    }));
  }

  onSelectSearch(fieldName: string, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.selectSearchQueries.update((queries) => ({ ...queries, [fieldName]: value }));
  }

  getNumberStep(field: DynamicField): string {
    return getNumberFieldStep(field);
  }

  isPhoneNumberField(field: DynamicField): boolean {
    return isPhoneNumberField(field);
  }

  /** Setup Module Phone Number fields use the international country + number control. */
  useSetupPhoneInput(field: DynamicField): boolean {
    return this.honorFieldWidth() && field.type === 'number' && isPhoneNumberField(field);
  }

  getPhoneFieldValue(field: DynamicField, instanceId?: string): unknown {
    const control = instanceId
      ? this.getRepeaterInstanceControl(field, instanceId)
      : this.form?.get(field.name);
    return control?.value ?? null;
  }

  getPhonePlaceholder(field: DynamicField): string {
    const placeholder = String(field.placeholder ?? '').trim();
    return placeholder || '7700 900123';
  }

  onPhoneValueChange(
    nextValue: string | null,
    field: DynamicField,
    instanceId?: string,
  ): void {
    if (this.isFieldDisabled(field)) {
      return;
    }

    const control = instanceId
      ? this.getRepeaterInstanceControl(field, instanceId)
      : this.form?.get(field.name);
    if (!control || control.disabled) {
      return;
    }

    if (control.value !== nextValue) {
      control.setValue(nextValue);
      control.markAsDirty();
      control.markAsTouched();
    }
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  getMaxRating(field: DynamicField): number {
    return normalizeMaxRating(field.maxRating);
  }

  getRatingStarValues(field: DynamicField): number[] {
    return getRatingStarValues(this.getMaxRating(field));
  }

  getRatingValue(field: DynamicField): number {
    return normalizeRatingValue(this.form?.get(field.name)?.value, this.getMaxRating(field)) ?? 0;
  }

  isRatingSelected(field: DynamicField, star: number): boolean {
    return star <= this.getRatingValue(field);
  }

  onRatingSelect(field: DynamicField, star: number): void {
    if (this.isFieldDisabled(field)) {
      return;
    }

    const control = this.form?.get(field.name);
    if (!control || control.disabled) {
      return;
    }

    const max = this.getMaxRating(field);
    const current = normalizeRatingValue(control.value, max);
    // Toggle off when clicking the same selected value on an optional field.
    const next =
      current === star && !this.isFieldRequired(field)
        ? null
        : normalizeRatingValue(star, max);

    control.setValue(next);
    control.markAsDirty();
    control.markAsTouched();
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  hasSignature(field: DynamicField): boolean {
    return hasSignatureValue(this.form?.get(field.name)?.value);
  }

  getSignatureValue(field: DynamicField): SignatureValue {
    return normalizeSignatureValue(this.form?.get(field.name)?.value);
  }

  getSignaturePreviewUrl(field: DynamicField): string {
    return getSignatureDisplayUrl(this.form?.get(field.name)?.value);
  }

  isSignatureUploading(field: DynamicField): boolean {
    return !!this.signatureUploading()[field.name];
  }

  isSignatureDrawing(field: DynamicField): boolean {
    return this.signatureStroke?.fieldName === field.name && !!this.signatureStroke.drawing;
  }

  canClearSignature(field: DynamicField): boolean {
    if (this.hasSignature(field)) {
      return true;
    }

    const canvas = this.findSignatureCanvas(field);
    return !!canvas && !isSignatureCanvasEmpty(canvas);
  }

  onSignaturePointerDown(event: PointerEvent, field: DynamicField): void {
    if (this.isFieldDisabled(field) || this.isSignatureUploading(field)) {
      return;
    }

    const canvas = event.target as HTMLCanvasElement;
    if (!(canvas instanceof HTMLCanvasElement)) {
      return;
    }

    const ctx = prepareSignatureCanvas(canvas);
    if (!ctx) {
      return;
    }

    canvas.setPointerCapture(event.pointerId);
    const point = getSignaturePointerPosition(canvas, event);
    ctx.beginPath();
    ctx.moveTo(point.x, point.y);

    this.signatureStroke = {
      fieldName: field.name,
      drawing: true,
      dirty: false,
    };
    this.cdr.markForCheck();
  }

  onSignaturePointerMove(event: PointerEvent, field: DynamicField): void {
    const stroke = this.signatureStroke;
    if (!stroke?.drawing || stroke.fieldName !== field.name) {
      return;
    }

    const canvas = event.target as HTMLCanvasElement;
    if (!(canvas instanceof HTMLCanvasElement)) {
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const point = getSignaturePointerPosition(canvas, event);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    stroke.dirty = true;
  }

  onSignaturePointerUp(event: PointerEvent, field: DynamicField): void {
    const stroke = this.signatureStroke;
    if (!stroke || stroke.fieldName !== field.name) {
      return;
    }

    const canvas = event.target as HTMLCanvasElement;
    if (canvas instanceof HTMLCanvasElement) {
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch {
        // Pointer was already released.
      }
    }

    const shouldUpload = stroke.dirty;
    this.signatureStroke = null;
    this.cdr.markForCheck();

    if (shouldUpload && canvas instanceof HTMLCanvasElement) {
      void this.commitSignatureCanvas(field, canvas);
    }
  }

  clearSignature(field: DynamicField): void {
    if (this.isFieldDisabled(field) || this.isSignatureUploading(field)) {
      return;
    }

    const control = this.form?.get(field.name);
    if (!control) {
      return;
    }

    const previous = normalizeSignatureValue(control.value);
    const key = previous?.key?.trim();

    control.setValue(null);
    control.markAsDirty();
    control.markAsTouched();
    this.emitNormalizedValue();

    const canvas = this.findSignatureCanvas(field);
    if (canvas) {
      clearSignatureCanvas(canvas);
    }

    this.cdr.markForCheck();

    if (key) {
      this.formImageUploadService.deleteImage(key).subscribe({
        error: (err) => {
          this.toastr.error(
            err?.error?.message || err?.message || 'Failed to delete signature.',
          );
          this.cdr.markForCheck();
        },
      });
    }
  }

  private async commitSignatureCanvas(
    field: DynamicField,
    canvas: HTMLCanvasElement,
  ): Promise<void> {
    const control = this.form?.get(field.name);
    if (!control || control.disabled || this.isSignatureUploading(field)) {
      return;
    }

    if (isSignatureCanvasEmpty(canvas)) {
      return;
    }

    const file = await canvasToSignatureFile(canvas);
    if (!file) {
      this.toastr.error('Unable to capture signature.');
      return;
    }

    const previous = normalizeSignatureValue(control.value);
    const previousKey = previous?.key?.trim();

    this.signatureUploading.update((state) => ({ ...state, [field.name]: true }));
    this.cdr.markForCheck();

    this.formImageUploadService.upload(file, 'answer').subscribe({
      next: (uploaded) => {
        const next: ImageFile = { ...uploaded, purpose: 'answer' };
        control.setValue(next);
        control.markAsDirty();
        control.markAsTouched();
        this.emitNormalizedValue();
        this.cdr.markForCheck();

        if (previousKey && previousKey !== next.key) {
          this.formImageUploadService.deleteImage(previousKey).subscribe({
            error: () => {
              // Non-blocking cleanup failure.
            },
          });
        }
      },
      error: (err) => {
        this.toastr.error(
          err?.error?.message || err?.message || 'Failed to upload signature.',
        );
        this.cdr.markForCheck();
      },
      complete: () => {
        this.signatureUploading.update((state) => ({ ...state, [field.name]: false }));
        this.cdr.markForCheck();
      },
    });
  }

  private findSignatureCanvas(field: DynamicField): HTMLCanvasElement | null {
    for (const ref of this.signaturePads()) {
      const canvas = ref.nativeElement;
      if (canvas?.dataset?.['signatureField'] === field.id) {
        return canvas;
      }
    }
    return null;
  }

  private syncSignaturePadsFromValues(): void {
    if (!this.formReady() || this.signatureStroke?.drawing) {
      return;
    }

    for (const field of this.sortedFields()) {
      if (field.type !== 'signature' || this.hasSignature(field)) {
        continue;
      }

      const canvas = this.findSignatureCanvas(field);
      if (canvas) {
        clearSignatureCanvas(canvas);
      }
    }
  }

  getCharacterLimit(field: DynamicField): number | null {
    return getFieldCharacterLimit(field);
  }

  getRangeType(field: DynamicField): 'number' | 'date' | 'time' {
    return normalizeRangeType(field.rangeType);
  }

  getRangeStep(field: DynamicField): number {
    return resolveRangeStep(field);
  }

  getRangeTimeFormat(field: DynamicField): '12' | '24' {
    return normalizeRangeTimeFormat(field.timeFormat);
  }

  getTimeFieldFormat(field: DynamicField): '12' | '24' {
    return normalizeTimeFieldFormat(field.timeFormat);
  }

  getTimeHourOptions(): number[] {
    return TIME_HOUR_OPTIONS_12;
  }

  getTimeMinuteOptions(): number[] {
    return TIME_MINUTE_OPTIONS;
  }

  getTimeMeridiemOptions(): TimeMeridiem[] {
    return TIME_MERIDIEM_OPTIONS;
  }

  getTimeHour12Value(field: DynamicField, instanceId?: string): number | null {
    const control = instanceId
      ? this.getRepeaterInstanceControl(field, instanceId)
      : this.form?.get(field.name);
    return getTimeHour12(control?.value);
  }

  getTimeMinuteValue(field: DynamicField, instanceId?: string): number | null {
    const control = instanceId
      ? this.getRepeaterInstanceControl(field, instanceId)
      : this.form?.get(field.name);
    return getTimeMinute(control?.value);
  }

  getTimeMeridiemValue(
    field: DynamicField,
    instanceId?: string,
  ): TimeMeridiem | null {
    const control = instanceId
      ? this.getRepeaterInstanceControl(field, instanceId)
      : this.form?.get(field.name);
    return getTimeMeridiem(control?.value);
  }

  getTimeInputValue(field: DynamicField, instanceId?: string): string {
    const control = instanceId
      ? this.getRepeaterInstanceControl(field, instanceId)
      : this.form?.get(field.name);
    return normalizeTimeFieldValue(control?.value) ?? '';
  }

  onTime24Input(event: Event, field: DynamicField, instanceId?: string): void {
    if (this.isFieldDisabled(field)) {
      return;
    }

    const control = instanceId
      ? this.getRepeaterInstanceControl(field, instanceId)
      : this.form?.get(field.name);
    if (!control || control.disabled) {
      return;
    }

    const input = event.target as HTMLInputElement;
    control.setValue(normalizeTimeFieldValue(input.value));
    control.markAsDirty();
    control.markAsTouched();
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  onTime12PartChange(
    field: DynamicField,
    part: 'hour' | 'minute' | 'meridiem',
    raw: string | number,
    instanceId?: string,
  ): void {
    if (this.isFieldDisabled(field)) {
      return;
    }

    const control = instanceId
      ? this.getRepeaterInstanceControl(field, instanceId)
      : this.form?.get(field.name);
    if (!control || control.disabled) {
      return;
    }

    let hour = getTimeHour12(control.value) ?? 12;
    let minute = getTimeMinute(control.value) ?? 0;
    let meridiem = getTimeMeridiem(control.value) ?? 'AM';

    if (part === 'hour') {
      hour = Number(raw);
    } else if (part === 'minute') {
      minute = Number(raw);
    } else {
      meridiem = String(raw).toUpperCase() === 'PM' ? 'PM' : 'AM';
    }

    const next = composeTimeFrom12h(hour, minute, meridiem);
    if (next == null || normalizeTimeFieldValue(control.value) === next) {
      return;
    }

    control.setValue(next);
    control.markAsDirty();
    control.markAsTouched();
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  clearTimeValue(field: DynamicField, instanceId?: string): void {
    if (this.isFieldDisabled(field)) {
      return;
    }

    const control = instanceId
      ? this.getRepeaterInstanceControl(field, instanceId)
      : this.form?.get(field.name);
    if (!control || control.disabled) {
      return;
    }

    control.setValue(null);
    control.markAsDirty();
    control.markAsTouched();
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  formatTimeDisplay(field: DynamicField): string {
    return formatTimeFieldDisplay(
      this.form?.get(field.name)?.value,
      this.getTimeFieldFormat(field),
    );
  }

  getRangePlaceholderFrom(field: DynamicField): string {
    return resolveRangePlaceholderFrom(field);
  }

  getRangePlaceholderTo(field: DynamicField): string {
    return resolveRangePlaceholderTo(field);
  }

  getRangeSideLabel(field: DynamicField, side: 'from' | 'to'): string {
    return resolveRangeSideLabel(field, side);
  }

  getRangeFromMinDate(field: DynamicField): string | null {
    return field.rangeMinDate || null;
  }

  getRangeFromMaxDate(field: DynamicField): string | null {
    return earlierIsoDate(field.rangeMaxDate, this.getRangeSideValue(field, 'to')) || null;
  }

  getRangeToMinDate(field: DynamicField): string | null {
    return laterIsoDate(field.rangeMinDate, this.getRangeSideValue(field, 'from')) || null;
  }

  getRangeToMaxDate(field: DynamicField): string | null {
    return field.rangeMaxDate || null;
  }

  getRangeSideValue(field: DynamicField, side: 'from' | 'to'): string {
    const value = normalizeRangeValue(this.form?.get(field.name)?.value);
    const raw = value[side];
    if (raw == null || raw === '') {
      return '';
    }

    if (this.getRangeType(field) === 'time') {
      return normalizeTimeTo24h(raw) ?? '';
    }

    return String(raw);
  }

  onRangeDateChange(
    dateStr: string | null,
    field: DynamicField,
    side: 'from' | 'to',
  ): void {
    const control = this.form?.get(field.name);
    if (!control || control.disabled) {
      return;
    }

    const current = normalizeRangeValue(control.value);
    const nextValue: RangeFieldValue = {
      ...current,
      [side]: dateStr || null,
    };

    control.setValue(nextValue);
    control.markAsDirty();
    control.markAsTouched();
    this.emitNormalizedValue();
    // Force immediate rebinding so the opposite Flatpickr receives
    // updated minDate/maxDate before the user opens it.
    this.cdr.detectChanges();
  }

  getDateFieldValue(field: DynamicField, instanceId?: string): string | null {
    const control = instanceId
      ? this.getRepeaterInstanceControl(field, instanceId)
      : this.form?.get(field.name);
    const raw = control?.value;
    if (raw == null || raw === '') {
      return null;
    }
    return String(raw);
  }

  onDateFieldChange(
    dateStr: string | null,
    field: DynamicField,
    instanceId?: string,
  ): void {
    const control = instanceId
      ? this.getRepeaterInstanceControl(field, instanceId)
      : this.form?.get(field.name);
    if (!control || control.disabled) {
      return;
    }

    const nextValue = dateStr || '';
    if (control.value === nextValue) {
      return;
    }

    control.setValue(nextValue);
    control.markAsDirty();
    control.markAsTouched();
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  onRangeSideInput(event: Event, field: DynamicField, side: 'from' | 'to'): void {
    const control = this.form?.get(field.name);
    if (!control || control.disabled) {
      return;
    }

    const input = event.target as HTMLInputElement;
    const rangeType = this.getRangeType(field);
    const current = normalizeRangeValue(control.value);
    let nextSide: string | number | null = input.value;

    if (rangeType === 'number') {
      const sanitized = sanitizeRangeNumberInput(
        input.value,
        allowsDecimalPoint(field),
      );
      if (input.value !== sanitized) {
        input.value = sanitized;
      }
      nextSide = sanitized === '' || sanitized === '-' || sanitized === '.' || sanitized === '-.'
        ? null
        : (parseRangeNumber(sanitized) ?? sanitized);
    } else if (rangeType === 'time') {
      nextSide = normalizeTimeTo24h(input.value);
    } else if (rangeType === 'date') {
      nextSide = input.value || null;
    }

    const nextValue: RangeFieldValue = {
      ...current,
      [side]: nextSide,
    };

    control.setValue(nextValue);
    control.markAsDirty();
    control.markAsTouched();
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  /** Range (time) sides — same segmented Time UI as standalone Time fields. */
  onRangeTimeSideChange(
    value: string | null,
    field: DynamicField,
    side: 'from' | 'to',
  ): void {
    const control = this.form?.get(field.name);
    if (!control || control.disabled) {
      return;
    }

    const current = normalizeRangeValue(control.value);
    const nextSide = normalizeTimeFieldValue(value);
    if (current[side] === nextSide) {
      return;
    }

    const nextValue: RangeFieldValue = {
      ...current,
      [side]: nextSide,
    };

    control.setValue(nextValue);
    control.markAsDirty();
    control.markAsTouched();
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  onNumberInput(event: Event, field: DynamicField, instanceId?: string): void {
    const input = event.target as HTMLInputElement;
    const control = instanceId
      ? this.getRepeaterInstanceControl(field, instanceId)
      : this.form?.get(field.name);
    if (!control || control.disabled) {
      return;
    }

    const allowDecimal = allowsDecimalPoint(field);
    const sanitized = sanitizeNumberFieldInput(input.value, allowDecimal);

    if (input.value !== sanitized) {
      input.value = sanitized;
    }

    const nextValue =
      sanitized === '' || sanitized === '-' || sanitized === '.' || sanitized === '-.'
        ? null
        : Number(sanitized);

    if (control.value !== nextValue) {
      control.setValue(Number.isFinite(nextValue as number) ? nextValue : null);
      control.markAsDirty();
      control.markAsTouched();
    }
  }

  isMeasurementField(field: DynamicField): boolean {
    return isMeasurementFieldType(field.type);
  }

  getMeasurementUnitMode(field: DynamicField): 'fixed' | 'selectable' {
    return normalizeMeasurementUnitMode(field.unitMode);
  }

  getMeasurementUnits(field: DynamicField): readonly MeasurementUnit[] {
    if (!isMeasurementFieldType(field.type)) {
      return [];
    }
    return getUnitsForFieldType(field.type);
  }

  getFilteredMeasurementUnits(field: DynamicField): MeasurementUnit[] {
    const units = [...this.getMeasurementUnits(field)];
    const query = (this.selectSearchQueries()[`${field.name}__unit`] ?? '')
      .trim()
      .toLowerCase();
    if (!query) {
      return units;
    }
    return units.filter(
      (unit) =>
        unit.code.toLowerCase().includes(query) ||
        unit.label.toLowerCase().includes(query) ||
        unit.symbol.toLowerCase().includes(query),
    );
  }

  getMeasurementUnitSearchKey(field: DynamicField): string {
    return `${field.name}__unit`;
  }

  getMeasurementValue(field: DynamicField): MeasurementFieldValue {
    if (!isMeasurementFieldType(field.type)) {
      return { value: null, unit: null };
    }
    return normalizeMeasurementValue(this.form?.get(field.name)?.value, field.type, {
      unitMode: normalizeMeasurementUnitMode(field.unitMode),
      unit: field.unit,
    });
  }

  getMeasurementAmountDisplay(field: DynamicField): string {
    const amount = this.getMeasurementValue(field).value;
    return amount == null ? '' : String(amount);
  }

  getMeasurementUnitCode(field: DynamicField): string {
    if (!isMeasurementFieldType(field.type)) {
      return '';
    }
    return (
      this.getMeasurementValue(field).unit ??
      normalizeMeasurementUnitCode(field.type, field.unit) ??
      getDefaultUnitCode(field.type)
    );
  }

  getMeasurementUnitSymbol(field: DynamicField): string {
    if (!isMeasurementFieldType(field.type)) {
      return '';
    }
    return getUnitSymbol(field.type, this.getMeasurementUnitCode(field));
  }

  getMeasurementMin(field: DynamicField): number {
    return resolveMeasurementMinValue(field);
  }

  getMeasurementMax(field: DynamicField): number | null {
    return resolveMeasurementMaxValue(field);
  }

  onMeasurementAmountInput(event: Event, field: DynamicField): void {
    const control = this.form?.get(field.name);
    if (!control || control.disabled || !isMeasurementFieldType(field.type)) {
      return;
    }

    const input = event.target as HTMLInputElement;
    const sanitized = sanitizeNumberFieldInput(input.value, true);
    if (input.value !== sanitized) {
      input.value = sanitized;
    }

    const current = normalizeMeasurementValue(control.value, field.type, {
      unitMode: normalizeMeasurementUnitMode(field.unitMode),
      unit: field.unit,
    });

    const nextAmount =
      sanitized === '' || sanitized === '-' || sanitized === '.' || sanitized === '-.'
        ? null
        : Number(sanitized);

    control.setValue({
      value: Number.isFinite(nextAmount as number) ? nextAmount : null,
      unit: current.unit,
    });
    control.markAsDirty();
    control.markAsTouched();
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  onMeasurementUnitChange(event: Event, field: DynamicField): void {
    const select = event.target as HTMLSelectElement;
    this.selectMeasurementUnit(field, select.value);
  }

  selectMeasurementUnit(field: DynamicField, code: string): void {
    const control = this.form?.get(field.name);
    if (!control || control.disabled || !isMeasurementFieldType(field.type)) {
      return;
    }

    const current = normalizeMeasurementValue(control.value, field.type, {
      unitMode: normalizeMeasurementUnitMode(field.unitMode),
      unit: field.unit,
    });

    control.setValue({
      value: current.value,
      unit:
        normalizeMeasurementUnitCode(field.type, code) ??
        getDefaultUnitCode(field.type),
    });
    control.markAsDirty();
    control.markAsTouched();
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  getSelectDisplayLabel(field: DynamicField): string {
    if (this.isJobPositionOptionsLoading(field)) {
      return 'Loading...';
    }

    const control = this.form?.get(field.name);
    const selectedValue = control?.value;

    if (selectedValue === undefined || selectedValue === null || selectedValue === '') {
      if (
        this.enableDepartmentJobPositionDependencies() &&
        this.departmentField &&
        this.jobPositionField &&
        field.id === this.jobPositionField.id &&
        this.isEmptyValue(this.controlValue(this.departmentField))
      ) {
        return 'Select a department first';
      }
      return `Select ${field.label}`;
    }

    const options = this.getFieldOptions(field);
    const match = options.find(
      (option, index) => String(getOptionValue(option, index)) === String(selectedValue),
    );

    return match ? this.getOptionLabel(match) : String(selectedValue);
  }

  isMultiSelect(field: DynamicField): boolean {
    return isMultiSelectField(field);
  }

  getMultiSelectSelectedOptions(
    field: DynamicField,
  ): Array<{ label: string; value: string | number }> {
    const control = this.form?.get(field.name);
    const selectedValues = Array.isArray(control?.value) ? control.value : [];
    const options = this.getFieldOptions(field);

    return selectedValues.map((selectedValue: unknown) => {
      const matchIndex = options.findIndex(
        (option, index) => String(getOptionValue(option, index)) === String(selectedValue),
      );

      if (matchIndex >= 0) {
        return {
          label: this.getOptionLabel(options[matchIndex]),
          value: getOptionValue(options[matchIndex], matchIndex),
        };
      }

      return {
        label: String(selectedValue),
        value: selectedValue as string | number,
      };
    });
  }

  isSelectOptionSelected(
    field: DynamicField,
    option: string | number | DynamicFieldOption,
    index: number,
  ): boolean {
    const control = this.form?.get(field.name);
    if (!control) {
      return false;
    }

    const optionValue = getOptionValue(option, index);

    if (isMultiSelectField(field)) {
      const selectedValues = Array.isArray(control.value) ? control.value : [];
      return selectedValues.some((value) => String(value) === String(optionValue));
    }

    return String(control.value) === String(optionValue);
  }

  selectOption(
    field: DynamicField,
    option?: string | number | DynamicFieldOption,
    index = 0,
  ): void {
    const control = this.form.get(field.name);
    if (!control || control.disabled) {
      return;
    }

    if (isMultiSelectField(field)) {
      this.toggleMultiSelectOption(field, option, index);
      return;
    }

    control.setValue(option === undefined ? '' : getOptionValue(option, index));
    control.markAsDirty();
    control.markAsTouched();
    this.overlayService.close();
    this.handleLocationSelection(field);
    this.handleDepartmentJobPositionSelection(field);
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  toggleMultiSelectOption(
    field: DynamicField,
    option?: string | number | DynamicFieldOption,
    index = 0,
  ): void {
    const control = this.form.get(field.name);
    if (!control || option === undefined) {
      return;
    }

    const optionValue = getOptionValue(option, index);
    const current: unknown[] = Array.isArray(control.value) ? [...control.value] : [];
    const existingIndex = current.findIndex((value) => String(value) === String(optionValue));

    if (existingIndex >= 0) {
      current.splice(existingIndex, 1);
    } else {
      current.push(optionValue);
    }

    control.setValue(current);
    control.markAsDirty();
    control.markAsTouched();
    this.handleLocationSelection(field);
    this.handleDepartmentJobPositionSelection(field);
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  removeMultiSelectOption(
    field: DynamicField,
    value: string | number,
    event: MouseEvent,
  ): void {
    event.stopPropagation();

    const control = this.form.get(field.name);
    if (!control) {
      return;
    }

    const current: unknown[] = Array.isArray(control.value) ? [...control.value] : [];
    control.setValue(current.filter((item) => String(item) !== String(value)));
    control.markAsDirty();
    control.markAsTouched();
    this.handleLocationSelection(field);
    this.handleDepartmentJobPositionSelection(field);
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  clearSelectedOption(field: DynamicField, event: MouseEvent): void {
    event.stopPropagation(); // Dropdown open na ho

    const control = this.form.get(field.name);
    if (!control) {
      return;
    }

    control.setValue(isMultiSelectField(field) ? [] : '');
    control.markAsDirty();
    control.markAsTouched();

    this.handleLocationSelection(field);
    this.handleDepartmentJobPositionSelection(field);
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  generatePassword(fieldName: string): void {
    const control = this.form.get(fieldName);
    if (!control) {
      return;
    }

    control.setValue(this.createRandomPassword());
    control.markAsDirty();
    control.markAsTouched();
    this.showPasswords.update((state) => ({ ...state, [fieldName]: true }));
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  isChecked(fieldName: string, value: unknown): boolean {
    const control = this.form.get(fieldName);
    if (!control || !Array.isArray(control.value)) {
      return false;
    }
    return control.value.some((item: unknown) => String(item) === String(value));
  }

  onMultiCheckboxChange(fieldName: string, value: unknown, event: Event): void {
    const control = this.form.get(fieldName);
    if (!control || control.disabled) return;

    let current: unknown[] = Array.isArray(control.value) ? [...control.value] : [];

    if ((event.target as HTMLInputElement).checked) {
      if (!current.some(item => String(item) === String(value))) {
        current = [...current, value];
      }
    } else {
      current = current.filter((item) => String(item) !== String(value));
    }

    control.setValue(current);
    control.markAsDirty();
    control.markAsTouched();
    this.emitNormalizedValue();
  }

  isFullWidthField(field: DynamicField): boolean {
    // Setup User / Item / Vendor: every field uses its Form Builder width
    // (1/3, 1/2, full), including Image. Repeaters still span the row.
    if (this.honorFieldWidth()) {
      return this.isRuntimeRepeaterField(field);
    }

    return (
      (!this.respectTextareaAndImageWidth() && field.type === 'image') ||
      field.type === 'signature' ||
      (!this.respectTextareaAndImageWidth() && field.type === 'textarea') ||
      field.type === 'range' ||
      field.label === 'Availability Days' ||
      // Repeater instances wrap across the row; keep the parent shell full-width.
      this.isRuntimeRepeaterField(field)
    );
  }

  /** Compact Image drop-zone used on Setup User / Item / Vendor fill forms. */
  useCompactImageUpload(): boolean {
    return this.honorFieldWidth();
  }

  /** 12-col width units from Form Builder (Setup modules and sectioned layouts). */
  usesStoredFieldWidth(): boolean {
    return this.honorFieldWidth() || this.isSectionedLayout();
  }

  /** Snap DynamicField width to Form Template Width-in-row units (4 / 6 / 12). */
  fieldWidthUnits(field: DynamicField): number {
    const width = field.width ?? 12;
    if (width <= 4) {
      return 4;
    }
    if (width <= 6) {
      return 6;
    }
    return 12;
  }

  private syncFormToFields(fields: DynamicField[]): void {
    const schemaKey = serializeDynamicFieldsSchema(fields);

    if (schemaKey === this.fieldsSchemaKey && this.formReady()) {
      return;
    }

    this.fieldsSchemaKey = schemaKey;
    this.buildForm(fields);
  }

  private buildForm(fields: DynamicField[]): void {
    this.formChangesSub?.unsubscribe();
    const preservedValues = this.collectPreservedValuesByFieldId();
    this.formReady.set(false);

    if (!fields?.length) {
      this.form = this.fb.group({});
      this.sortedFields.set([]);
      this.imageUploading.set({});
      this.signatureUploading.set({});
      this.selectSearchQueries.set({});
      this.answerProtectedFieldIds.clear();
      this.userEditedFieldIds.clear();
      this.cdr.markForCheck();
      return;
    }

    const sorted = sortDynamicFields(fields);
    const activeFieldIds = new Set(sorted.map((field) => field.id));
    for (const id of [...this.userEditedFieldIds]) {
      if (!activeFieldIds.has(id)) {
        this.userEditedFieldIds.delete(id);
      }
    }

    queueMicrotask(() => {
      this.sortedFields.set(sorted);
      this.selectSearchQueries.set({});
      this.form = this.fb.group(
        buildDynamicFormGroupConfig(this.fb, sorted, {
          expandRepeaters: !this.typeformMode(),
          internationalPhone: this.honorFieldWidth(),
        }),
      );
      this.patchPreservedValuesByFieldId(preservedValues, sorted);
      this.syncAllRepeaterControls();
      this.imageUploading.set({});
      this.signatureUploading.set({});
      this.rebuildAnswerProtectedFieldIds(preservedValues, sorted);
      this.subscribeToFormChanges();
      this.setupLocationDependencies(sorted);
      this.setupDepartmentJobPositionDependencies(sorted);
      this.prefetchRelatedRecordsForSetValue(sorted);
      // Dynamic defaults first; Conditional Logic Set Value runs after and wins
      // when an active setValue rule targets the same field.
      this.applyDynamicDefaultValues();
      this.refreshConditionalEffects();
      this.syncAllRepeaterControls();
      this.emitNormalizedValue();
      this.formReady.set(true);
      this.cdr.markForCheck();
      queueMicrotask(() => this.syncSignaturePadsFromValues());
    });
  }

  /**
   * Keep nested repeater FormGroups aligned with selected source item ids.
   * Values are keyed by source option/record id — never by array index.
   */
  private syncAllRepeaterControls(): void {
    if (!this.form || this.typeformMode()) {
      return;
    }

    const effects = this.conditionalEffects();
    let changed = false;

    for (const field of this.sortedFields()) {
      if (!this.isRuntimeRepeaterField(field)) {
        continue;
      }

      const group = this.form.get(field.name);
      if (!(group instanceof FormGroup)) {
        continue;
      }

      const config = normalizeRepeaterConfig(field.repeaterConfig);
      if (!config) {
        continue;
      }

      const source = this.sortedFields().find(
        (item) => item.id === config.sourceFieldId,
      );
      const selectedIds = source
        ? extractSelectedSourceIds(this.form.get(source.name)?.value)
        : [];
      const effect = effects[field.id];
      const didChange = syncRepeaterFormGroup(group, field, selectedIds, {
        required: effect?.required ?? !!field.required,
        visible: effect?.visible ?? field.isShow !== false,
        internationalPhone: this.honorFieldWidth(),
        savedAnswers: isRepeaterAnswerMap(field.value)
          ? field.value
          : isRepeaterAnswerMap(field.defaultValue)
            ? field.defaultValue
            : normalizeRepeaterAnswerMap(group.value),
      });
      if (didChange) {
        changed = true;
      }
    }

    if (changed) {
      this.cdr.markForCheck();
    }
  }

  /**
   * Seed durable answer protection for dynamic-default targets that already
   * carry submitted/draft answers (or user-edited preserved values).
   */
  private rebuildAnswerProtectedFieldIds(
    preserved: Map<string, unknown>,
    fields: DynamicField[],
  ): void {
    this.answerProtectedFieldIds.clear();
    for (const id of this.buildSkipFieldIdsForDefaults(preserved, fields)) {
      this.answerProtectedFieldIds.add(id);
    }
  }

  private buildSkipFieldIdsForDefaults(
    preserved: Map<string, unknown>,
    fields: DynamicField[],
  ): Set<string> {
    const skip = new Set<string>();
    for (const field of fields) {
      if (!isDynamicDefaultValueSource(field.defaultValueSource)) {
        continue;
      }

      // Assignment / draft answers are hydrated onto field.value before build.
      if (hasPopulatedAnswerValue(field.value)) {
        skip.add(field.id);
        continue;
      }

      // Preserve user-edited values across schema rebuilds.
      if (
        this.userEditedFieldIds.has(field.id) &&
        preserved.has(field.id) &&
        hasPopulatedAnswerValue(preserved.get(field.id))
      ) {
        skip.add(field.id);
      }
    }
    return skip;
  }

  private resolveDynamicDefaultSkipFieldIds(): Set<string> {
    this.captureUserEditedFieldsFromControls();
    return collectDynamicDefaultSkipFieldIds({
      answerProtectedFieldIds: this.answerProtectedFieldIds,
      userEditedFieldIds: this.userEditedFieldIds,
      dirtyOrTouchedFieldIds: this.collectDirtyOrTouchedFieldIds(),
    });
  }

  private collectDirtyOrTouchedFieldIds(): Set<string> {
    const ids = new Set<string>();
    if (!this.form) {
      return ids;
    }
    for (const field of this.sortedFields()) {
      const control = this.form.get(field.name);
      if (control?.dirty || control?.touched) {
        ids.add(field.id);
      }
    }
    return ids;
  }

  /**
   * Promote dirty/touched controls into the durable user-edited set.
   * Programmatic default patches use `{ emitEvent: false }` and do not mark dirty.
   */
  private captureUserEditedFieldsFromControls(): void {
    if (!this.form) {
      return;
    }
    for (const field of this.sortedFields()) {
      const control = this.form.get(field.name);
      if (control?.dirty || control?.touched) {
        this.userEditedFieldIds.add(field.id);
      }
    }
  }

  private applyDynamicDefaultValues(): void {
    if (!this.form || this.applyingDynamicDefaults || this.applyingConditionalState) {
      return;
    }

    const fields = this.sortedFields();
    if (!fields.length) {
      return;
    }

    this.applyingDynamicDefaults = true;
    try {
      const valuesByFieldId = buildValuesByFieldId(fields, this.form.getRawValue());
      const fieldsById = new Map(fields.map((field) => [field.id, field]));
      const lookup: RelatedRecordLookup = {
        recordsByEndpoint: this.relatedRecordsByEndpoint,
      };
      const skip = this.resolveDynamicDefaultSkipFieldIds();

      resolveDynamicDefaultValues(fields, {
        skipFieldIds: skip,
        valuesByFieldId,
        fieldsById,
        lookup,
        relatedPropertyColumns: this.relatedPropertyColumns,
        applyValue: (field, value) => {
          if (skip.has(field.id) || this.userEditedFieldIds.has(field.id)) {
            return false;
          }
          // Phase 2: Dynamic Default Value does not resolve per repeater instance.
          if (
            !this.typeformMode() &&
            isConfiguredRuntimeRepeaterField(field)
          ) {
            return false;
          }
          const control = this.form.get(field.name || '');
          if (!control) {
            return false;
          }
          // User may have interacted since skip was built.
          if (control.dirty || control.touched) {
            this.userEditedFieldIds.add(field.id);
            return false;
          }

          let nextValue: unknown = value;
          if (isMeasurementFieldType(field.type)) {
            nextValue = normalizeMeasurementValue(value, field.type, {
              unitMode: normalizeMeasurementUnitMode(field.unitMode),
              unit: field.unit,
            });
          } else if (field.type === 'time') {
            nextValue = normalizeTimeFieldValue(value);
          }

          if (!shouldApplyDynamicDefaultResolvedValue(control.value, nextValue)) {
            return false;
          }

          // emitEvent: false — do not re-enter valueChanges / mark user-edited.
          control.setValue(nextValue, { emitEvent: false });
          return true;
        },
      });
    } finally {
      this.applyingDynamicDefaults = false;
    }
  }

  private collectPreservedValuesByFieldId(): Map<string, unknown> {
    const preserved = new Map<string, unknown>();

    if (!this.form) {
      return preserved;
    }

    for (const field of this.sortedFields()) {
      const control = this.form.get(field.name);
      if (control) {
        preserved.set(field.id, control.value);
      }
    }

    return preserved;
  }

  private patchPreservedValuesByFieldId(
    preserved: Map<string, unknown>,
    fields: DynamicField[],
  ): void {
    if (!preserved.size || !this.form) {
      return;
    }

    const patch: DynamicFormValue = {};

    for (const field of fields) {
      if (preserved.has(field.id)) {
        const value = preserved.get(field.id);
        patch[field.name] =
          field.type === 'image'
            ? filterAnswerImages(value)
            : field.type === 'signature'
              ? normalizeSignatureValue(value)
              : field.type === 'time'
                ? normalizeTimeFieldValue(value)
                : isMeasurementFieldType(field.type)
                  ? normalizeMeasurementValue(value, field.type, {
                      unitMode: normalizeMeasurementUnitMode(field.unitMode),
                      unit: field.unit,
                    })
                  : value;
      }
    }

    if (Object.keys(patch).length) {
      this.form.patchValue(patch);
    }
  }

  private getInitialValue(field: DynamicField): unknown {
    return getInitialFieldValue(field);
  }

  private subscribeToFormChanges(): void {
    this.formChangesSub = merge(this.form.valueChanges, this.form.statusChanges).subscribe(
      () => {
        if (this.applyingConditionalState || this.applyingDynamicDefaults) {
          return;
        }

        // Capture user edits before auto-population so target edits stay protected
        // while source edits can still drive dependent defaults.
        this.captureUserEditedFieldsFromControls();
        this.syncAllRepeaterControls();
        this.applyDynamicDefaultValues();
        // Set Value runs after dynamic defaults so active conditional actions win.
        this.refreshConditionalEffects();
        this.syncAllRepeaterControls();
        this.emitNormalizedValue();
        this.cdr.markForCheck();
      },
    );
  }

  private refreshConditionalEffects(): void {
    if (!this.form) {
      this.conditionalEffects.set({});
      return;
    }

    const fields = this.sortedFields();
    const valuesByFieldId = buildValuesByFieldId(fields, this.form.getRawValue());
    const nextEffects = resolveAllConditionalEffects(fields, valuesByFieldId);

    if (!conditionalEffectsEqual(this.conditionalEffects(), nextEffects)) {
      this.conditionalEffects.set(nextEffects);
    }

    this.applyConditionalControlState();
  }

  private applyConditionalControlState(): void {
    if (!this.form) {
      return;
    }

    this.applyingConditionalState = true;

    try {
      const effects = this.conditionalEffects();
      const fields = this.sortedFields();
      const valuesByFieldId = buildValuesByFieldId(fields, this.form.getRawValue());
      const fieldsById = new Map(fields.map(field => [field.id, field]));
      const lookup: RelatedRecordLookup = {
        recordsByEndpoint: this.relatedRecordsByEndpoint,
      };

      for (const field of fields) {
        const control = this.form.get(field.name);
        if (!control) {
          continue;
        }

        const effect = effects[field.id] ?? {
          visible: field.isShow !== false,
          required: !!field.required,
          disabled: field.isReadonly === true,
        };

        if (this.isRuntimeRepeaterField(field) && control instanceof FormGroup) {
          // Keep parent selection-required validator; never apply scalar field validators
          // against the map FormGroup.
          syncRepeaterFormGroup(
            control,
            field,
            (() => {
              const config = normalizeRepeaterConfig(field.repeaterConfig);
              const source = config
                ? fields.find((item) => item.id === config.sourceFieldId)
                : undefined;
              return source
                ? extractSelectedSourceIds(this.form.get(source.name)?.value)
                : Object.keys(control.controls);
            })(),
            {
              required: effect.required,
              visible: effect.visible,
              internationalPhone: this.honorFieldWidth(),
              savedAnswers: control.value,
            },
          );
        } else {
          control.setValidators(
            getFieldValidators(field, {
              required: effect.required,
              visible: effect.visible,
              internationalPhone: this.honorFieldWidth(),
            }),
          );
          control.updateValueAndValidity({ emitEvent: false });
        }

        const shouldDisable = effect.disabled || !effect.visible;
        if (shouldDisable && control.enabled) {
          control.disable({ emitEvent: false });
        } else if (!shouldDisable && control.disabled) {
          control.enable({ emitEvent: false });
        }
      }

      for (const field of fields) {
        this.applySetValueAction(field, valuesByFieldId, fieldsById, lookup);
      }
    } finally {
      this.applyingConditionalState = false;
    }
  }

  private applySetValueAction(
    field: DynamicField,
    valuesByFieldId: Record<string, unknown>,
    fieldsById: Map<string, DynamicField>,
    lookup: RelatedRecordLookup,
  ): void {
    if (!supportsSetValueFieldType(field.type)) {
      return;
    }

    // Apply each matching setValue rule in order; later matches win.
    const rules = normalizeFieldConditionRules(field.condition).filter(
      logic => !!logic.enabled && hasSetValueAction(logic),
    );
    if (!rules.length) {
      return;
    }

    let appliedValue: unknown = undefined;
    let didApply = false;

    for (const logic of rules) {
      // Empty WHEN (fieldId "") is common for Set Value–only rules from Field Settings.
      // Treat unconfigured WHEN as always matched; evaluate only when a source is set.
      const whenConfigured = collectWhenFieldIds(logic).some(Boolean);
      if (whenConfigured && !evaluateConditionGroup(logic.when, valuesByFieldId)) {
        continue;
      }

      const action = logic.actions.find(item => item.type === 'setValue');
      const source = getPrimarySetValueSource(logic);
      if (source && this.needsRelatedRecords(source, fieldsById)) {
        this.ensureRelatedRecordsLoaded(source, fieldsById);
      }

      let nextValue = resolveSetValueFromAction(
        field,
        action,
        valuesByFieldId,
        fieldsById,
        lookup,
      );

      if (nextValue === undefined) {
        continue;
      }

      if (isMeasurementFieldType(field.type)) {
        nextValue = normalizeMeasurementValue(nextValue, field.type, {
          unitMode: normalizeMeasurementUnitMode(field.unitMode),
          unit: field.unit,
        });
      } else if (field.type === 'time') {
        nextValue = normalizeTimeFieldValue(nextValue);
      }

      appliedValue = nextValue;
      didApply = true;
    }

    if (!didApply) {
      return;
    }

    const control = this.form.get(field.name);
    if (!control) {
      return;
    }

    // Parent-level Set Value: only apply map-shaped values onto repeater FormGroups.
    if (this.isRuntimeRepeaterField(field) && control instanceof FormGroup) {
      if (!isRepeaterAnswerMap(appliedValue)) {
        return;
      }
      const nextMap = normalizeRepeaterAnswerMap(appliedValue);
      if (setValuesEqual(control.value, nextMap)) {
        return;
      }
      for (const [itemId, itemValue] of Object.entries(nextMap)) {
        if (control.contains(itemId)) {
          control.get(itemId)?.setValue(itemValue, { emitEvent: false });
        }
      }
      valuesByFieldId[field.id] = control.getRawValue();
      return;
    }

    if (setValuesEqual(control.value, appliedValue)) {
      return;
    }

    control.setValue(appliedValue, { emitEvent: false });
    valuesByFieldId[field.id] = appliedValue;
    // Time selects bind via [selected]; force OnPush to repaint after silent setValue.
    this.cdr.markForCheck();
  }

  private needsRelatedRecords(
    source: ReturnType<typeof normalizeValueSource>,
    fieldsById: Map<string, DynamicField>,
  ): boolean {
    const visit = (value: ReturnType<typeof normalizeValueSource>): boolean => {
      if (value.kind === 'relatedData') {
        const sourceField = fieldsById.get(value.sourceFieldId);
        const endpoint = String(sourceField?.optionSource?.endpoint ?? '').trim();
        if (!endpoint) {
          return false;
        }
        const key = normalizeRelatedEndpointKey(endpoint);
        const records =
          this.relatedRecordsByEndpoint.get(endpoint) ??
          this.relatedRecordsByEndpoint.get(key);
        return !records?.length;
      }
      if (value.kind === 'expression') {
        return (
          visit(normalizeValueSource(value.left)) ||
          visit(normalizeValueSource(value.right))
        );
      }
      return false;
    };

    return visit(normalizeValueSource(source));
  }

  private ensureRelatedRecordsLoaded(
    source: ReturnType<typeof normalizeValueSource>,
    fieldsById: Map<string, DynamicField>,
  ): void {
    const endpoints = new Set<string>();
    const visit = (value: ReturnType<typeof normalizeValueSource>): void => {
      if (value.kind === 'relatedData') {
        const sourceField = fieldsById.get(value.sourceFieldId);
        const endpoint = String(sourceField?.optionSource?.endpoint ?? '').trim();
        if (endpoint) {
          endpoints.add(endpoint);
        }
      }
      if (value.kind === 'expression') {
        visit(normalizeValueSource(value.left));
        visit(normalizeValueSource(value.right));
      }
    };
    visit(normalizeValueSource(source));
    this.loadRelatedRecordsForEndpoints(endpoints);
  }

  private prefetchRelatedRecordsForSetValue(fields: DynamicField[]): void {
    const endpoints = new Set<string>();
    const relatedDataPairs: Array<{ sourceFieldId: string; property: string; endpoint: string }> =
      [];

    const collectEndpointsFromSource = (
      source: ReturnType<typeof normalizeValueSource> | null | undefined,
    ): void => {
      if (!source) {
        return;
      }

      for (const fieldId of collectValueSourceFieldIds(source)) {
        const sourceField = fields.find((item) => item.id === fieldId);
        const endpoint = String(sourceField?.optionSource?.endpoint ?? '').trim();
        if (endpoint) {
          endpoints.add(endpoint);
        }
      }

      const visit = (value: ReturnType<typeof normalizeValueSource>): void => {
        if (value.kind === 'relatedData') {
          const sourceField = fields.find((item) => item.id === value.sourceFieldId);
          const endpoint = String(sourceField?.optionSource?.endpoint ?? '').trim();
          if (endpoint) {
            endpoints.add(endpoint);
            const property = String(value.property ?? '').trim();
            if (property) {
              relatedDataPairs.push({
                sourceFieldId: value.sourceFieldId,
                property,
                endpoint,
              });
            }
          }
        }
        if (value.kind === 'expression') {
          visit(normalizeValueSource(value.left));
          visit(normalizeValueSource(value.right));
        }
      };
      visit(normalizeValueSource(source));
    };

    for (const field of fields) {
      const rules = normalizeFieldConditionRules(field.condition).filter(
        (logic) => !!logic.enabled && hasSetValueAction(logic),
      );

      for (const logic of rules) {
        collectEndpointsFromSource(getPrimarySetValueSource(logic));
      }

      collectEndpointsFromSource(normalizeDefaultValueSource(field.defaultValueSource));
    }

    this.loadRelatedRecordsForEndpoints(endpoints);
    this.prefetchRelatedPropertyMetadata(relatedDataPairs);
  }

  /**
   * Load module column metadata so relationship FKs (Role, Job Position, …)
   * can resolve to display labels, and prefetch nested related modules.
   */
  private prefetchRelatedPropertyMetadata(
    pairs: Array<{ sourceFieldId: string; property: string; endpoint: string }>,
  ): void {
    const uniqueEndpoints = new Set(
      pairs.map((pair) => pair.endpoint).filter(Boolean),
    );

    for (const endpoint of uniqueEndpoints) {
      this.dynamicModuleOptions.getModuleData(endpoint).subscribe({
        next: (data) => {
          if (data.records?.length) {
            this.storeRelatedRecords(endpoint, data.records);
          }

          const nestedEndpoints = new Set<string>();
          for (const pair of pairs.filter((item) => item.endpoint === endpoint)) {
            const column = (data.columns || []).find(
              (item) => String(item.id) === pair.property,
            );
            if (!column) {
              continue;
            }
            const meta: DynamicDefaultPropertyColumn = {
              id: column.id,
              label: column.label,
              type: column.type,
              relatedEndpoint: column.relatedEndpoint,
              relatedDisplayKey: column.relatedDisplayKey,
            };
            this.relatedPropertyColumns.set(
              `${pair.sourceFieldId}::${pair.property}`,
              meta,
            );
            this.relatedPropertyColumns.set(pair.property, meta);
            if (column.relatedEndpoint) {
              nestedEndpoints.add(column.relatedEndpoint);
            }
          }

          if (nestedEndpoints.size) {
            this.loadRelatedRecordsForEndpoints(nestedEndpoints);
          } else {
            this.refreshSetValueAfterRelatedLoad();
          }
        },
        error: () => {
          // Column metadata is best-effort; scalar resolution still works.
        },
      });
    }
  }

  private loadRelatedRecordsForEndpoints(endpoints: Iterable<string>): void {
    for (const endpoint of endpoints) {
      const normalized = normalizeRelatedEndpointKey(endpoint);
      if (
        (this.relatedRecordsByEndpoint.has(endpoint) &&
          (this.relatedRecordsByEndpoint.get(endpoint)?.length ?? 0) > 0) ||
        (this.relatedRecordsByEndpoint.has(normalized) &&
          (this.relatedRecordsByEndpoint.get(normalized)?.length ?? 0) > 0) ||
        this.relatedRecordsLoading.has(endpoint) ||
        this.relatedRecordsLoading.has(normalized)
      ) {
        continue;
      }

      this.relatedRecordsLoading.add(endpoint);
      this.relatedRecordsLoading.add(normalized);

      // Prefer the same endpoint loader used by dynamic Select options.
      this.formStorage.getEndpointApi<unknown>(endpoint).subscribe({
        next: response => {
          const records = extractRelatedRecordsFromResponse(response);
          this.storeRelatedRecords(endpoint, records);

          if (!records.length) {
            this.dynamicModuleOptions.getModuleData(endpoint).subscribe({
              next: data => {
                this.storeRelatedRecords(endpoint, data.records || []);
                this.refreshSetValueAfterRelatedLoad();
              },
              error: () => {
                this.relatedRecordsLoading.delete(endpoint);
                this.relatedRecordsLoading.delete(normalized);
              },
            });
            return;
          }

          this.refreshSetValueAfterRelatedLoad();
        },
        error: () => {
          this.dynamicModuleOptions.getModuleData(endpoint).subscribe({
            next: data => {
              this.storeRelatedRecords(endpoint, data.records || []);
              this.refreshSetValueAfterRelatedLoad();
            },
            error: () => {
              this.relatedRecordsLoading.delete(endpoint);
              this.relatedRecordsLoading.delete(normalized);
              // Do not permanently cache empty failures — allow retry later.
            },
          });
        },
      });
    }
  }

  private storeRelatedRecords(
    endpoint: string,
    records: Record<string, unknown>[],
  ): void {
    const normalized = normalizeRelatedEndpointKey(endpoint);
    this.relatedRecordsLoading.delete(endpoint);
    this.relatedRecordsLoading.delete(normalized);
    this.relatedRecordsByEndpoint.set(endpoint, records);
    this.relatedRecordsByEndpoint.set(normalized, records);
  }

  private refreshSetValueAfterRelatedLoad(): void {
    if (!this.formReady() || !this.form) {
      return;
    }
    // Re-resolve dynamic defaults once related records are available.
    // Uses durable answer / user-edited skip sets (not a bare dirty-only skip).
    this.applyDynamicDefaultValues();
    this.refreshConditionalEffects();
    this.emitNormalizedValue();
    this.cdr.markForCheck();
  }

  private emitNormalizedValue(): void {
    if (!this.form) return;
    this.valueChange.emit(
      this.normalizeImageFormValue(
        normalizeCheckboxFormValue(this.form.getRawValue(), this.sortedFields()),
      ),
    );
  }

  private normalizeImageFormValue(raw: DynamicFormValue): DynamicFormValue {
    const result: DynamicFormValue = { ...raw };

    for (const field of this.sortedFields()) {
      if (field.type === 'image') {
        result[field.name] = filterAnswerImages(raw[field.name]);
      } else if (field.type === 'signature') {
        result[field.name] = normalizeSignatureValue(raw[field.name]);
      } else if (field.type === 'time') {
        result[field.name] = normalizeTimeFieldValue(raw[field.name]);
      } else if (isMeasurementFieldType(field.type)) {
        result[field.name] = normalizeMeasurementValue(raw[field.name], field.type, {
          unitMode: normalizeMeasurementUnitMode(field.unitMode),
          unit: field.unit,
        });
      }
    }

    return result;
  }

  // ---------------------------------------------------------------------------
  // Department → Job Position (Setup User Create/Edit only).
  // Activates only when both fields exist in the schema.
  // ---------------------------------------------------------------------------

  private setupDepartmentJobPositionDependencies(fields: DynamicField[]): void {
    this.departmentField = null;
    this.jobPositionField = null;
    this.jobPositionLoadToken += 1;
    this.jobPositionOptionsLoading.set(false);

    if (!this.enableDepartmentJobPositionDependencies()) {
      return;
    }

    for (const field of fields) {
      if (field.type !== 'select') {
        continue;
      }
      if (!this.departmentField && this.isDepartmentSelectField(field)) {
        this.departmentField = field;
      }
      if (!this.jobPositionField && this.isJobPositionSelectField(field)) {
        this.jobPositionField = field;
      }
    }

    // Only wire the dependency when both fields are present.
    if (!this.departmentField || !this.jobPositionField) {
      this.departmentField = null;
      this.jobPositionField = null;
      return;
    }

    this.refreshDepartmentJobPositionOptionsFromValues();
  }

  /**
   * Edit/create hydrate: load Job Positions for the current Department without
   * clearing a still-valid Job Position selection.
   */
  private refreshDepartmentJobPositionOptionsFromValues(): void {
    if (
      !this.enableDepartmentJobPositionDependencies() ||
      !this.form ||
      !this.departmentField ||
      !this.jobPositionField
    ) {
      return;
    }

    this.loadJobPositionsForDepartment(this.controlValue(this.departmentField), {
      clearInvalidSelection: true,
      clearOnEmptyDepartment: false,
    });
  }

  private handleDepartmentJobPositionSelection(field: DynamicField): void {
    if (
      !this.enableDepartmentJobPositionDependencies() ||
      !this.departmentField ||
      !this.jobPositionField
    ) {
      return;
    }

    if (field.id !== this.departmentField.id) {
      return;
    }

    const departmentValue = this.controlValue(this.departmentField);
    this.loadJobPositionsForDepartment(departmentValue, {
      clearInvalidSelection: true,
      clearOnEmptyDepartment: true,
    });
  }

  private loadJobPositionsForDepartment(
    departmentValue: unknown,
    options: {
      clearInvalidSelection: boolean;
      clearOnEmptyDepartment: boolean;
    },
  ): void {
    const jobField = this.jobPositionField;
    if (!jobField) {
      return;
    }

    if (this.isEmptyValue(departmentValue)) {
      this.jobPositionLoadToken += 1;
      this.jobPositionOptionsLoading.set(false);
      this.setOverride(jobField, []);
      if (options.clearOnEmptyDepartment || options.clearInvalidSelection) {
        this.clearControlValue(jobField);
      }
      this.cdr.markForCheck();
      return;
    }

    const departmentId = this.resolveDepartmentId(departmentValue);
    const token = ++this.jobPositionLoadToken;
    this.jobPositionOptionsLoading.set(true);
    this.cdr.markForCheck();

    // Prefer departmentId filter via search; fall back to list + client filter.
    this.jobPositionService
      .searchJobPositions({ departmentId: String(departmentId) }, 500)
      .pipe(
        take(1),
        catchError(() => of(null)),
      )
      .subscribe((searchResponse) => {
        if (token !== this.jobPositionLoadToken) {
          return;
        }

        const applyRecords = (response: unknown, fromSearch: boolean): void => {
          if (token !== this.jobPositionLoadToken) {
            return;
          }
          const extracted = this.extractJobPositionRecords(response);
          const records = extracted.filter((record) => {
            if (this.jobPositionBelongsToDepartment(record, departmentId)) {
              return true;
            }
            // Search may omit department fields when the API already scoped results.
            return fromSearch && !this.jobPositionHasDepartmentRef(record);
          });
          const nextOptions = this.mapRecordsToOptions(jobField, records);
          this.setOverride(jobField, nextOptions);
          this.jobPositionOptionsLoading.set(false);

          if (options.clearInvalidSelection) {
            this.clearJobPositionIfNotInOptions(jobField, nextOptions);
          }

          this.emitNormalizedValue();
          this.cdr.markForCheck();
        };

        if (searchResponse != null) {
          applyRecords(searchResponse, true);
          return;
        }

        this.jobPositionService
          .getJobPositions(1, 500)
          .pipe(
            take(1),
            catchError(() => of({ data: [] })),
          )
          .subscribe((listResponse) => applyRecords(listResponse, false));
      });
  }

  private clearJobPositionIfNotInOptions(
    field: DynamicField,
    options: DynamicFieldOption[],
  ): void {
    const control = this.form?.get(field.name);
    if (!control || this.isEmptyValue(control.value)) {
      return;
    }

    const current = control.value;
    const items = Array.isArray(current) ? current : [current];
    const allowed = new Set(options.map((option) => String(option.value)));
    const stillValid = items.every((item) => {
      const raw =
        item && typeof item === 'object' && 'id' in (item as object)
          ? (item as { id: unknown }).id
          : item;
      return allowed.has(String(raw));
    });

    if (!stillValid) {
      this.clearControlValue(field);
    }
  }

  private extractJobPositionRecords(response: unknown): Record<string, unknown>[] {
    if (Array.isArray(response)) {
      return response as Record<string, unknown>[];
    }
    if (!response || typeof response !== 'object') {
      return [];
    }
    const record = response as Record<string, unknown>;
    for (const key of ['data', 'jobPositions', 'results', 'items']) {
      const nested = record[key];
      if (Array.isArray(nested)) {
        return nested as Record<string, unknown>[];
      }
    }
    return [];
  }

  private resolveDepartmentId(value: unknown): string | number {
    if (value && typeof value === 'object' && 'id' in (value as object)) {
      return (value as { id: string | number }).id;
    }
    return value as string | number;
  }

  private jobPositionBelongsToDepartment(
    record: Record<string, unknown>,
    departmentId: string | number,
  ): boolean {
    const needle = String(departmentId);
    const candidates = [
      record['departmentId'],
      record['department_id'],
      (record['department'] as { id?: unknown } | undefined)?.id,
    ];
    return candidates.some(
      (candidate) => candidate != null && String(candidate) === needle,
    );
  }

  private jobPositionHasDepartmentRef(record: Record<string, unknown>): boolean {
    return (
      record['departmentId'] != null ||
      record['department_id'] != null ||
      (record['department'] != null &&
        typeof record['department'] === 'object' &&
        (record['department'] as { id?: unknown }).id != null)
    );
  }

  private isDepartmentSelectField(field: DynamicField): boolean {
    const endpoint = this.normalizeModuleEndpoint(field.optionSource?.endpoint);
    if (endpoint === 'departments' || endpoint === 'department') {
      return true;
    }
    const token = this.normalizeFieldToken(`${field.name} ${field.label}`);
    return (
      token === 'department' ||
      token === 'departments' ||
      token === 'department_team' ||
      token.includes('department')
    );
  }

  private isJobPositionSelectField(field: DynamicField): boolean {
    const endpoint = this.normalizeModuleEndpoint(field.optionSource?.endpoint);
    if (
      endpoint === 'jobpositions' ||
      endpoint === 'job-position' ||
      endpoint === 'job-positions' ||
      endpoint === 'jobposition'
    ) {
      return true;
    }
    const token = this.normalizeFieldToken(`${field.name} ${field.label}`);
    return (
      token === 'position' ||
      token === 'job_position' ||
      token === 'job_positions' ||
      token === 'job_title' ||
      token.includes('job_position') ||
      token.includes('job_title')
    );
  }

  private normalizeModuleEndpoint(endpoint?: string | null): string {
    return String(endpoint ?? '')
      .trim()
      .toLowerCase()
      .replace(/^\/+/, '')
      .split('?')[0]
      .replace(/\/+$/, '')
      .replace(/_/g, '-');
  }

  private normalizeFieldToken(value: string): string {
    return value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }

  // ---------------------------------------------------------------------------
  // Country / State / City dependency handling (Create & Edit pages only).
  // Location fields are detected dynamically via `optionSource.endpoint`, so the
  // behaviour applies to every dynamic module without any hardcoded field names.
  // ---------------------------------------------------------------------------

  private setupLocationDependencies(fields: DynamicField[]): void {
    this.locationFields = {};
    this.locationOptionOverrides.set({});

    if (!this.enableLocationDependencies()) {
      return;
    }

    for (const field of fields) {
      if (field.type !== 'select') {
        continue;
      }

      const kind = this.locationCache.resolveKind(field.optionSource?.endpoint);
      if (kind) {
        this.locationFields[kind] = field;
      }
    }

    this.refreshLocationOptionsFromValues();
  }

  /**
   * Loads dependent option lists from the currently selected parent values
   * without clearing any selection. Used on build (empty values) and after an
   * Edit patch (existing values) so children resolve their labels correctly.
   */
  private refreshLocationOptionsFromValues(): void {
    if (!this.enableLocationDependencies() || !this.form) {
      return;
    }

    const { countries: country, states: state, cities: city } = this.locationFields;

    if (state && country) {
      this.loadStateOptions(this.controlValue(country));
      return;
    }

    if (city && country) {
      this.loadCityOptionsForCountry(this.controlValue(country));
    }
  }

  private handleLocationSelection(field: DynamicField): void {
    if (!this.enableLocationDependencies()) {
      return;
    }

    const { countries: country, states: state, cities: city } = this.locationFields;

    if (country && field === country) {
      const countryValue = this.controlValue(country);

      if (state) {
        this.clearControlValue(state);
        this.loadStateOptions(countryValue);

        // City depends on State (now reset) — clear it and blank its options.
        if (city) {
          this.clearControlValue(city);
          this.setOverride(city, []);
        }
      } else if (city) {
        // No State field: City depends directly on Country.
        this.clearControlValue(city);
        this.loadCityOptionsForCountry(countryValue);
      }
      return;
    }

    if (state && field === state && city) {
      this.clearControlValue(city);
      this.loadCityOptionsForState(this.controlValue(state));
    }
  }

  private loadStateOptions(countryValue: unknown): void {
    const stateField = this.locationFields.states;
    if (!stateField) {
      return;
    }

    if (this.isEmptyValue(countryValue)) {
      this.setOverride(stateField, []);
      const cityField = this.locationFields.cities;
      if (cityField) {
        this.setOverride(cityField, []);
      }
      return;
    }

    this.locationCache
      .getStatesForCountry(countryValue)
      .pipe(take(1))
      .subscribe((records) => {
        this.setOverride(stateField, this.mapRecordsToOptions(stateField, records));

        const cityField = this.locationFields.cities;
        if (cityField) {
          this.loadCityOptionsForState(this.controlValue(stateField));
        }

        this.cdr.markForCheck();
      });
  }

  private loadCityOptionsForState(stateValue: unknown): void {
    const cityField = this.locationFields.cities;
    if (!cityField) {
      return;
    }

    if (this.isEmptyValue(stateValue)) {
      this.setOverride(cityField, []);
      return;
    }

    this.locationCache
      .getCitiesForState(this.resolveLocationParentId(this.locationFields.states, stateValue))
      .pipe(take(1))
      .subscribe((records) => {
        this.setOverride(cityField, this.mapRecordsToOptions(cityField, records));
        this.cdr.markForCheck();
      });
  }

  private loadCityOptionsForCountry(countryValue: unknown): void {
    const cityField = this.locationFields.cities;
    if (!cityField) {
      return;
    }

    if (this.isEmptyValue(countryValue)) {
      this.setOverride(cityField, []);
      return;
    }

    this.locationCache
      .getCitiesForCountry(countryValue)
      .pipe(take(1))
      .subscribe((records) => {
        this.setOverride(cityField, this.mapRecordsToOptions(cityField, records));
        this.cdr.markForCheck();
      });
  }

  private mapRecordsToOptions(
    field: DynamicField,
    records: any[],
  ): DynamicFieldOption[] {
    const labelKey = field.optionSource?.response?.labelKey ?? 'name';
    const valueKey = field.optionSource?.response?.valueKey ?? 'id';

    return (records ?? []).map((record) => ({
      label: String(record?.[labelKey] ?? ''),
      value: record?.[valueKey] as string | number,
    }));
  }

  private setOverride(field: DynamicField, options: DynamicFieldOption[]): void {
    this.locationOptionOverrides.update((prev) => ({
      ...prev,
      [field.name]: options,
    }));
    this.alignControlValueToOptions(field, options);
  }

  /**
   * Country stays as an ID in the payload. State and City selections are
   * converted to their display names when reading `value` for submit.
   */
  private toLocationSubmitValues(raw: DynamicFormValue): DynamicFormValue {
    const next: DynamicFormValue = { ...raw };
    const kinds: LocationKind[] = ['states', 'cities'];

    for (const kind of kinds) {
      const field = this.locationFields[kind];
      if (!field) {
        continue;
      }

      const key = Object.prototype.hasOwnProperty.call(next, field.name)
        ? field.name
        : field.id;
      if (!Object.prototype.hasOwnProperty.call(next, key)) {
        continue;
      }

      next[key] = this.mapLocationValueToNames(next[key], this.getFieldOptions(field));
    }

    return next;
  }

  private mapLocationValueToNames(
    value: unknown,
    options: (string | number | DynamicFieldOption)[],
  ): unknown {
    if (this.isEmptyValue(value)) {
      return value;
    }

    const isArray = Array.isArray(value);
    const items = isArray ? value : [value];
    const names = items.map((item) => {
      const raw =
        item && typeof item === 'object' && 'id' in (item as object)
          ? (item as { id: unknown }).id
          : item;
      const match = options.find((option, index) => {
        const optionValue = getOptionValue(option, index);
        const optionLabel = this.getOptionLabel(option);
        return String(optionValue) === String(raw) || String(optionLabel) === String(raw);
      });

      return match ? this.getOptionLabel(match) : raw;
    });

    return isArray ? names : names[0];
  }

  private alignControlValueToOptions(
    field: DynamicField,
    options: DynamicFieldOption[],
  ): void {
    const control = this.form?.get(field.name);
    if (!control || !options.length) {
      return;
    }

    const value = control.value;
    if (this.isEmptyValue(value)) {
      return;
    }

    const isArray = Array.isArray(value);
    const items = isArray ? value : [value];
    const mapped = items.map((item) => {
      const raw =
        item && typeof item === 'object' && 'id' in (item as object)
          ? (item as { id: unknown }).id
          : item;
      const byValue = options.find((option) => String(option.value) === String(raw));
      if (byValue) {
        return byValue.value;
      }

      const byLabel = options.find(
        (option) => String(option.label).toLowerCase() === String(raw).toLowerCase(),
      );
      return byLabel?.value ?? raw;
    });

    const next = isArray ? mapped : mapped[0];
    if (JSON.stringify(next) !== JSON.stringify(value)) {
      control.setValue(next, { emitEvent: false });
    }
  }

  private resolveLocationParentId(field: DynamicField | undefined, value: unknown): unknown {
    if (!field || this.isEmptyValue(value)) {
      return value;
    }

    const raw = Array.isArray(value) ? value[0] : value;
    const options = this.getFieldOptions(field);
    const match = options.find((option, index) => {
      const optionValue = getOptionValue(option, index);
      const optionLabel = this.getOptionLabel(option);
      return String(optionValue) === String(raw) || String(optionLabel) === String(raw);
    });

    return match ? getOptionValue(match) : raw;
  }

  private controlValue(field: DynamicField): unknown {
    return this.form?.get(field.name)?.value;
  }

  private clearControlValue(field: DynamicField): void {
    this.form?.get(field.name)?.setValue(isMultiSelectField(field) ? [] : '');
  }

  private isEmptyValue(value: unknown): boolean {
    return (
      value === null ||
      value === undefined ||
      value === '' ||
      (Array.isArray(value) && value.length === 0)
    );
  }

  private createRandomPassword(): string {
    const length = 8 + Math.floor(Math.random() * 5);
    const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const lower = 'abcdefghijklmnopqrstuvwxyz';
    const numbers = '0123456789';
    const special = '!@#$%^&*';
    const all = upper + lower + numbers + special;

    const chars = [
      upper[Math.floor(Math.random() * upper.length)],
      lower[Math.floor(Math.random() * lower.length)],
      numbers[Math.floor(Math.random() * numbers.length)],
      special[Math.floor(Math.random() * special.length)],
      ...Array.from({ length: length - 4 }, () => all[Math.floor(Math.random() * all.length)]),
    ];

    for (let i = chars.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }

    return chars.join('');
  }
}
