import {
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  Output,
  TemplateRef,
  ViewChild,
  ViewContainerRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import { ToastrService } from 'ngx-toastr';
import {
  CONDITION_ACTION_LABELS,
  CONDITION_ACTIONS,
  CONDITION_OPERATOR_LABELS,
  CONDITION_OPERATORS,
  ConditionActionType,
  ConditionOperator,
  EXPRESSION_OP_LABELS,
  EXPRESSION_OPS,
  ExpressionOp,
  FieldConditionalLogic,
  VALUE_SOURCE_KIND_LABELS,
  VALUE_SOURCE_KINDS,
  ValueSource,
  ValueSourceKind,
  ConditionRuleValidationIssue,
  collectValueSourceFieldIds,
  createDefaultValueSource,
  createEmptyConditionalLogic,
  defaultConditionRuleName,
  fieldHasConfiguredConditionRules,
  filterRelatedPropertiesForTargetKind,
  firstConditionValidationIssue,
  getOperatorsForConditionSourceField,
  getPrimaryActionType,
  getPrimaryPredicate,
  getPrimarySetValueSource,
  getSelectedActionTypes,
  getValidConditionalSourceFields,
  hasConditionActionType,
  hasSetValueAction,
  isCompatibleSetValueSourceField,
  normalizeFieldConditionRules,
  normalizeValueSource,
  operatorRequiresValue,
  resolveSetValueFieldKind,
  serializeConditionalLogic,
  serializeFieldConditionRules,
  setPrimaryPredicate,
  setPrimarySetValueSource,
  supportsSetValueFieldType,
  toggleConditionAction,
  validateConditionRule,
  validateConditionRules,
  wouldCreateCircularDependency,
  getDynamicDefaultValueSourceKindsForTarget,
  supportsDynamicDefaultCalculation,
  cloneDefaultValueSource,
  describeDefaultValueSource,
  filterRelatedPropertiesForDynamicDefault,
  isCompatibleDynamicDefaultSourceField,
  isDynamicDefaultValueSource,
  normalizeDefaultValueSource,
  resolveRelatedPropertyDisplayLabel,
} from '../../../shared/conditional-logic';
import { FormField, FieldOption, OptionSource, RangeFieldType, RangeTimeFormat } from '../models/form-field.model';
import { ImageFile } from '../models/image-file.model';
import {
  createOptionId,
  getStaticChoiceOptionId,
  getStaticChoiceOptionLabel,
  normalizeFieldOption,
  normalizeStaticChoiceOptions,
  normalizeStaticSelectFieldOptions,
} from '../utils/field-options.utils';
import {
  CURRENT_USER_DEFAULT_TOKEN,
  supportsCurrentUserDefault,
} from '../utils/field-default-value.utils';
import { buildPlaceholderFromLabel, supportsPlaceholderAutoGeneration } from '../utils/form-field.factory';
import {
  FieldRepeaterConfig,
  cloneRepeaterConfig,
  isRepeaterEnabled,
  isRepeaterTargetFieldType,
  listEligibleRepeaterSourceFields,
  normalizeRepeaterConfig,
  resolveRepeaterSourceFieldLabel,
  validateRepeaterConfigDraft,
} from '../utils/repeater-field.utils';
import {
  cloneImageFiles,
  getImageUploadRejectionReason,
  IMAGE_ACCEPT_ATTRIBUTE,
  IMAGE_TYPE_ERROR_MESSAGE,
  readImageMultiple,
  resolveImageDisplayUrl,
  resolveMaxFiles,
  resolveMinFiles,
  sanitizeImageFieldConfig,
} from '../utils/image-field.utils';
import { FormImageUploadService } from '../services/form-image-upload.service';
import { normalizeOptionSource } from '../utils/option-source.utils';
import { Subscription, forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import {
  getCharacterLimitExceededMessage,
  getDefaultCharacterLimit,
  isCharacterLimitAboveMaximum,
  resolveCharacterLimit,
  supportsCharacterLimit as fieldSupportsCharacterLimit,
} from '../../../shared/dynamic-form/character-limit.utils';
import {
  DEFAULT_RANGE_PLACEHOLDER_FROM,
  DEFAULT_RANGE_PLACEHOLDER_TO,
  DEFAULT_RANGE_STEP,
  normalizeRangeTimeFormat,
  normalizeRangeType,
  normalizeRangeValue,
  resetRangeTypeSpecificConfig,
  sanitizeDateBounds,
  sanitizeRangeBounds,
} from '../../../shared/dynamic-form/range-field.utils';
import {
  formatTimeFieldDisplay,
  normalizeTimeFieldFormat,
  normalizeTimeFieldValue,
} from '../../../shared/dynamic-form/time-field.utils';
import {
  getDefaultUnitCode,
  getUnitsForFieldType,
  isMeasurementFieldType,
  MeasurementUnit,
  MeasurementUnitMode,
  normalizeMeasurementUnitCode,
  normalizeMeasurementUnitMode,
} from '../../../shared/dynamic-form/measurement-units';
import {
  normalizeMeasurementValue,
} from '../../../shared/dynamic-form/measurement-field.utils';
import {
  getFieldLocationKind,
  getLocationFieldDeleteBlockReason,
  isDynamicSelectOptionsHiddenForModule,
  isMultiSelectionTypeHiddenForModule,
  resolveBuilderLocationKind,
  schemaHasLocationKind,
} from '../utils/location-field-dependencies.utils';
import { isUniqueDynamicModuleOptionDisabled } from '../utils/unique-dynamic-modules.utils';
import { DynamicModuleOptionsService, ModuleColumnOption, ModuleDataCache } from '../services/dynamic-module-options.service';
import { FormModuleListItem } from '../../forms/models/form-module.model';
import { DropdownOverlayService } from '../../../shared/directives/dropdown-panel/dropdown-overlay.service';

type SelectOptionsMode = 'static' | 'dynamic';

/** Fixed Display Column for Dynamic Select — not user-configurable. */
const DYNAMIC_SELECT_LABEL_KEY = 'name';

interface LoadModuleDataOptions {
  /** When true, keep currently saved dynamic option selections (edit restore). */
  preserveSelection?: boolean;
  emitUpdate?: boolean;
}

@Component({
  selector: 'app-field-settings',
  standalone: false,
  templateUrl: './field-settings.component.html',
  styleUrl: './field-settings.component.scss',
})
export class FieldSettingsComponent implements OnDestroy {
  private readonly toastr = inject(ToastrService);
  private readonly overlayService = inject(DropdownOverlayService);
  private readonly overlay = inject(Overlay);
  private readonly viewContainerRef = inject(ViewContainerRef);
  private readonly schemaSignal = signal<FormField[]>([]);
  private readonly selectedFieldIdSignal = signal<string | null>(null);
  /** Bumps when Related Data column labels load so Dynamic Default summaries refresh. */
  private readonly relatedPropertyLabelsVersion = signal(0);
  readonly dynamicOptionsDropdownGroup = 'form-builder-dynamic-options';

  @ViewChild('dynamicOptionsExpandTpl')
  private dynamicOptionsExpandTpl?: TemplateRef<unknown>;
  private dynamicOptionsExpandOverlayRef: OverlayRef | null = null;
  private dynamicOptionsExpandOverlaySubs = new Subscription();

  @Input() activeModuleName = '';

  /**
   * When true (Edit Form Builder on user/item/vendor setup), each Dynamic Module
   * may only be assigned to one Select field in the current form.
   */
  @Input() enforceUniqueDynamicModules = false;

  /**
   * When true, the current field is referenced by one or more form-level Logic Rules.
   * Parents compute this (Form Template only).
   */
  @Input() fieldUsedInLogicRules = false;

  /**
   * When false, hide the Conditional Logic entry card in Input Customization.
   * The modal + handlers remain available for field-level shortcuts (Form Template).
   */
  @Input() showConditionalLogicEntry = true;

  /**
   * Form Template builder: show the close (×) control to leave Input Customization
   * and return to the Input Fields palette.
   */
  @Input() showCloseButton = false;

  /**
   * Form Template: Width-in-row presets that still fit in the field's current row.
   * Current preset is always included by the parent.
   */
  @Input() availableRowWidthPresets: Array<'third' | 'half' | 'full'> = [
    'third',
    'half',
    'full',
  ];

  /** Shown when some Width-in-row options are disabled due to row capacity. */
  @Input() rowWidthCapacityHint: string | null = null;
  /**
   * Setup-user / setup-item / setup-vendor only: allow Width in row changes
   * on locked (isEditable === false) fields. Form Template leaves this false.
   */
  @Input() allowLockedRowWidth = false;

  @Input() set schema(value: FormField[] | null | undefined) {
    const next = value ?? [];
    const current = this.schemaSignal();
    // Avoid signal writes on identical schema identity churn from parent computeds.
    if (
      current.length === next.length &&
      current.every((field, index) => field === next[index])
    ) {
      return;
    }

    this.schemaSignal.set(next);
    this.ensureConditionSourceIsValid(false);
  }

  /** Country on another field — required before States/Cities can be selected. */
  readonly hasCountryField = computed(() =>
    schemaHasLocationKind(
      this.schemaSignal(),
      'countries',
      this.selectedFieldIdSignal() ?? undefined
    )
  );

  @Input() set field(value: FormField | undefined) {
    if (!value) {
      return;
    }

    this.selectedFieldIdSignal.set(value.id);

    const isSameField = this._field?.id === value.id;

    if (!isSameField) {
      this.overlayService.close();
      // Keep the Conditional Logic modal open when Add Logic switches target field.
      if (!this.retainConditionModalOnFieldSwitch) {
        this.conditionModalOpen = false;
        this.conditionModalPickTargetMode = false;
        this.conditionModalTargetConfirmed = false;
      }
      this.skipFieldReinitialize = false;
      this.assignField(value);
      this.initializeSelectOptionsState(this._field);
      if (this.retainConditionModalOnFieldSwitch) {
        this.retainConditionModalOnFieldSwitch = false;
        this.conditionModalTargetConfirmed = true;
        // Keep Add Logic picker mode; load the new field's condition into the open modal.
        queueMicrotask(() => this.openConditionModal());
      }
      return;
    }

    // Same field echoed from parent after onChange(). Only refresh local model —
    // never re-run select option normalize/sync/load. Re-init here re-triggers
    // Value <select> ngModel and dynamic option sync → NG0103 in Form Template.
    this.skipFieldReinitialize = false;
    this.assignField(value);
  }

  get field(): FormField | undefined {
    return this._field;
  }

  private _field!: FormField;
  conditionEditor: FieldConditionalLogic = createEmptyConditionalLogic();
  /** All independent rules for the current field; `conditionEditor` is the active one. */
  conditionRules: FieldConditionalLogic[] = [createEmptyConditionalLogic()];
  activeConditionRuleIndex = 0;
  /** Add Rule naming dialog (opened from Conditional Logic modal). */
  addConditionRuleModalOpen = false;
  addConditionRuleNameDraft = '';
  /** Rename existing rule dialog. */
  renameConditionRuleModalOpen = false;
  renameConditionRuleIndex = -1;
  renameConditionRuleNameDraft = '';
  /** Ellipsis menu in the vertical rules sidebar (`null` = closed). */
  conditionRuleMenuIndex: number | null = null;
  /** Fixed viewport coords for the rule ellipsis menu (avoids sidebar scroll expansion). */
  conditionRuleMenuStyle: Record<string, string> | null = null;
  /** UI-only: Conditional Logic popup visibility. */
  conditionModalOpen = false;
  /**
   * Form Template Add Logic: keep the “Which field should change?” selector visible.
   * Field-level icon opens with this false (target already known).
   */
  conditionModalPickTargetMode = false;
  /** Add Logic: false until the user explicitly picks a target field. */
  conditionModalTargetConfirmed = false;
  /**
   * While true, modal edits stay in a local draft and do not mutate the saved
   * field.condition / parent form until Save.
   */
  private conditionModalIsDraft = false;
  /** Deep-cloned saved condition at modal open (for Cancel discard). */
  private conditionModalBaseline: FormField['condition'] = undefined;
  /** Field-level validation messages for the Conditional Logic modal. */
  conditionValidationIssues: ConditionRuleValidationIssue[] = [];
  private retainConditionModalOnFieldSwitch = false;
  private placeholderManuallyEdited = false;
  private skipFieldReinitialize = false;
  private modulesLoaded = false;
  private modulesLoadPending = false;
  private modulesLoadCallbacks: Array<() => void> = [];
  private loadingModuleSlug: string | null = null;
  private apiLoadingCount = 0;
  private readonly moduleDataBySlug = new Map<string, ModuleDataCache>();
  private readonly relatedPropertyCache = new Map<string, ModuleColumnOption[]>();
  private readonly relatedRecordsCache = new Map<string, Record<string, unknown>[]>();
  private readonly relatedPropertyLoading = new Set<string>();

  optionsMode: SelectOptionsMode = 'static';
  availableModules: FormModuleListItem[] = [];
  selectedModuleSlug = '';
  /** Resolved display label key (`name` or dynamic field id). */
  selectedDisplayColumn = DYNAMIC_SELECT_LABEL_KEY;
  moduleRecords: Record<string, unknown>[] = [];
  moduleColumns: ModuleColumnOption[] = [];
  /** All records from the selected module with resolved display labels. */
  availableDynamicOptions: FieldOption[] = [];
  dynamicOptionsSearchQuery = '';
  /** Expanded Dynamic Options picker (draft until Apply). */
  dynamicOptionsExpandOpen = false;
  dynamicOptionsExpandSearchQuery = '';
  draftSelectedDynamicOptions: FieldOption[] = [];

  modulesLoading = false;
  modulesError: string | null = null;
  recordsLoading = false;

  @Output() update = new EventEmitter<FormField>();
  @Output() duplicate = new EventEmitter<void>();
  @Output() delete = new EventEmitter<void>();
  @Output() loadingChange = new EventEmitter<boolean>();
  /**
   * Form Template Add Logic: user picked the target field that should receive
   * conditional logic. Parent switches `[field]` to that id, then the modal
   * continues with the normal field workflow.
   */
  @Output() conditionTargetFieldChange = new EventEmitter<string>();
  /** Form Template: close Input Customization and restore Input Fields. */
  @Output() closePanel = new EventEmitter<void>();

  constructor(
    private dynamicModuleOptionsService: DynamicModuleOptionsService,
    private formImageUploadService: FormImageUploadService,
  ) {}

  ngOnDestroy(): void {
    this.closeDynamicOptionsExpand();
  }

  /**
   * Compact Input Customization visual variant (UI only).
   * Used by Form Template (`dynamic-forms`) and setup-user / setup-item /
   * setup-vendor (`users` / `items` / `vendors`) so Width in row and FT styling
   * apply without changing Form Template host files.
   */
  get isFormTemplatePanel(): boolean {
    const moduleName = (this.activeModuleName || '').trim().toLowerCase();
    return (
      moduleName === 'dynamic-forms' ||
      moduleName === 'users' ||
      moduleName === 'items' ||
      moduleName === 'vendors'
    );
  }

  /** Field type eyebrow shown in Form Template settings header (e.g. TEXT). */
  get fieldTypeEyebrow(): string {
    const raw = (this._field?.fieldTypeName || this._field?.type || 'field').toString();
    return raw.replace(/[-_]/g, ' ').trim().toUpperCase();
  }

  /** Width-in-row preset mapped from FormField 12-col `width`. */
  get rowWidthPreset(): 'third' | 'half' | 'full' {
    const width = this._field?.width ?? 12;
    if (width <= 4) return 'third';
    if (width <= 6) return 'half';
    return 'full';
  }

  isRowWidthPresetAvailable(preset: 'third' | 'half' | 'full'): boolean {
    return this.availableRowWidthPresets.includes(preset);
  }

  /** Width in row may change for locked setup fields; other settings stay locked. */
  get canEditRowWidth(): boolean {
    return this.isFieldEditable || this.allowLockedRowWidth;
  }

  onRowWidthPresetChange(preset: 'third' | 'half' | 'full'): void {
    if (!this._field || !this.canEditRowWidth) {
      return;
    }
    if (!this.isRowWidthPresetAvailable(preset)) {
      return;
    }
    const next =
      preset === 'third' ? 4 : preset === 'half' ? 6 : 12;
    if (this._field.width === next) {
      return;
    }
    this._field.width = next;
    this.onChange({ allowLockedWidthOnly: this.allowLockedRowWidth && !this.isFieldEditable });
  }

  referenceImagesUploading = false;
  referencePreviewUrl: string | null = null;

  onChange(options?: { allowLockedWidthOnly?: boolean }): void {
    if (!this._field) {
      return;
    }
    if (!this.isFieldEditable && !options?.allowLockedWidthOnly) {
      return;
    }

    // Parent rebinds `[field]` with a new object. Skip select option re-init on
    // that echo so static normalize / dynamic sync cannot emit again in the same
    // refresh cycle (NG0103 in Form Template Select customization).
    this.skipFieldReinitialize = true;

    this.update.emit({
      ...this._field,
      isShow: this._field.isShow !== false,
      isReadonly: this._field.isReadonly === true,
      defaultValue: this._field.defaultValue,
      defaultValueSource: cloneDefaultValueSource(this._field.defaultValueSource),
      repeaterConfig: cloneRepeaterConfig(this._field.repeaterConfig),
      options: [...(this._field.options || [])],
      optionSource: this.resolveEmittedOptionSource(),
      referenceImages:
        this._field.type === 'image'
          ? cloneImageFiles(this._field.referenceImages)
          : undefined,
      multiple: this._field.type === 'image' ? this._field.multiple === true : undefined,
      minFiles: this._field.type === 'image' ? this._field.minFiles : undefined,
      maxFiles: this._field.type === 'image' ? this._field.maxFiles : undefined,
      selectionType:
        this._field.type === 'select'
          ? this.resolveSelectSelectionType(this._field)
          : undefined,
      condition: this.serializeActiveConditionRules(),
    });
  }

  onLabelChange(): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    if (
      !this.placeholderManuallyEdited &&
      supportsPlaceholderAutoGeneration(this._field.type)
    ) {
      this._field.placeholder = buildPlaceholderFromLabel(this._field.label);
    }

    this.onChange();
  }

  onPlaceholderChange(): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    this.placeholderManuallyEdited = !this.isAutoGeneratedPlaceholder(this._field);
    this.onChange();
  }

  private isAutoGeneratedPlaceholder(field: FormField): boolean {
    if (!supportsPlaceholderAutoGeneration(field.type)) {
      return false;
    }

    const placeholder = (field.placeholder ?? '').trim();
    return !placeholder || placeholder === buildPlaceholderFromLabel(field.label);
  }

  onShowChange(show: boolean): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    this._field.isShow = show;
    this.onChange();
  }

  onAllowDecimalChange(allow: boolean): void {
    if (!this._field || !this.isFieldEditable || !this.isNumberField) {
      return;
    }

    this._field.allowDecimal = allow === true;
    this.onChange();
  }

  onReadonlyChange(readonly: boolean): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    const next = readonly === true;
    if (this._field.isReadonly === next) {
      return;
    }

    this._field.isReadonly = next;
    this.onChange();
  }

  get supportsCharacterLimit(): boolean {
    return fieldSupportsCharacterLimit(this._field?.type);
  }

  get defaultCharacterLimit(): number {
    return getDefaultCharacterLimit(this._field?.type === 'textarea' ? 'textarea' : 'text');
  }

  get characterLimitValue(): number {
    if (!this._field || !this.supportsCharacterLimit) {
      return this.defaultCharacterLimit;
    }

    return (
      resolveCharacterLimit(this._field.type, this._field.characterLimit) ??
      this.defaultCharacterLimit
    );
  }

  onCharacterLimitChange(value: unknown): void {
    if (!this._field || !this.isFieldEditable || !this.supportsCharacterLimit) {
      return;
    }

    if (isCharacterLimitAboveMaximum(this._field.type, value)) {
      this.toastr.warning(getCharacterLimitExceededMessage(this._field.type));
    }

    this._field.characterLimit = resolveCharacterLimit(this._field.type, value);
    this.onChange();
  }

  get isFieldHidden(): boolean {
    return this._field?.isShow === false;
  }

  get isFieldEditable(): boolean {
    return this._field?.isEditable !== false;
  }

  get isSelectField(): boolean {
    return this._field?.type === 'select';
  }

  get isImageField(): boolean {
    return this._field?.type === 'image';
  }

  get imageAcceptAttribute(): string {
    return IMAGE_ACCEPT_ATTRIBUTE;
  }

  get referenceImages(): ImageFile[] {
    return this._field?.referenceImages || [];
  }

  get imageMultiple(): boolean {
    return this._field ? readImageMultiple(this._field) : false;
  }

  get imageMinFiles(): number {
    return this._field ? resolveMinFiles(this._field) : 0;
  }

  get imageMaxFiles(): number {
    return this._field ? resolveMaxFiles(this._field) : 1;
  }

  get canAddMoreReferenceImages(): boolean {
    if (!this._field || !this.isImageField) {
      return false;
    }
    if (!this.imageMultiple) {
      return this.referenceImages.length < 1;
    }
    return this.referenceImages.length < resolveMaxFiles(this._field);
  }

  onImageMultipleChange(checked: boolean): void {
    if (!this._field || !this.isFieldEditable || !this.isImageField) {
      return;
    }

    this._field.multiple = checked === true;
    if (!this._field.multiple) {
      this._field.maxFiles = 1;
      if ((this._field.minFiles ?? 0) > 1) {
        this._field.minFiles = 1;
      }
      if ((this._field.referenceImages?.length ?? 0) > 1) {
        this._field.referenceImages = cloneImageFiles(
          this._field.referenceImages?.slice(0, 1),
        );
      }
    } else if (!this._field.maxFiles || this._field.maxFiles < 2) {
      this._field.maxFiles = 5;
    }

    this.onChange();
  }

  onImageMinFilesChange(raw: string | number): void {
    if (!this._field || !this.isFieldEditable || !this.isImageField) {
      return;
    }

    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      this._field.minFiles = undefined;
      this.onChange();
      return;
    }

    const minFiles = Math.floor(parsed);
    const maxFiles = resolveMaxFiles(this._field);
    this._field.minFiles = Math.min(minFiles, maxFiles);
    this.onChange();
  }

  onImageMaxFilesChange(raw: string | number): void {
    if (!this._field || !this.isFieldEditable || !this.isImageField) {
      return;
    }

    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 1) {
      this._field.maxFiles = this.imageMultiple ? 5 : 1;
      this.onChange();
      return;
    }

    const maxFiles = Math.floor(parsed);
    this._field.maxFiles = this.imageMultiple ? Math.max(1, maxFiles) : 1;
    if ((this._field.minFiles ?? 0) > this._field.maxFiles) {
      this._field.minFiles = this._field.maxFiles;
    }
    this.onChange();
  }

  onReferenceImagesSelected(event: Event): void {
    if (!this._field || !this.isFieldEditable || !this.isImageField || this.referenceImagesUploading) {
      return;
    }

    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';

    if (!files.length) {
      return;
    }

    const remaining = this.imageMultiple
      ? Math.max(0, resolveMaxFiles(this._field) - this.referenceImages.length)
      : Math.max(0, 1 - this.referenceImages.length);

    if (remaining <= 0) {
      this.toastr.warning('Maximum reference images reached.');
      return;
    }

    const selected = files.slice(0, remaining);
    if (files.length > remaining) {
      this.toastr.warning(
        `Only ${remaining} more reference image${remaining === 1 ? '' : 's'} can be added.`,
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

    this.referenceImagesUploading = true;

    forkJoin(
      validFiles.map((file) =>
        this.formImageUploadService.upload(file, 'reference').pipe(
          catchError((err) => {
            this.toastr.error(
              err?.error?.message || err?.message || 'Failed to upload reference image.',
            );
            return of(null);
          }),
        ),
      ),
    ).subscribe({
      next: (results) => {
        const uploaded = results.filter((item): item is ImageFile => !!item);
        if (uploaded.length && this._field) {
          this._field.referenceImages = [
            ...cloneImageFiles(this._field.referenceImages),
            ...uploaded,
          ];
          this.onChange();
        }
      },
      complete: () => {
        this.referenceImagesUploading = false;
      },
    });
  }

  removeReferenceImage(index: number): void {
    if (!this._field || !this.isFieldEditable || !this.isImageField) {
      return;
    }

    const next = cloneImageFiles(this._field.referenceImages);
    if (index < 0 || index >= next.length) {
      return;
    }

    const [removed] = next.splice(index, 1);
    const applyLocalRemove = () => {
      if (!this._field) {
        return;
      }
      this._field.referenceImages = next;
      this.onChange();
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
          err?.error?.message || err?.message || 'Failed to delete reference image.',
        );
      },
    });
  }

  getImageDisplayUrl(image: ImageFile): string {
    return resolveImageDisplayUrl(image);
  }

  openReferencePreview(image: ImageFile | string): void {
    const url =
      typeof image === 'string' ? image : resolveImageDisplayUrl(image);
    this.referencePreviewUrl = url || null;
  }

  closeReferencePreview(): void {
    this.referencePreviewUrl = null;
  }

  /**
   * Selection Type (Single/Multi) — setup Form Builders (users/items/vendors)
   * and Extra Management Form Module (`dynamic-forms`).
   */
  get supportsSelectSelectionType(): boolean {
    if (!this.isSelectField) {
      return false;
    }

    const moduleName = (this.activeModuleName || '').trim().toLowerCase();
    return (
      moduleName === 'users' ||
      moduleName === 'items' ||
      moduleName === 'vendors' ||
      moduleName === 'dynamic-forms'
    );
  }

  /** Countries / States / Cities: Multi is hidden; only Single is allowed. */
  get isMultiSelectionTypeHidden(): boolean {
    return (
      this.optionsMode === 'dynamic' &&
      isMultiSelectionTypeHiddenForModule(this.selectedModuleSlug)
    );
  }

  get selectionType(): 'single' | 'multi' {
    if (!this._field) {
      return 'single';
    }

    return this.resolveSelectSelectionType(this._field);
  }

  setSelectionType(type: 'single' | 'multi'): void {
    if (!this._field || !this.isFieldEditable || !this.supportsSelectSelectionType) {
      return;
    }

    if (type === 'multi' && this.isMultiSelectionTypeHidden) {
      return;
    }

    this._field.selectionType = type;
    this.skipFieldReinitialize = true;
    this.onChange();
  }

  private resolveSelectSelectionType(
    field: FormField
  ): 'single' | 'multi' {
    const moduleSlug =
      field.optionSource?.type === 'dynamic'
        ? field.optionSource.endpoint
        : this.selectedModuleSlug;

    if (
      (this.optionsMode === 'dynamic' || field.optionSource?.type === 'dynamic') &&
      isMultiSelectionTypeHiddenForModule(moduleSlug)
    ) {
      return 'single';
    }

    return field.selectionType === 'multi' ? 'multi' : 'single';
  }

  get isNumberField(): boolean {
    return this._field?.type === 'number';
  }

  get isRatingField(): boolean {
    return this._field?.type === 'rating';
  }

  get isTimeField(): boolean {
    return this._field?.type === 'time';
  }

  get isMeasurementField(): boolean {
    return isMeasurementFieldType(this._field?.type);
  }

  get measurementUnitModeValue(): MeasurementUnitMode {
    return normalizeMeasurementUnitMode(this._field?.unitMode);
  }

  get measurementUnits(): MeasurementUnit[] {
    if (!isMeasurementFieldType(this._field?.type)) {
      return [];
    }
    return [...getUnitsForFieldType(this._field.type)];
  }

  get measurementUnitLabel(): string {
    switch (this._field?.type) {
      case 'price':
        return 'Currency';
      case 'length':
        return 'Length Unit';
      case 'mass':
        return 'Mass Unit';
      case 'volume':
        return 'Volume Unit';
      case 'temperature':
        return 'Temperature Unit';
      default:
        return 'Unit';
    }
  }

  get isRangeField(): boolean {
    return this._field?.type === 'range';
  }

  get isDateField(): boolean {
    return this._field?.type === 'date';
  }

  get rangeTypeValue(): RangeFieldType {
    return normalizeRangeType(this._field?.rangeType);
  }

  get isNumberRange(): boolean {
    return this.isRangeField && this.rangeTypeValue === 'number';
  }

  get isDateRange(): boolean {
    return this.isRangeField && this.rangeTypeValue === 'date';
  }

  get isTimeRange(): boolean {
    return this.isRangeField && this.rangeTypeValue === 'time';
  }

  get isTextareaField(): boolean {
    return this._field?.type === 'textarea';
  }

  get isRadioField(): boolean {
    return this._field?.type === 'radio';
  }

  get isCheckboxField(): boolean {
    return this._field?.type === 'checkbox';
  }

  get isTextLikeValueField(): boolean {
    const type = this._field?.type;
    return (
      type === 'text' ||
      type === 'email' ||
      type === 'barcode' ||
      type === 'qr-code'
    );
  }

  get supportsConfiguredValue(): boolean {
    if (!this._field) {
      return false;
    }
    // Image / signature / file have no Value configuration (file may appear via fieldTypeName).
    const type = String(this._field.type);
    const typeName = String(this._field.fieldTypeName ?? '').toLowerCase();
    return !(
      type === 'image' ||
      type === 'signature' ||
      type === 'file' ||
      typeName === 'file' ||
      typeName === 'image' ||
      typeName === 'signature'
    );
  }

  get isStaticOptionValueField(): boolean {
    return (
      (this.isSelectField && this.optionsMode === 'static') ||
      this.isRadioField ||
      this.isCheckboxField
    );
  }

  get supportsCurrentUserValue(): boolean {
    return !!this._field && supportsCurrentUserDefault(this._field);
  }

  readonly currentUserDefaultToken = CURRENT_USER_DEFAULT_TOKEN;

  /** Modal for choosing Static vs Dynamic default value. */
  valueModeModalOpen = false;
  /** Draft mode while the modal is open. */
  valueModeDraft: 'static' | 'dynamic' = 'static';
  /** Draft dynamic source edited inside the modal before Apply. */
  valueModeDraftSource: ValueSource | null = null;
  /** Draft static default edited inside the modal before Apply. */
  valueModeDraftStaticValue: unknown = '';

  /** Modal for Make Repeater Field configuration (Phase 1 — persistence only). */
  repeaterModalOpen = false;
  /** Draft toggle while the repeater modal is open. */
  repeaterDraftEnabled = false;
  /** Draft source field id while the repeater modal is open. */
  repeaterDraftSourceFieldId = '';

  get supportsDynamicDefaultValue(): boolean {
    // Mutual exclusion with Repeater: DD is not configurable while repeater is on.
    return (
      !!this._field &&
      supportsSetValueFieldType(this._field.type) &&
      !isRepeaterEnabled(this._field)
    );
  }

  get usesDynamicDefaultValue(): boolean {
    return isDynamicDefaultValueSource(this._field?.defaultValueSource);
  }

  /** Static inputs render inside the Value modal while Static mode is selected. */
  get showsStaticDefaultControls(): boolean {
    return (
      this.valueModeModalOpen &&
      this.valueModeDraft === 'static' &&
      this.supportsConfiguredValue
    );
  }

  /** True when a non-empty static default is saved on the field. */
  get hasConfiguredStaticDefault(): boolean {
    if (!this.supportsConfiguredValue || this.usesDynamicDefaultValue) {
      return false;
    }
    return !this.isConfiguredDefaultEmpty(this._field?.defaultValue);
  }

  /** Compact summary shown under Set Default Value for a saved static default. */
  get staticDefaultSummary(): string {
    if (!this.hasConfiguredStaticDefault) {
      return '';
    }
    const value = this._field?.defaultValue;
    if (this.isTimeField) {
      const display = formatTimeFieldDisplay(value, this.timeFormatValue);
      return display === '—' ? '' : display;
    }
    if (Array.isArray(value)) {
      return value.map((item) => String(item)).filter(Boolean).join(', ');
    }
    if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      if ('from' in record || 'to' in record) {
        const from = record['from'] == null || record['from'] === '' ? '…' : String(record['from']);
        const to = record['to'] == null || record['to'] === '' ? '…' : String(record['to']);
        return `${from} – ${to}`;
      }
      if ('value' in record) {
        const amount = record['value'] == null ? '' : String(record['value']);
        const unit = record['unit'] == null ? '' : String(record['unit']);
        return [amount, unit].filter(Boolean).join(' ');
      }
      return '';
    }
    if (value === this.currentUserDefaultToken) {
      return 'Current logged-in user';
    }
    return value == null ? '' : String(value);
  }

  get dynamicDefaultSourceSummary(): string {
    // Touch the version signal so summaries refresh after async column loads.
    this.relatedPropertyLabelsVersion();
    return describeDefaultValueSource(
      this._field?.defaultValueSource,
      (fieldId) => this.selectFieldLabel(this.schemaSignal(), fieldId),
      {
        propertyLabelByKey: (propertyKey, sourceFieldId) =>
          this.resolveDefaultValueRelatedPropertyLabel(propertyKey, sourceFieldId),
      },
    );
  }

  /** Whether this field type may be configured as a repeater target. */
  get supportsRepeaterConfiguration(): boolean {
    return isRepeaterTargetFieldType(this._field?.type);
  }

  get hasRepeaterConfigured(): boolean {
    return isRepeaterEnabled(this._field);
  }

  get eligibleRepeaterSourceFields(): FormField[] {
    if (!this._field?.id) {
      return [];
    }
    return listEligibleRepeaterSourceFields(
      this.schemaSignal(),
      this._field.id,
    ) as FormField[];
  }

  get hasEligibleRepeaterSources(): boolean {
    return this.eligibleRepeaterSourceFields.length > 0;
  }

  /**
   * Entry is interactive when editable and either a compatible source exists
   * or an existing config needs to be editable (e.g. clear after source removed).
   */
  get canOpenRepeaterModal(): boolean {
    return (
      this.supportsRepeaterConfiguration &&
      this.isFieldEditable &&
      (this.hasEligibleRepeaterSources || this.hasRepeaterConfigured)
    );
  }

  get repeaterConfigSummary(): string {
    const config = normalizeRepeaterConfig(this._field?.repeaterConfig);
    if (!config) {
      return '';
    }
    const sourceLabel = resolveRepeaterSourceFieldLabel(
      this.schemaSignal(),
      config.sourceFieldId,
    );
    return sourceLabel ? `Repeats based on: ${sourceLabel}` : 'Repeater configured';
  }

  get repeaterDraftSourceLabel(): string {
    return (
      resolveRepeaterSourceFieldLabel(
        this.schemaSignal(),
        this.repeaterDraftSourceFieldId,
      ) || 'Select a source field'
    );
  }

  openRepeaterModal(): void {
    if (!this._field || !this.canOpenRepeaterModal) {
      return;
    }

    const saved = normalizeRepeaterConfig(this._field.repeaterConfig);
    this.repeaterDraftEnabled = !!saved?.enabled;
    this.repeaterDraftSourceFieldId = saved?.sourceFieldId ?? '';
    this.repeaterModalOpen = true;
  }

  closeRepeaterModal(): void {
    this.repeaterModalOpen = false;
    this.repeaterDraftEnabled = false;
    this.repeaterDraftSourceFieldId = '';
  }

  setRepeaterDraftEnabled(enabled: boolean): void {
    this.repeaterDraftEnabled = enabled === true;
    if (!this.repeaterDraftEnabled) {
      return;
    }
    if (
      this.repeaterDraftSourceFieldId &&
      !this.eligibleRepeaterSourceFields.some(
        (field) => field.id === this.repeaterDraftSourceFieldId,
      )
    ) {
      this.repeaterDraftSourceFieldId = '';
    }
  }

  selectRepeaterDraftSource(fieldId: string): void {
    const id = String(fieldId ?? '').trim();
    if (!id) {
      this.repeaterDraftSourceFieldId = '';
      return;
    }
    if (
      !this.eligibleRepeaterSourceFields.some((field) => String(field.id) === id)
    ) {
      return;
    }
    this.repeaterDraftSourceFieldId = id;
  }

  applyRepeaterModal(): void {
    if (!this._field || !this.isFieldEditable || !this.supportsRepeaterConfiguration) {
      return;
    }

    const draft = {
      enabled: this.repeaterDraftEnabled,
      sourceFieldId: this.repeaterDraftSourceFieldId,
    };
    const issue = validateRepeaterConfigDraft(
      draft,
      this.schemaSignal(),
      this._field.id,
    );
    if (issue) {
      this.toastr.warning(issue);
      return;
    }

    const next: FieldRepeaterConfig | null = draft.enabled
      ? {
          enabled: true,
          sourceFieldId: String(draft.sourceFieldId).trim(),
        }
      : null;

    this._field.repeaterConfig = next;
    // Enabling a repeater clears Dynamic Default Value (parent-level mutual exclusion).
    if (next) {
      this._field.defaultValueSource = null;
      if (this.fieldHasAnySetValueAction()) {
        this.toastr.warning(
          'Set Value actions on this field are unsupported while Repeater is enabled. They are preserved but will not run. Remove them from Conditional Logic if they are no longer needed.',
        );
      }
    }
    this.repeaterModalOpen = false;
    this.repeaterDraftEnabled = false;
    this.repeaterDraftSourceFieldId = '';
    this.onChange();
  }

  /**
   * Display-only Related Data property label for Dynamic Default summaries.
   * Uses cached module column labels when available.
   */
  private resolveDefaultValueRelatedPropertyLabel(
    propertyKey: string,
    sourceFieldId?: string,
  ): string {
    const key = String(propertyKey ?? '').trim();
    if (!key) {
      return '';
    }
    const sourceId = String(sourceFieldId ?? '').trim();
    const columns = sourceId
      ? this.relatedPropertyCache.get(sourceId) ?? []
      : [];
    const fromCache = this.selectColumnLabel(columns, key);
    if (fromCache && !/^fld_/i.test(fromCache)) {
      return fromCache;
    }
    return resolveRelatedPropertyDisplayLabel(key, {
      mappedLabel: fromCache || null,
    });
  }

  get dynamicDefaultValueSourceKinds(): Array<{ value: ValueSourceKind; label: string }> {
    return getDynamicDefaultValueSourceKindsForTarget(this._field).map((value) => ({
      value,
      label: VALUE_SOURCE_KIND_LABELS[value],
    }));
  }

  get defaultValueSource(): ValueSource {
    return (
      normalizeDefaultValueSource(this.valueModeDraftSource) ??
      createDefaultValueSource('field')
    );
  }

  get defaultValueSourceKind(): ValueSourceKind {
    return this.defaultValueSource.kind;
  }

  openValueModeModal(): void {
    if (!this._field || !this.isFieldEditable || !this.supportsConfiguredValue) {
      return;
    }

    const dynamic = this.usesDynamicDefaultValue;
    this.valueModeDraft = dynamic ? 'dynamic' : 'static';
    this.valueModeDraftStaticValue = this.cloneConfiguredDefaultValue(
      this._field.defaultValue ?? this.clearStaticDefaultForType(this._field.type),
    );
    this.valueModeDraftSource = dynamic
      ? cloneDefaultValueSource(this._field.defaultValueSource)
      : this.supportsDynamicDefaultValue
        ? createDefaultValueSource('field')
        : null;
    this.valueModeModalOpen = true;

    if (this.valueModeDraft === 'dynamic' && this.valueModeDraftSource) {
      this.prefetchDefaultValueRelatedProperties(this.valueModeDraftSource);
    }
  }

  closeValueModeModal(): void {
    this.valueModeModalOpen = false;
    this.valueModeDraftSource = null;
    this.valueModeDraftStaticValue = '';
  }

  selectValueModeDraft(mode: 'static' | 'dynamic'): void {
    if (mode === 'dynamic' && !this.supportsDynamicDefaultValue) {
      return;
    }
    this.valueModeDraft = mode;
    if (mode === 'dynamic' && !this.valueModeDraftSource) {
      this.valueModeDraftSource = createDefaultValueSource('field');
    }
  }

  applyValueModeModal(): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    if (this.valueModeDraft === 'static') {
      this._field.defaultValue = this.cloneConfiguredDefaultValue(
        this.valueModeDraftStaticValue,
      );
      this._field.defaultValueSource = null;
      this.valueModeModalOpen = false;
      this.valueModeDraftSource = null;
      this.valueModeDraftStaticValue = '';
      this.onChange();
      return;
    }

    if (!this.supportsDynamicDefaultValue) {
      this.closeValueModeModal();
      return;
    }

    const source = normalizeDefaultValueSource(this.valueModeDraftSource);
    if (!source) {
      this.toastr.warning('Configure a dynamic value source before applying.');
      return;
    }
    if (
      source.kind === 'expression' &&
      !supportsDynamicDefaultCalculation(this._field)
    ) {
      this.toastr.warning('Calculation is only available for numeric fields.');
      return;
    }

    this._field.defaultValueSource = source;
    // Clear static default so the two modes cannot conflict.
    this._field.defaultValue = this.clearStaticDefaultForType(this._field.type);
    // Dynamic Default and Repeater are mutually exclusive in v1.
    this._field.repeaterConfig = null;
    this.valueModeModalOpen = false;
    this.valueModeDraftSource = null;
    this.valueModeDraftStaticValue = '';
    this.onChange();
  }

  private clearStaticDefaultForType(type: string | undefined): unknown {
    if (type === 'checkbox' || (type === 'select' && this.selectionType === 'multi')) {
      return [];
    }
    if (type === 'number' || type === 'rating') {
      return null;
    }
    if (type === 'range') {
      return { from: '', to: '' };
    }
    if (
      type === 'price' ||
      type === 'length' ||
      type === 'mass' ||
      type === 'volume' ||
      type === 'temperature'
    ) {
      return { value: '', unit: this._field?.unit ?? '' };
    }
    return '';
  }

  private patchDefaultValueSourceDraft(source: ValueSource): void {
    const next = normalizeValueSource(source);
    if (next.kind === 'fixed') {
      // Fixed belongs to Static mode — coerce to field for dynamic drafts.
      this.valueModeDraftSource = createDefaultValueSource('field');
      return;
    }
    this.valueModeDraftSource = next;
  }

  private prefetchDefaultValueRelatedProperties(source: ValueSource): void {
    for (const fieldId of collectValueSourceFieldIds(source)) {
      const field = this.schemaSignal().find((item) => item.id === fieldId);
      if (!field) {
        continue;
      }
      const optionSource = normalizeOptionSource(field.optionSource);
      if (optionSource?.type === 'dynamic' && optionSource.endpoint) {
        this.loadRelatedProperties(fieldId);
      }
    }
  }

  onDefaultValueSourceKindChange(kind: ValueSourceKind): void {
    this.overlayService.close();
    const allowed = getDynamicDefaultValueSourceKindsForTarget(this._field);
    if (!(allowed as readonly ValueSourceKind[]).includes(kind)) {
      return;
    }
    if (kind === 'expression' && !supportsDynamicDefaultCalculation(this._field)) {
      return;
    }
    this.patchDefaultValueSourceDraft(createDefaultValueSource(kind));
  }

  get defaultValueFieldId(): string {
    const source = this.defaultValueSource;
    return source.kind === 'field' ? source.fieldId : '';
  }

  get defaultValueRelatedSourceFieldId(): string {
    const source = this.defaultValueSource;
    return source.kind === 'relatedData' ? source.sourceFieldId : '';
  }

  get defaultValueRelatedProperty(): string {
    const source = this.defaultValueSource;
    return source.kind === 'relatedData' ? source.property : '';
  }

  get defaultValueExpressionOp(): ExpressionOp {
    const source = this.defaultValueSource;
    return source.kind === 'expression' ? source.op : 'multiply';
  }

  get defaultValueExpressionLeft(): ValueSource {
    const source = this.defaultValueSource;
    return source.kind === 'expression'
      ? source.left
      : createDefaultValueSource('relatedData');
  }

  get defaultValueExpressionRight(): ValueSource {
    const source = this.defaultValueSource;
    return source.kind === 'expression'
      ? source.right
      : createDefaultValueSource('field');
  }

  get defaultValueExpressionLeftKind(): ValueSourceKind {
    return this.defaultValueExpressionLeft.kind;
  }

  get defaultValueExpressionRightKind(): ValueSourceKind {
    return this.defaultValueExpressionRight.kind;
  }

  get defaultValueExpressionLeftFixedValue(): unknown {
    const source = this.defaultValueExpressionLeft;
    return source.kind === 'fixed' ? source.value : '';
  }

  get defaultValueExpressionRightFixedValue(): unknown {
    const source = this.defaultValueExpressionRight;
    return source.kind === 'fixed' ? source.value : '';
  }

  get defaultValueExpressionLeftFieldId(): string {
    const source = this.defaultValueExpressionLeft;
    return source.kind === 'field' ? source.fieldId : '';
  }

  get defaultValueExpressionRightFieldId(): string {
    const source = this.defaultValueExpressionRight;
    return source.kind === 'field' ? source.fieldId : '';
  }

  get defaultValueExpressionLeftRelatedSourceFieldId(): string {
    const source = this.defaultValueExpressionLeft;
    return source.kind === 'relatedData' ? source.sourceFieldId : '';
  }

  get defaultValueExpressionRightRelatedSourceFieldId(): string {
    const source = this.defaultValueExpressionRight;
    return source.kind === 'relatedData' ? source.sourceFieldId : '';
  }

  get defaultValueExpressionLeftRelatedProperty(): string {
    const source = this.defaultValueExpressionLeft;
    return source.kind === 'relatedData' ? source.property : '';
  }

  get defaultValueExpressionRightRelatedProperty(): string {
    const source = this.defaultValueExpressionRight;
    return source.kind === 'relatedData' ? source.property : '';
  }

  onDefaultValueFieldChange(fieldId: string): void {
    this.overlayService.close();
    if (
      fieldId &&
      this._field &&
      wouldCreateCircularDependency(this._field.id, fieldId, this.schemaSignal())
    ) {
      this.toastr.warning('This field would create a circular dependency.');
      return;
    }
    this.patchDefaultValueSourceDraft({ kind: 'field', fieldId });
  }

  onDefaultValueRelatedSourceChange(sourceFieldId: string): void {
    this.overlayService.close();
    this.patchDefaultValueSourceDraft({
      kind: 'relatedData',
      sourceFieldId,
      property: '',
    });
    if (sourceFieldId) {
      this.loadRelatedProperties(sourceFieldId);
    }
  }

  onDefaultValueRelatedPropertyChange(property: string): void {
    this.overlayService.close();
    const current = this.defaultValueSource;
    const sourceFieldId =
      current.kind === 'relatedData' ? current.sourceFieldId : '';
    this.patchDefaultValueSourceDraft({
      kind: 'relatedData',
      sourceFieldId,
      property,
    });
  }

  onDefaultValueExpressionOpChange(op: ExpressionOp): void {
    this.overlayService.close();
    const current = this.defaultValueSource;
    if (current.kind !== 'expression') {
      return;
    }
    this.patchDefaultValueSourceDraft({ ...current, op });
  }

  onDefaultValueExpressionSideKindChange(
    side: 'left' | 'right',
    kind: ValueSourceKind,
  ): void {
    this.overlayService.close();
    if (kind === 'expression') {
      return;
    }
    const current = this.defaultValueSource;
    if (current.kind !== 'expression') {
      return;
    }
    const nextSide = createDefaultValueSource(kind);
    this.patchDefaultValueSourceDraft({
      ...current,
      left: side === 'left' ? nextSide : current.left,
      right: side === 'right' ? nextSide : current.right,
    });
  }

  onDefaultValueExpressionSideFieldChange(
    side: 'left' | 'right',
    fieldId: string,
  ): void {
    this.overlayService.close();
    if (
      fieldId &&
      this._field &&
      wouldCreateCircularDependency(this._field.id, fieldId, this.schemaSignal())
    ) {
      this.toastr.warning('This field would create a circular dependency.');
      return;
    }
    const current = this.defaultValueSource;
    if (current.kind !== 'expression') {
      return;
    }
    const nextSide: ValueSource = { kind: 'field', fieldId };
    this.patchDefaultValueSourceDraft({
      ...current,
      left: side === 'left' ? nextSide : current.left,
      right: side === 'right' ? nextSide : current.right,
    });
  }

  onDefaultValueExpressionSideFixedChange(
    side: 'left' | 'right',
    value: unknown,
  ): void {
    const current = this.defaultValueSource;
    if (current.kind !== 'expression') {
      return;
    }
    const nextSide: ValueSource = { kind: 'fixed', value };
    this.patchDefaultValueSourceDraft({
      ...current,
      left: side === 'left' ? nextSide : current.left,
      right: side === 'right' ? nextSide : current.right,
    });
  }

  onDefaultValueExpressionSideRelatedSourceChange(
    side: 'left' | 'right',
    sourceFieldId: string,
  ): void {
    this.overlayService.close();
    const current = this.defaultValueSource;
    if (current.kind !== 'expression') {
      return;
    }
    const nextSide: ValueSource = {
      kind: 'relatedData',
      sourceFieldId,
      property: '',
    };
    this.patchDefaultValueSourceDraft({
      ...current,
      left: side === 'left' ? nextSide : current.left,
      right: side === 'right' ? nextSide : current.right,
    });
    if (sourceFieldId) {
      this.loadRelatedProperties(sourceFieldId);
    }
  }

  onDefaultValueExpressionSideRelatedPropertyChange(
    side: 'left' | 'right',
    property: string,
  ): void {
    this.overlayService.close();
    const current = this.defaultValueSource;
    if (current.kind !== 'expression') {
      return;
    }
    const existing = side === 'left' ? current.left : current.right;
    const sourceFieldId =
      existing.kind === 'relatedData' ? existing.sourceFieldId : '';
    const nextSide: ValueSource = {
      kind: 'relatedData',
      sourceFieldId,
      property,
    };
    this.patchDefaultValueSourceDraft({
      ...current,
      left: side === 'left' ? nextSide : current.left,
      right: side === 'right' ? nextSide : current.right,
    });
  }

  get configuredDefaultValue(): unknown {
    return this.readConfiguredDefaultValue();
  }

  get configuredValueText(): string {
    const value = this.readConfiguredDefaultValue();
    if (value == null || value === '') {
      return '';
    }
    if (typeof value === 'object') {
      return '';
    }
    return String(value);
  }

  get staticValueOptions(): Array<{ label: string; value: string | number }> {
    const isStaticChoice =
      this.isCheckboxField ||
      this.isRadioField ||
      (this.isSelectField && this.optionsMode === 'static');

    if (isStaticChoice) {
      return normalizeStaticChoiceOptions(this._field?.options).map((option) => ({
        label: option.label,
        value: String(option.id ?? option.value),
      }));
    }

    return (this._field?.options || [])
      .map((option, index) => {
        if (typeof option === 'string' || typeof option === 'number') {
          return { label: String(option), value: option };
        }
        const normalized = normalizeFieldOption(option);
        if (!normalized) {
          return null;
        }
        return {
          label: normalized.label,
          value: normalized.value ?? index,
        };
      })
      .filter((option): option is { label: string; value: string | number } => !!option);
  }

  get configuredRangeFrom(): string {
    const range = normalizeRangeValue(this.readConfiguredDefaultValue());
    return range.from == null || range.from === '' ? '' : String(range.from);
  }

  get configuredRangeTo(): string {
    const range = normalizeRangeValue(this.readConfiguredDefaultValue());
    return range.to == null || range.to === '' ? '' : String(range.to);
  }

  get configuredMeasurementAmount(): string {
    if (!this._field || !isMeasurementFieldType(this._field.type)) {
      return '';
    }
    const current = normalizeMeasurementValue(
      this.readConfiguredDefaultValue(),
      this._field.type,
      {
        unitMode: normalizeMeasurementUnitMode(this._field.unitMode),
        unit: this._field.unit,
      },
    );
    return current.value == null ? '' : String(current.value);
  }

  onConfiguredDefaultValueChange(value: unknown): void {
    if (!this._field || !this.isFieldEditable || !this.supportsConfiguredValue) {
      return;
    }

    // Native <select> always yields strings — restore option typing when possible.
    let next: unknown = value ?? '';
    if (typeof next === 'string' && next !== '' && next !== this.currentUserDefaultToken) {
      const matched =
        this.staticValueOptions.find((option) => String(option.value) === next) ??
        this.configuredDynamicValueOptions.find((option) => String(option.value) === next);
      if (matched) {
        next = matched.value;
      }
    }

    this.writeConfiguredDefaultValue(next);
  }

  onConfiguredValueTextChange(value: string | number): void {
    if (!this._field || !this.isFieldEditable || !this.supportsConfiguredValue) {
      return;
    }
    this.writeConfiguredDefaultValue(value == null ? '' : value);
  }

  /** Time Picker default: store HH:mm (24h), same as Form Preview Time field. */
  onConfiguredTimeValueChange(value: string | null): void {
    if (!this._field || !this.isFieldEditable || !this.supportsConfiguredValue) {
      return;
    }
    this.writeConfiguredDefaultValue(normalizeTimeFieldValue(value) ?? '');
  }

  isConfiguredMultiValueSelected(optionValue: string | number): boolean {
    const current = this.readConfiguredDefaultValue();
    if (!Array.isArray(current)) {
      return String(current ?? '') === String(optionValue);
    }
    return current.some((item) => String(item) === String(optionValue));
  }

  toggleConfiguredMultiValue(optionValue: string | number, checked: boolean): void {
    if (!this._field || !this.isFieldEditable || !this.supportsConfiguredValue) {
      return;
    }

    const current = Array.isArray(this.readConfiguredDefaultValue())
      ? [...(this.readConfiguredDefaultValue() as unknown[])]
      : [];

    const next = checked
      ? current.some((item) => String(item) === String(optionValue))
        ? current
        : [...current, optionValue]
      : current.filter((item) => String(item) !== String(optionValue));

    this.writeConfiguredDefaultValue(next);
  }

  onConfiguredRangeSideChange(side: 'from' | 'to', raw: string | number): void {
    if (!this._field || !this.isFieldEditable || !this.isRangeField) {
      return;
    }

    const current = normalizeRangeValue(this.readConfiguredDefaultValue());
    let nextSide: string | number | null =
      raw === '' || raw == null ? null : raw;

    if (this.isNumberRange && typeof nextSide === 'string') {
      const parsed = Number(nextSide);
      nextSide = nextSide.trim() === '' || !Number.isFinite(parsed) ? null : parsed;
    }

    const next = {
      ...current,
      [side]: nextSide,
    };

    const nextDefault =
      (next.from == null || next.from === '') && (next.to == null || next.to === '')
        ? ''
        : next;

    this.writeConfiguredDefaultValue(nextDefault);
  }

  onConfiguredMeasurementAmountChange(raw: string | number): void {
    if (!this._field || !this.isFieldEditable || !isMeasurementFieldType(this._field.type)) {
      return;
    }

    const current = normalizeMeasurementValue(
      this.readConfiguredDefaultValue(),
      this._field.type,
      {
        unitMode: normalizeMeasurementUnitMode(this._field.unitMode),
        unit: this._field.unit,
      },
    );

    const text = String(raw ?? '').trim();
    const amount = text === '' ? null : Number(text);
    const unit =
      current.unit ??
      normalizeMeasurementUnitCode(this._field.type, this._field.unit) ??
      getDefaultUnitCode(this._field.type);

    const nextDefault =
      amount == null || !Number.isFinite(amount)
        ? ''
        : {
            value: amount,
            unit,
          };

    this.writeConfiguredDefaultValue(nextDefault);
  }

  /** Read static default from modal draft while open; otherwise from the field. */
  private readConfiguredDefaultValue(): unknown {
    if (this.valueModeModalOpen) {
      return this.valueModeDraftStaticValue;
    }
    return this._field?.defaultValue ?? '';
  }

  /**
   * Write static default into the modal draft while open (Apply commits later).
   * Outside the modal, keep the previous live-write path as a safety net.
   */
  private writeConfiguredDefaultValue(next: unknown): void {
    if (!this._field || !this.isFieldEditable || !this.supportsConfiguredValue) {
      return;
    }

    if (this.valueModeModalOpen) {
      if (this.configuredValuesEqual(this.valueModeDraftStaticValue, next)) {
        return;
      }
      this.valueModeDraftStaticValue = next;
      return;
    }

    if (this.configuredValuesEqual(this._field.defaultValue, next)) {
      return;
    }
    this._field.defaultValue = next;
    this.onChange();
  }

  private cloneConfiguredDefaultValue(value: unknown): unknown {
    if (Array.isArray(value)) {
      return [...value];
    }
    if (value && typeof value === 'object') {
      return { ...(value as Record<string, unknown>) };
    }
    return value ?? '';
  }

  private isConfiguredDefaultEmpty(value: unknown): boolean {
    if (value == null || value === '') {
      return true;
    }
    if (Array.isArray(value)) {
      return value.length === 0;
    }
    if (typeof value === 'object') {
      const record = value as Record<string, unknown>;
      if ('from' in record || 'to' in record) {
        return (
          (record['from'] == null || record['from'] === '') &&
          (record['to'] == null || record['to'] === '')
        );
      }
      if ('value' in record) {
        return record['value'] == null || record['value'] === '';
      }
    }
    return false;
  }

  /** Prevent Value ngModel echo writes from re-emitting identical configuration. */
  private configuredValuesEqual(left: unknown, right: unknown): boolean {
    if (Object.is(left, right)) {
      return true;
    }

    if (left == null || left === '' || right == null || right === '') {
      const leftEmpty = left == null || left === '';
      const rightEmpty = right == null || right === '';
      return leftEmpty && rightEmpty;
    }

    if (Array.isArray(left) || Array.isArray(right)) {
      if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
        return false;
      }
      return left.every((item, index) => String(item) === String(right[index]));
    }

    if (typeof left === 'object' || typeof right === 'object') {
      try {
        return JSON.stringify(left) === JSON.stringify(right);
      } catch {
        return false;
      }
    }

    return String(left) === String(right);
  }

  get rangeStepValue(): number {
    const step = Number(this._field?.rangeStep);
    return Number.isFinite(step) && step > 0 ? step : DEFAULT_RANGE_STEP;
  }

  get timeFormatValue(): RangeTimeFormat {
    if (this.isTimeField) {
      return normalizeTimeFieldFormat(this._field?.timeFormat);
    }
    return normalizeRangeTimeFormat(this._field?.timeFormat);
  }

  onRangeTypeChange(type: string): void {
    if (!this._field || !this.isFieldEditable || !this.isRangeField) {
      return;
    }

    resetRangeTypeSpecificConfig(this._field, normalizeRangeType(type));
    this.onChange();
  }

  onRangeMinChange(value: unknown): void {
    if (!this._field || !this.isFieldEditable || !this.isNumberRange) {
      return;
    }

    const bounds = sanitizeRangeBounds(value, this._field.rangeMax);
    if (bounds.swapped) {
      this.toastr.warning('Minimum value cannot be greater than Maximum value.');
    }
    this._field.rangeMin = bounds.rangeMin;
    this._field.rangeMax = bounds.rangeMax;
    this.onChange();
  }

  onRangeMaxChange(value: unknown): void {
    if (!this._field || !this.isFieldEditable || !this.isNumberRange) {
      return;
    }

    const bounds = sanitizeRangeBounds(this._field.rangeMin, value);
    if (bounds.swapped) {
      this.toastr.warning('Minimum value cannot be greater than Maximum value.');
    }
    this._field.rangeMin = bounds.rangeMin;
    this._field.rangeMax = bounds.rangeMax;
    this.onChange();
  }

  onRangeStepChange(value: unknown): void {
    if (!this._field || !this.isFieldEditable || !this.isNumberRange) {
      return;
    }

    const step = Number(value);
    if (!Number.isFinite(step) || step <= 0) {
      this.toastr.warning('Step must be a positive number.');
      this._field.rangeStep = DEFAULT_RANGE_STEP;
    } else {
      this._field.rangeStep = step;
    }
    this.onChange();
  }

  onRangeAllowDecimalChange(allow: boolean): void {
    if (!this._field || !this.isFieldEditable || !this.isNumberRange) {
      return;
    }

    this._field.allowDecimal = allow === true;
    this.onChange();
  }

  onRangePlaceholderFromChange(value: string): void {
    if (!this._field || !this.isFieldEditable || !this.isRangeField) {
      return;
    }

    this._field.rangePlaceholderFrom = value ?? '';
    this.onChange();
  }

  onRangePlaceholderToChange(value: string): void {
    if (!this._field || !this.isFieldEditable || !this.isRangeField) {
      return;
    }

    this._field.rangePlaceholderTo = value ?? '';
    this.onChange();
  }

  onRangeMinDateChange(value: string): void {
    if (!this._field || !this.isFieldEditable || !this.isDateRange) {
      return;
    }

    const bounds = sanitizeDateBounds(value || undefined, this._field.rangeMaxDate);
    if (bounds.swapped) {
      this.toastr.warning('Minimum date cannot be later than maximum date.');
    }
    this._field.rangeMinDate = bounds.rangeMinDate;
    this._field.rangeMaxDate = bounds.rangeMaxDate;
    this.onChange();
  }

  onRangeMaxDateChange(value: string): void {
    if (!this._field || !this.isFieldEditable || !this.isDateRange) {
      return;
    }

    const bounds = sanitizeDateBounds(this._field.rangeMinDate, value || undefined);
    if (bounds.swapped) {
      this.toastr.warning('Minimum date cannot be later than maximum date.');
    }
    this._field.rangeMinDate = bounds.rangeMinDate;
    this._field.rangeMaxDate = bounds.rangeMaxDate;
    this.onChange();
  }

  onDateMinDateChange(value: string): void {
    if (!this._field || !this.isFieldEditable || !this.isDateField) {
      return;
    }

    const bounds = sanitizeDateBounds(value || undefined, this._field.maxDate);
    if (bounds.swapped) {
      this.toastr.warning('Minimum date cannot be later than maximum date.');
    }
    this._field.minDate = bounds.rangeMinDate;
    this._field.maxDate = bounds.rangeMaxDate;
    this.onChange();
  }

  onDateMaxDateChange(value: string): void {
    if (!this._field || !this.isFieldEditable || !this.isDateField) {
      return;
    }

    const bounds = sanitizeDateBounds(this._field.minDate, value || undefined);
    if (bounds.swapped) {
      this.toastr.warning('Minimum date cannot be later than maximum date.');
    }
    this._field.minDate = bounds.rangeMinDate;
    this._field.maxDate = bounds.rangeMaxDate;
    this.onChange();
  }

  onTimeFormatChange(value: string): void {
    if (!this._field || !this.isFieldEditable || (!this.isTimeRange && !this.isTimeField)) {
      return;
    }

    this._field.timeFormat = this.isTimeField
      ? normalizeTimeFieldFormat(value)
      : normalizeRangeTimeFormat(value);
    this.onChange();
  }

  onMeasurementUnitModeChange(mode: MeasurementUnitMode | string): void {
    if (!this._field || !this.isFieldEditable || !this.isMeasurementField) {
      return;
    }

    this._field.unitMode = normalizeMeasurementUnitMode(mode);
    if (!this._field.unit && isMeasurementFieldType(this._field.type)) {
      this._field.unit = getDefaultUnitCode(this._field.type);
    }
    this.onChange();
  }

  onMeasurementUnitChange(code: string): void {
    if (!this._field || !this.isFieldEditable || !this.isMeasurementField) {
      return;
    }
    if (!isMeasurementFieldType(this._field.type)) {
      return;
    }

    this._field.unit =
      normalizeMeasurementUnitCode(this._field.type, code) ??
      getDefaultUnitCode(this._field.type);
    this.onChange();
  }

  onMeasurementMinValueChange(raw: string | number): void {
    if (!this._field || !this.isFieldEditable || !this.isMeasurementField) {
      return;
    }

    const numeric = typeof raw === 'number' ? raw : Number(String(raw).trim());
    let min = Number.isFinite(numeric) ? numeric : 0;
    const max =
      this._field.maxValue != null && Number.isFinite(Number(this._field.maxValue))
        ? Number(this._field.maxValue)
        : null;

    if (max != null && min > max) {
      this.toastr.warning('Minimum cannot be greater than maximum.');
      min = max;
    }

    this._field.minValue = min;
    this.onChange();
  }

  onMeasurementMaxValueChange(raw: string | number): void {
    if (!this._field || !this.isFieldEditable || !this.isMeasurementField) {
      return;
    }

    const trimmed = String(raw ?? '').trim();
    if (trimmed === '') {
      this._field.maxValue = undefined;
      this.onChange();
      return;
    }

    const numeric = typeof raw === 'number' ? raw : Number(trimmed);
    if (!Number.isFinite(numeric)) {
      this._field.maxValue = undefined;
      this.onChange();
      return;
    }

    let max = numeric;
    const min =
      this._field.minValue != null && Number.isFinite(Number(this._field.minValue))
        ? Number(this._field.minValue)
        : 0;

    if (max < min) {
      this.toastr.warning('Maximum cannot be less than minimum.');
      max = min;
    }

    this._field.maxValue = max;
    this.onChange();
  }

  readonly conditionOperators = CONDITION_OPERATORS.map(value => ({
    value,
    label: CONDITION_OPERATOR_LABELS[value],
  }));

  readonly valueSourceKinds = VALUE_SOURCE_KINDS.map(value => ({
    value,
    label: VALUE_SOURCE_KIND_LABELS[value],
  }));

  readonly expressionOps = EXPRESSION_OPS.map(value => ({
    value,
    label: EXPRESSION_OP_LABELS[value],
  }));

  selectOptionLabel(
    options: ReadonlyArray<{ label: string; value: string | number }>,
    value: unknown,
  ): string {
    const match =
      options.find(option => option.value === value) ??
      options.find(option => String(option.value) === String(value));
    return match?.label ?? '';
  }

  isSelectOptionSelected(optionValue: unknown, selectedValue: unknown): boolean {
    return (
      optionValue === selectedValue ||
      String(optionValue) === String(selectedValue)
    );
  }

  selectFieldLabel(fields: ReadonlyArray<FormField>, fieldId: string): string {
    const id = String(fieldId ?? '').trim();
    if (!id) {
      return '';
    }
    return fields.find(field => String(field.id) === id)?.label ?? '';
  }

  selectColumnLabel(
    columns: ReadonlyArray<ModuleColumnOption>,
    columnId: string,
  ): string {
    return columns.find(column => column.id === columnId)?.label ?? '';
  }

  get conditionActions(): Array<{ value: ConditionActionType; label: string }> {
    const actions = CONDITION_ACTIONS.map(value => ({
      value,
      label: CONDITION_ACTION_LABELS[value],
    }));

    if (!supportsSetValueFieldType(this._field?.type)) {
      return actions.filter(action => action.value !== 'setValue');
    }

    // Repeater + Set Value are incompatible in v1. Keep an existing Set Value
    // action visible so the user can remove it; block adding a new one.
    if (
      isRepeaterEnabled(this._field) &&
      !hasSetValueAction(this.conditionEditor)
    ) {
      return actions.filter(action => action.value !== 'setValue');
    }

    return actions;
  }

  /** Saved/editor Set Value that cannot run while Repeater is enabled. */
  get hasUnsupportedRepeaterSetValue(): boolean {
    return isRepeaterEnabled(this._field) && this.fieldHasAnySetValueAction();
  }

  private fieldHasAnySetValueAction(): boolean {
    if (!this._field) {
      return false;
    }
    if (hasSetValueAction(this.conditionEditor)) {
      return true;
    }
    return normalizeFieldConditionRules(this._field.condition).some((rule) =>
      hasSetValueAction(rule),
    );
  }

  get conditionEnabled(): boolean {
    return this.isAnyConditionRuleEnabled;
  }

  /** Per-rule ON/OFF — active editor wins for the selected row. */
  isConditionRuleEnabled(index: number): boolean {
    if (index === this.activeConditionRuleIndex) {
      return this.conditionEditor.enabled !== false;
    }
    return this.conditionRules[index]?.enabled !== false;
  }

  /**
   * Main footer toggle: ON when any individual rule on this field is ON
   * (same aggregate behavior as Automation).
   */
  get isAnyConditionRuleEnabled(): boolean {
    if (!this.conditionRules.length) {
      return this.conditionEditor.enabled !== false;
    }
    return this.conditionRules.some((_, index) =>
      this.isConditionRuleEnabled(index),
    );
  }

  get conditionActionLabel(): string {
    const types = getSelectedActionTypes(this.conditionEditor);
    return types
      .map(type => CONDITION_ACTION_LABELS[type] ?? type)
      .join(' + ');
  }

  get canSaveConditionLogic(): boolean {
    if (this.conditionModalPickTargetMode && !this.conditionModalTargetConfirmed) {
      return false;
    }
    return this.isFieldEditable;
  }

  conditionValidationMessage(
    field: ConditionRuleValidationIssue['field'],
  ): string {
    const active = this.activeConditionRuleIndex;
    return (
      this.conditionValidationIssues.find(
        (issue) => issue.ruleIndex === active && issue.field === field,
      )?.message ?? ''
    );
  }

  private buildConditionValidationContext(): {
    targetField: FormField | null;
    schema: FormField[];
  } {
    return {
      targetField: this._field ?? null,
      schema: this.schemaSignal(),
    };
  }

  private clearConditionValidation(): void {
    this.conditionValidationIssues = [];
  }

  private applyConditionValidationIssues(
    issues: ConditionRuleValidationIssue[],
  ): void {
    this.conditionValidationIssues = issues;
    const first = firstConditionValidationIssue(issues);
    if (!first) {
      return;
    }
    if (first.ruleIndex !== this.activeConditionRuleIndex) {
      this.selectConditionRule(first.ruleIndex);
    }
    const ruleLabel = this.conditionRuleLabel(first.ruleIndex);
    this.toastr.warning(`${ruleLabel}: ${first.message}`);
  }

  private validateConditionDraft(
    options?: { treatAllAsEnabled?: boolean },
  ): ConditionRuleValidationIssue[] {
    this.commitActiveConditionRule();
    const ctx = this.buildConditionValidationContext();
    const rules = options?.treatAllAsEnabled
      ? this.conditionRules.map((rule) => ({ ...rule, enabled: true }))
      : this.conditionRules;
    return validateConditionRules(rules, ctx);
  }

  /** Bound value for the persistent Add Logic target selector. */
  get conditionTargetSelectValue(): string {
    if (!this.conditionModalPickTargetMode || !this.conditionModalTargetConfirmed) {
      return '';
    }
    return this._field?.id ?? '';
  }

  /** WHEN/THEN stay visible in Add Logic, but stay inert until a target is chosen. */
  get conditionRuleControlsEnabled(): boolean {
    return (
      this.isFieldEditable &&
      (!this.conditionModalPickTargetMode || this.conditionModalTargetConfirmed)
    );
  }

  openConditionModal(options?: { pickTargetField?: boolean }): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    this.overlayService.close();

    // Snapshot saved config; modal edits stay in a local draft until Save.
    this.conditionModalBaseline =
      this._field.condition == null
        ? undefined
        : (JSON.parse(JSON.stringify(this._field.condition)) as FormField['condition']);
    this.loadConditionRulesFromField(this._field.condition);
    this.conditionModalIsDraft = true;
    this.clearConditionValidation();

    if (options?.pickTargetField) {
      // Add Logic: show persistent target selector; do not preselect a host field.
      this.conditionModalPickTargetMode = true;
      this.conditionModalTargetConfirmed = false;
    } else if (!this.conditionModalPickTargetMode) {
      // Field-level icon: target is already the current field.
      this.conditionModalTargetConfirmed = true;
    } else {
      // Add Logic after target switch / re-open: keep picker.
      this.conditionModalTargetConfirmed = true;
    }

    this.conditionModalOpen = true;
  }

  closeConditionModal(): void {
    this.discardConditionModalDraft();
    this.conditionModalOpen = false;
    this.conditionModalPickTargetMode = false;
    this.conditionModalTargetConfirmed = false;
    this.retainConditionModalOnFieldSwitch = false;
    this.closeConditionRuleMenu();
    this.closeAddConditionRuleModal();
    this.closeRenameConditionRuleModal();
  }

  private discardConditionModalDraft(): void {
    if (!this.conditionModalIsDraft) {
      this.clearConditionValidation();
      return;
    }
    // Restore local editor from the saved baseline (parent was never mutated).
    this.loadConditionRulesFromField(
      this.conditionModalBaseline ?? this._field?.condition,
    );
    this.conditionModalIsDraft = false;
    this.conditionModalBaseline = undefined;
    this.clearConditionValidation();
  }

  toggleConditionRuleMenu(index: number, event?: Event): void {
    event?.stopPropagation();
    if (!this.conditionRuleControlsEnabled) {
      return;
    }
    if (this.conditionRuleMenuIndex === index) {
      this.closeConditionRuleMenu();
      return;
    }
    const trigger = event?.currentTarget as HTMLElement | undefined;
    this.conditionRuleMenuIndex = index;
    this.conditionRuleMenuStyle = this.buildConditionRuleMenuStyle(trigger ?? null);
  }

  closeConditionRuleMenu(): void {
    this.conditionRuleMenuIndex = null;
    this.conditionRuleMenuStyle = null;
  }

  private buildConditionRuleMenuStyle(
    trigger: HTMLElement | null,
  ): Record<string, string> {
    const menuWidth = 160;
    const menuHeight = 84;
    const gap = 4;
    const edge = 8;

    if (!trigger) {
      return {
        top: `${edge}px`,
        left: `${edge}px`,
        width: `${menuWidth}px`,
      };
    }

    const rect = trigger.getBoundingClientRect();
    const openAbove = window.innerHeight - rect.bottom < menuHeight + gap;
    const top = openAbove
      ? Math.max(edge, rect.top - gap - menuHeight)
      : Math.min(rect.bottom + gap, window.innerHeight - menuHeight - edge);
    const left = Math.min(
      Math.max(edge, rect.right - menuWidth),
      window.innerWidth - menuWidth - edge,
    );

    return {
      top: `${top}px`,
      left: `${left}px`,
      width: `${menuWidth}px`,
    };
  }

  /**
   * Add Logic flow: user explicitly chose which field should change.
   * Selector stays visible so the target can be changed again.
   */
  onConditionTargetFieldPick(fieldId: string): void {
    this.overlayService.close();
    const nextId = (fieldId || '').trim();
    if (!nextId || !this.isFieldEditable) {
      return;
    }

    if (this._field?.id === nextId) {
      this.conditionModalTargetConfirmed = true;
      return;
    }

    this.conditionModalTargetConfirmed = true;
    this.retainConditionModalOnFieldSwitch = true;
    this.conditionTargetFieldChange.emit(nextId);
  }

  /** Schema fields available as Conditional Logic targets (Add Logic picker). */
  get conditionTargetFields(): FormField[] {
    return this.schemaSignal();
  }

  fieldHasConfiguredCondition(fieldId: string): boolean {
    const field = this.schemaSignal().find((item) => item.id === fieldId);
    if (!field) {
      return false;
    }
    return fieldHasConfiguredConditionRules(field.condition ?? null);
  }

  get conditionRuleCount(): number {
    return this.conditionRules.length;
  }

  conditionRuleLabel(index: number): string {
    const rule = this.conditionRules[index];
    const named = String(rule?.name ?? '').trim();
    return named || defaultConditionRuleName(index);
  }

  selectConditionRule(index: number): void {
    this.closeConditionRuleMenu();
    if (index < 0 || index >= this.conditionRules.length || index === this.activeConditionRuleIndex) {
      return;
    }
    this.commitActiveConditionRule();
    this.activeConditionRuleIndex = index;
    this.conditionEditor = JSON.parse(
      JSON.stringify(this.conditionRules[index]),
    ) as FieldConditionalLogic;
    this.ensureConditionSourceIsValid(false);
    if (hasSetValueAction(this.conditionEditor)) {
      this.prefetchSetValueRelatedProperties();
    }
  }

  /** Open the Rule Name dialog; rule is created only after confirm. */
  openAddConditionRuleModal(): void {
    if (!this._field || !this.isFieldEditable || !this.conditionRuleControlsEnabled) {
      return;
    }
    this.closeConditionRuleMenu();
    this.addConditionRuleNameDraft = defaultConditionRuleName(this.conditionRules.length);
    this.addConditionRuleModalOpen = true;
  }

  closeAddConditionRuleModal(): void {
    this.addConditionRuleModalOpen = false;
    this.addConditionRuleNameDraft = '';
  }

  confirmAddConditionRule(): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    const fallback = defaultConditionRuleName(this.conditionRules.length);
    const name = this.addConditionRuleNameDraft.trim() || fallback;

    this.commitActiveConditionRule();
    const next = createEmptyConditionalLogic({ enabled: true, name });
    this.conditionRules = [...this.conditionRules, next];
    this.activeConditionRuleIndex = this.conditionRules.length - 1;
    this.conditionEditor = JSON.parse(JSON.stringify(next)) as FieldConditionalLogic;
    this.clearConditionValidation();
    this.closeAddConditionRuleModal();
    this.syncConditionDraftOrPersist();
  }

  /** Duplicate a rule from the three-dot menu (defaults to the active rule). */
  duplicateConditionRule(index?: number | null, event?: Event): void {
    event?.stopPropagation();
    if (!this._field || !this.isFieldEditable || !this.conditionRuleControlsEnabled) {
      return;
    }

    this.closeConditionRuleMenu();
    this.commitActiveConditionRule();

    const sourceIndex =
      typeof index === 'number' && index >= 0 && index < this.conditionRules.length
        ? index
        : this.activeConditionRuleIndex;
    const source =
      this.conditionRules[sourceIndex] ?? this.conditionEditor;
    const clone = JSON.parse(JSON.stringify(source)) as FieldConditionalLogic;
    clone.name = defaultConditionRuleName(this.conditionRules.length);
    clone.enabled = true;

    this.conditionRules = [...this.conditionRules, clone];
    this.activeConditionRuleIndex = this.conditionRules.length - 1;
    this.conditionEditor = JSON.parse(JSON.stringify(clone)) as FieldConditionalLogic;
    this.clearConditionValidation();
    this.syncConditionDraftOrPersist();
  }

  openRenameConditionRuleModal(index: number, event?: Event): void {
    event?.stopPropagation();
    if (!this._field || !this.isFieldEditable || !this.conditionRuleControlsEnabled) {
      return;
    }
    if (index < 0 || index >= this.conditionRules.length) {
      return;
    }
    this.closeConditionRuleMenu();
    this.renameConditionRuleIndex = index;
    this.renameConditionRuleNameDraft = this.conditionRuleLabel(index);
    this.renameConditionRuleModalOpen = true;
  }

  closeRenameConditionRuleModal(): void {
    this.renameConditionRuleModalOpen = false;
    this.renameConditionRuleIndex = -1;
    this.renameConditionRuleNameDraft = '';
  }

  confirmRenameConditionRule(): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    const index = this.renameConditionRuleIndex;
    if (index < 0 || index >= this.conditionRules.length) {
      this.closeRenameConditionRuleModal();
      return;
    }

    const fallback = defaultConditionRuleName(index);
    const name = this.renameConditionRuleNameDraft.trim() || fallback;

    this.commitActiveConditionRule();
    const next = [...this.conditionRules];
    next[index] = { ...next[index], name };
    this.conditionRules = next;

    if (index === this.activeConditionRuleIndex) {
      this.conditionEditor = {
        ...this.conditionEditor,
        name,
      };
    }

    this.clearConditionValidation();
    this.closeRenameConditionRuleModal();
    this.syncConditionDraftOrPersist();
  }

  removeConditionRule(index: number): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }
    this.closeConditionRuleMenu();
    if (this.conditionRules.length <= 1) {
      // Deleting the only rule leaves an empty OFF placeholder — never an empty ON rule.
      this.conditionRules = [
        createEmptyConditionalLogic({
          name: defaultConditionRuleName(0),
          enabled: false,
        }),
      ];
      this.activeConditionRuleIndex = 0;
      this.conditionEditor = JSON.parse(
        JSON.stringify(this.conditionRules[0]),
      ) as FieldConditionalLogic;
      this.clearConditionValidation();
      this.syncConditionDraftOrPersist();
      return;
    }

    this.commitActiveConditionRule();
    const next = this.conditionRules.filter((_, i) => i !== index);
    const nextIndex = Math.min(
      index > this.activeConditionRuleIndex
        ? this.activeConditionRuleIndex
        : Math.max(0, this.activeConditionRuleIndex - 1),
      next.length - 1,
    );
    this.conditionRules = next;
    this.activeConditionRuleIndex = nextIndex;
    this.conditionEditor = JSON.parse(
      JSON.stringify(next[nextIndex]),
    ) as FieldConditionalLogic;
    this.clearConditionValidation();
    this.syncConditionDraftOrPersist();
  }

  saveConditionModal(): void {
    if (!this.canSaveConditionLogic) {
      return;
    }

    const issues = this.validateConditionDraft();
    if (issues.length) {
      this.applyConditionValidationIssues(issues);
      return;
    }

    this.clearConditionValidation();
    this.commitActiveConditionRule();
    if (this._field) {
      this._field.condition = this.serializeActiveConditionRules();
    }
    this.conditionModalIsDraft = false;
    this.conditionModalBaseline = undefined;
    this.onChange();
    this.conditionModalOpen = false;
    this.conditionModalPickTargetMode = false;
    this.conditionModalTargetConfirmed = false;
    this.closeConditionRuleMenu();
    this.closeAddConditionRuleModal();
    this.closeRenameConditionRuleModal();
  }

  /**
   * Sidebar toggle: flip only the targeted rule's enabled flag.
   * Enabling an incomplete rule is blocked; disabling is always allowed.
   */
  onConditionRuleEnabledChange(
    index: number,
    enabled: boolean,
    event?: Event,
  ): void {
    event?.stopPropagation();
    if (
      !this._field ||
      !this.isFieldEditable ||
      !this.conditionRuleControlsEnabled ||
      index < 0 ||
      index >= this.conditionRules.length
    ) {
      return;
    }

    this.commitActiveConditionRule();

    if (enabled) {
      const rule = this.conditionRules[index];
      const issues = validateConditionRule(
        rule,
        index,
        this.buildConditionValidationContext(),
        { requireComplete: true },
      );
      if (issues.length) {
        this.applyConditionValidationIssues(issues);
        return;
      }
    }

    const next = this.conditionRules.map((rule, ruleIndex) =>
      ruleIndex === index ? { ...rule, enabled } : rule,
    );
    this.conditionRules = next;

    if (index === this.activeConditionRuleIndex) {
      this.conditionEditor = {
        ...this.conditionEditor,
        enabled,
      };
    }

    this.clearConditionValidation();
    if (enabled && index === this.activeConditionRuleIndex && hasSetValueAction(this.conditionEditor)) {
      this.prefetchSetValueRelatedProperties();
    }
    this.syncConditionDraftOrPersist();
  }

  private commitActiveConditionRule(): void {
    if (!this.conditionRules.length) {
      this.conditionRules = [this.conditionEditor];
      this.activeConditionRuleIndex = 0;
      return;
    }
    const index = Math.min(
      Math.max(this.activeConditionRuleIndex, 0),
      this.conditionRules.length - 1,
    );
    const next = [...this.conditionRules];
    next[index] = JSON.parse(JSON.stringify(this.conditionEditor)) as FieldConditionalLogic;
    this.conditionRules = next;
    this.activeConditionRuleIndex = index;
  }

  private serializeActiveConditionRules(): ReturnType<typeof serializeFieldConditionRules> {
    this.commitActiveConditionRule();
    return serializeFieldConditionRules(this.conditionRules);
  }

  /**
   * Reload rules from persisted field.condition.
   * When the Conditional Logic modal is open on the same field, preserve the
   * active rule index — parent rebinds after every WHEN/THEN onChange and must
   * not snap the editor back to Rule 1.
   */
  private loadConditionRulesFromField(
    condition: FormField['condition'],
    options?: { preserveActiveRule?: boolean },
  ): void {
    const rules = normalizeFieldConditionRules(condition);
    this.conditionRules = rules.length
      ? rules.map(rule => JSON.parse(JSON.stringify(rule)) as FieldConditionalLogic)
      : [createEmptyConditionalLogic()];

    let nextIndex = 0;
    if (options?.preserveActiveRule) {
      nextIndex = Math.min(
        Math.max(this.activeConditionRuleIndex, 0),
        this.conditionRules.length - 1,
      );
    }
    this.activeConditionRuleIndex = nextIndex;
    this.conditionEditor = JSON.parse(
      JSON.stringify(this.conditionRules[nextIndex]),
    ) as FieldConditionalLogic;
  }

  get conditionSourceFieldId(): string {
    return getPrimaryPredicate(this.conditionEditor).fieldId;
  }

  get conditionOperator(): ConditionOperator {
    return getPrimaryPredicate(this.conditionEditor).operator;
  }

  get conditionCompareValue(): unknown {
    return getPrimaryPredicate(this.conditionEditor).value ?? '';
  }

  get conditionAction(): ConditionActionType {
    return getPrimaryActionType(this.conditionEditor);
  }

  isConditionActionSelected(type: ConditionActionType): boolean {
    return hasConditionActionType(this.conditionEditor, type);
  }

  get conditionNeedsValue(): boolean {
    return operatorRequiresValue(this.conditionOperator);
  }

  get validConditionSourceFields(): FormField[] {
    if (!this._field) {
      return [];
    }

    return getValidConditionalSourceFields(this.schemaSignal(), this._field.id);
  }

  get conditionSourceField(): FormField | null {
    const sourceId = String(this.conditionSourceFieldId ?? '').trim();
    if (!sourceId) {
      return null;
    }

    return this.schemaSignal().find(field => String(field.id) === sourceId) ?? null;
  }

  get conditionSourceOptions(): Array<{ label: string; value: string | number }> {
    const source = this.conditionSourceField;
    if (!source?.options?.length) {
      return [];
    }

    // Static select / radio / checkbox: predicate.value = stable option id.
    const useStaticChoiceIds =
      source.type === 'checkbox' ||
      source.type === 'radio' ||
      (source.type === 'select' && source.optionSource?.type !== 'dynamic');

    if (useStaticChoiceIds) {
      return normalizeStaticChoiceOptions(source.options).map((option) => ({
        label: option.label,
        value: String(option.id ?? option.value),
      }));
    }

    return source.options
      .map((option, index) => {
        if (typeof option === 'string' || typeof option === 'number') {
          return { label: String(option), value: option };
        }

        const normalized = normalizeFieldOption(option);
        if (!normalized) {
          return null;
        }

        return {
          label: normalized.label,
          value: normalized.value ?? index,
        };
      })
      .filter((option): option is { label: string; value: string | number } => !!option);
  }

  get conditionSourceHasOptions(): boolean {
    const type = this.conditionSourceField?.type;
    return (
      (type === 'select' || type === 'radio' || type === 'checkbox') &&
      this.conditionSourceOptions.length > 0
    );
  }

  /**
   * Main "Conditional logic is on" toggle.
   * OFF turns all rules OFF. ON requires every rule to be complete first.
   */
  onConditionEnabledChange(enabled: boolean): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    this.commitActiveConditionRule();

    if (enabled) {
      const issues = this.validateConditionDraft({ treatAllAsEnabled: true });
      if (issues.length) {
        this.applyConditionValidationIssues(issues);
        return;
      }
    }

    this.conditionRules = this.conditionRules.map((rule) => ({
      ...rule,
      enabled,
    }));
    this.conditionEditor = {
      ...this.conditionEditor,
      enabled,
      when: this.conditionEditor.when ?? createEmptyConditionalLogic().when,
      actions: this.conditionEditor.actions?.length
        ? this.conditionEditor.actions
        : [{ type: 'show' }],
    };
    this.clearConditionValidation();
    this.persistConditionEditor();
    if (enabled && hasSetValueAction(this.conditionEditor)) {
      this.prefetchSetValueRelatedProperties();
    }
    this.syncConditionDraftOrPersist();
  }

  onConditionSourceChange(fieldId: string): void {
    this.overlayService.close();
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    if (
      fieldId &&
      wouldCreateCircularDependency(this._field.id, fieldId, this.schemaSignal())
    ) {
      this.toastr.warning('This source field would create a circular dependency.');
      return;
    }

    const sourceField = this.schemaSignal().find((item) => item.id === fieldId) ?? null;
    const allowed = getOperatorsForConditionSourceField(sourceField);
    const currentOperator = getPrimaryPredicate(this.conditionEditor).operator;
    const nextOperator = allowed.includes(currentOperator)
      ? currentOperator
      : (allowed[0] ?? 'equals');

    this.conditionEditor = setPrimaryPredicate(this.conditionEditor, {
      fieldId,
      operator: nextOperator,
      // Always clear — previous field's value must not leak into the new source.
      value: '',
    });
    this.clearConditionValidation();
    this.persistConditionEditor();
    this.syncConditionDraftOrPersist();
  }

  onConditionOperatorChange(operator: ConditionOperator): void {
    this.overlayService.close();
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    const sourceField = this.conditionSourceField;
    const allowed = getOperatorsForConditionSourceField(sourceField);
    if (sourceField && !allowed.includes(operator)) {
      this.toastr.warning('Choose an operator that is valid for this field type.');
      return;
    }

    const previousValue = getPrimaryPredicate(this.conditionEditor).value ?? '';
    const needsValue = operatorRequiresValue(operator);
    let nextValue: unknown = '';
    if (needsValue) {
      // Keep previous value only when it remains valid for the current source.
      const options = this.conditionSourceOptions;
      if (!options.length) {
        nextValue = previousValue;
      } else if (
        options.some((option) => String(option.value) === String(previousValue))
      ) {
        nextValue = previousValue;
      } else {
        nextValue = '';
      }
    }

    this.conditionEditor = setPrimaryPredicate(this.conditionEditor, {
      operator,
      value: nextValue,
    });
    this.clearConditionValidation();
    this.persistConditionEditor();
    this.syncConditionDraftOrPersist();
  }

  onConditionValueChange(value: unknown): void {
    this.overlayService.close();
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    this.conditionEditor = setPrimaryPredicate(this.conditionEditor, { value });
    this.clearConditionValidation();
    this.persistConditionEditor();
    this.syncConditionDraftOrPersist();
  }

  onConditionActionChange(type: ConditionActionType): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    if (type === 'setValue' && !supportsSetValueFieldType(this._field.type)) {
      this.toastr.warning('Set Value is not available for this field type.');
      return;
    }

    const wasSelected = this.isConditionActionSelected(type);
    if (
      type === 'setValue' &&
      !wasSelected &&
      isRepeaterEnabled(this._field)
    ) {
      this.toastr.warning(
        'Set Value is not supported while Repeater is enabled. Remove the repeater configuration first, or use Regular Form parent-level show/hide/require actions instead.',
      );
      return;
    }

    if (
      wasSelected &&
      getSelectedActionTypes(this.conditionEditor).length <= 1
    ) {
      return;
    }

    // toggleConditionAction removes any mutually exclusive opposite (Show/Hide, etc.).
    this.conditionEditor = toggleConditionAction(this.conditionEditor, type);
    this.clearConditionValidation();
    this.persistConditionEditor();

    if (hasSetValueAction(this.conditionEditor)) {
      this.prefetchSetValueRelatedProperties();
    }

    this.syncConditionDraftOrPersist();
  }

  get conditionUsesSetValue(): boolean {
    return hasSetValueAction(this.conditionEditor);
  }

  get setValueSource(): ValueSource {
    return (
      getPrimarySetValueSource(this.conditionEditor) ??
      createDefaultValueSource('relatedData')
    );
  }

  get setValueSourceKind(): ValueSourceKind {
    return this.setValueSource.kind;
  }

  get setValueFixedValue(): unknown {
    const source = this.setValueSource;
    return source.kind === 'fixed' ? (source.value ?? '') : '';
  }

  /** Fixed Set Value for Time targets — normalized HH:mm or null for the picker. */
  get setValueFixedTimeValue(): string | null {
    const raw = this.setValueFixedValue;
    return normalizeTimeFieldValue(raw);
  }

  get setValueFieldId(): string {
    const source = this.setValueSource;
    return source.kind === 'field' ? source.fieldId : '';
  }

  get setValueRelatedSourceFieldId(): string {
    const source = this.setValueSource;
    return source.kind === 'relatedData' ? source.sourceFieldId : '';
  }

  get setValueRelatedProperty(): string {
    const source = this.setValueSource;
    return source.kind === 'relatedData' ? source.property : '';
  }

  get setValueExpressionOp(): ExpressionOp {
    const source = this.setValueSource;
    return source.kind === 'expression' ? source.op : 'multiply';
  }

  get setValueExpressionLeft(): ValueSource {
    const source = this.setValueSource;
    return source.kind === 'expression'
      ? source.left
      : createDefaultValueSource('relatedData');
  }

  get setValueExpressionRight(): ValueSource {
    const source = this.setValueSource;
    return source.kind === 'expression'
      ? source.right
      : createDefaultValueSource('field');
  }

  get setValueExpressionLeftKind(): ValueSourceKind {
    return this.setValueExpressionLeft.kind;
  }

  get setValueExpressionRightKind(): ValueSourceKind {
    return this.setValueExpressionRight.kind;
  }

  get setValueExpressionLeftFixedValue(): unknown {
    const source = this.setValueExpressionLeft;
    return source.kind === 'fixed' ? (source.value ?? '') : '';
  }

  get setValueExpressionRightFixedValue(): unknown {
    const source = this.setValueExpressionRight;
    return source.kind === 'fixed' ? (source.value ?? '') : '';
  }

  get setValueExpressionLeftFieldId(): string {
    const source = this.setValueExpressionLeft;
    return source.kind === 'field' ? source.fieldId : '';
  }

  get setValueExpressionRightFieldId(): string {
    const source = this.setValueExpressionRight;
    return source.kind === 'field' ? source.fieldId : '';
  }

  get setValueExpressionLeftRelatedSourceFieldId(): string {
    const source = this.setValueExpressionLeft;
    return source.kind === 'relatedData' ? source.sourceFieldId : '';
  }

  get setValueExpressionRightRelatedSourceFieldId(): string {
    const source = this.setValueExpressionRight;
    return source.kind === 'relatedData' ? source.sourceFieldId : '';
  }

  get setValueExpressionLeftRelatedProperty(): string {
    const source = this.setValueExpressionLeft;
    return source.kind === 'relatedData' ? source.property : '';
  }

  get setValueExpressionRightRelatedProperty(): string {
    const source = this.setValueExpressionRight;
    return source.kind === 'relatedData' ? source.property : '';
  }

  get dynamicConditionSourceFields(): FormField[] {
    return this.schemaSignal().filter(field => {
      if (field.id === this._field?.id || field.type !== 'select') {
        return false;
      }
      const source = normalizeOptionSource(field.optionSource);
      return source?.type === 'dynamic' && !!source.endpoint;
    });
  }

  get setValueFormFields(): FormField[] {
    if (!this._field) {
      return [];
    }

    return this.schemaSignal().filter(field => {
      if (field.id === this._field.id) {
        return false;
      }
      if (!isCompatibleSetValueSourceField(this._field, field)) {
        return false;
      }
      if (
        wouldCreateCircularDependency(this._field.id, field.id, this.schemaSignal())
      ) {
        return false;
      }
      return true;
    });
  }

  /**
   * Direct Form Field sources for Dynamic Default Value only.
   * Excludes dynamic record selects for text/email targets (use Related Data instead).
   */
  get defaultValueFormFields(): FormField[] {
    if (!this._field) {
      return [];
    }

    return this.schemaSignal().filter((field) => {
      if (field.id === this._field!.id) {
        return false;
      }
      if (!isCompatibleDynamicDefaultSourceField(this._field, field)) {
        return false;
      }
      if (
        wouldCreateCircularDependency(
          this._field!.id,
          field.id,
          this.schemaSignal(),
        )
      ) {
        return false;
      }
      return true;
    });
  }

  relatedPropertiesFor(sourceFieldId: string | null | undefined): ModuleColumnOption[] {
    if (!sourceFieldId) {
      return [];
    }
    const columns = this.relatedPropertyCache.get(sourceFieldId) ?? [];
    const records = this.relatedRecordsCache.get(sourceFieldId) ?? [];
    const targetKind = resolveSetValueFieldKind(this._field);
    return filterRelatedPropertiesForTargetKind(columns, records, targetKind);
  }

  /** Related Data properties filtered for Dynamic Default Value targets. */
  defaultValueRelatedProperties(
    sourceFieldId: string | null | undefined,
  ): ModuleColumnOption[] {
    if (!sourceFieldId || !this._field) {
      return [];
    }
    const columns = this.relatedPropertyCache.get(sourceFieldId) ?? [];
    const records = this.relatedRecordsCache.get(sourceFieldId) ?? [];
    return filterRelatedPropertiesForDynamicDefault(
      columns,
      records,
      this._field,
    ) as ModuleColumnOption[];
  }

  isRelatedPropertiesLoading(sourceFieldId: string | null | undefined): boolean {
    return !!sourceFieldId && this.relatedPropertyLoading.has(sourceFieldId);
  }

  onSetValueSourceKindChange(kind: ValueSourceKind): void {
    this.overlayService.close();
    if (!this._field || !this.isFieldEditable || !this.conditionUsesSetValue) {
      return;
    }

    if (kind === this.setValueSourceKind) {
      return;
    }

    this.patchSetValueSource(createDefaultValueSource(kind));
  }

  onSetValueFixedValueChange(value: unknown): void {
    if (!this._field || !this.isFieldEditable || !this.conditionUsesSetValue) {
      return;
    }

    const next =
      this.isTimeField ? (normalizeTimeFieldValue(value) ?? '') : value;
    this.patchSetValueSource({ kind: 'fixed', value: next });
  }

  onSetValueFieldChange(fieldId: string): void {
    this.overlayService.close();
    if (!this._field || !this.isFieldEditable || !this.conditionUsesSetValue) {
      return;
    }

    if (
      fieldId &&
      wouldCreateCircularDependency(this._field.id, fieldId, this.schemaSignal())
    ) {
      this.toastr.warning('This field would create a circular dependency.');
      return;
    }

    this.patchSetValueSource({ kind: 'field', fieldId });
  }

  onSetValueRelatedSourceChange(sourceFieldId: string): void {
    this.overlayService.close();
    if (!this._field || !this.isFieldEditable || !this.conditionUsesSetValue) {
      return;
    }

    this.patchSetValueSource({
      kind: 'relatedData',
      sourceFieldId,
      property: '',
    });

    if (sourceFieldId) {
      this.loadRelatedProperties(sourceFieldId);
    }
  }

  onSetValueRelatedPropertyChange(property: string): void {
    this.overlayService.close();
    if (!this._field || !this.isFieldEditable || !this.conditionUsesSetValue) {
      return;
    }

    const current = this.setValueSource;
    const sourceFieldId =
      current.kind === 'relatedData' ? current.sourceFieldId : '';

    this.patchSetValueSource({
      kind: 'relatedData',
      sourceFieldId,
      property,
    });
  }

  onSetValueExpressionOpChange(op: ExpressionOp): void {
    this.overlayService.close();
    if (!this._field || !this.isFieldEditable || !this.conditionUsesSetValue) {
      return;
    }

    const current = this.setValueSource;
    if (current.kind !== 'expression') {
      return;
    }

    this.patchSetValueSource({
      ...current,
      op,
    });
  }

  onSetValueExpressionSideKindChange(
    side: 'left' | 'right',
    kind: ValueSourceKind,
  ): void {
    this.overlayService.close();
    if (!this._field || !this.isFieldEditable || !this.conditionUsesSetValue) {
      return;
    }

    if (kind === 'expression') {
      return;
    }

    const current = this.setValueSource;
    if (current.kind !== 'expression') {
      return;
    }

    const nextSide = createDefaultValueSource(kind);
    this.patchSetValueSource({
      ...current,
      left: side === 'left' ? nextSide : current.left,
      right: side === 'right' ? nextSide : current.right,
    });
  }

  onSetValueExpressionSideFieldChange(side: 'left' | 'right', fieldId: string): void {
    this.overlayService.close();
    if (!this._field || !this.isFieldEditable || !this.conditionUsesSetValue) {
      return;
    }

    if (
      fieldId &&
      wouldCreateCircularDependency(this._field.id, fieldId, this.schemaSignal())
    ) {
      this.toastr.warning('This field would create a circular dependency.');
      return;
    }

    const current = this.setValueSource;
    if (current.kind !== 'expression') {
      return;
    }

    const nextSide: ValueSource = { kind: 'field', fieldId };
    this.patchSetValueSource({
      ...current,
      left: side === 'left' ? nextSide : current.left,
      right: side === 'right' ? nextSide : current.right,
    });
  }

  onSetValueExpressionSideFixedChange(side: 'left' | 'right', value: unknown): void {
    if (!this._field || !this.isFieldEditable || !this.conditionUsesSetValue) {
      return;
    }

    const current = this.setValueSource;
    if (current.kind !== 'expression') {
      return;
    }

    const nextSide: ValueSource = { kind: 'fixed', value };
    this.patchSetValueSource({
      ...current,
      left: side === 'left' ? nextSide : current.left,
      right: side === 'right' ? nextSide : current.right,
    });
  }

  onSetValueExpressionSideRelatedSourceChange(
    side: 'left' | 'right',
    sourceFieldId: string,
  ): void {
    this.overlayService.close();
    if (!this._field || !this.isFieldEditable || !this.conditionUsesSetValue) {
      return;
    }

    const current = this.setValueSource;
    if (current.kind !== 'expression') {
      return;
    }

    const nextSide: ValueSource = {
      kind: 'relatedData',
      sourceFieldId,
      property: '',
    };
    this.patchSetValueSource({
      ...current,
      left: side === 'left' ? nextSide : current.left,
      right: side === 'right' ? nextSide : current.right,
    });

    if (sourceFieldId) {
      this.loadRelatedProperties(sourceFieldId);
    }
  }

  onSetValueExpressionSideRelatedPropertyChange(
    side: 'left' | 'right',
    property: string,
  ): void {
    this.overlayService.close();
    if (!this._field || !this.isFieldEditable || !this.conditionUsesSetValue) {
      return;
    }

    const current = this.setValueSource;
    if (current.kind !== 'expression') {
      return;
    }

    const existing = side === 'left' ? current.left : current.right;
    const sourceFieldId =
      existing.kind === 'relatedData' ? existing.sourceFieldId : '';

    const nextSide: ValueSource = {
      kind: 'relatedData',
      sourceFieldId,
      property,
    };
    this.patchSetValueSource({
      ...current,
      left: side === 'left' ? nextSide : current.left,
      right: side === 'right' ? nextSide : current.right,
    });
  }

  operandSourceKinds(
    _side: 'left' | 'right',
  ): Array<{ value: ValueSourceKind; label: string }> {
    return this.valueSourceKinds.filter(option => option.value !== 'expression');
  }

  private patchSetValueSource(source: ValueSource): void {
    if (!this._field) {
      return;
    }

    const nextSource = normalizeValueSource(source);
    const currentSource = getPrimarySetValueSource(this.conditionEditor);
    if (
      currentSource &&
      JSON.stringify(currentSource) === JSON.stringify(nextSource)
    ) {
      return;
    }

    this.conditionEditor = setPrimarySetValueSource(this.conditionEditor, nextSource);
    this.clearConditionValidation();
    this.persistConditionEditor();
    this.syncConditionDraftOrPersist();
  }

  private prefetchSetValueRelatedProperties(): void {
    const source = getPrimarySetValueSource(this.conditionEditor);
    if (!source) {
      return;
    }

    for (const fieldId of collectValueSourceFieldIds(source)) {
      const field = this.schemaSignal().find(item => item.id === fieldId);
      if (!field) {
        continue;
      }
      const optionSource = normalizeOptionSource(field.optionSource);
      if (optionSource?.type === 'dynamic' && optionSource.endpoint) {
        this.loadRelatedProperties(fieldId);
      }
    }

    // Also prefetch explicit relatedData endpoints from expression sides.
    const visit = (value: ValueSource | null | undefined): void => {
      if (!value) {
        return;
      }
      if (value.kind === 'relatedData' && value.sourceFieldId) {
        this.loadRelatedProperties(value.sourceFieldId);
      }
      if (value.kind === 'expression') {
        visit(value.left);
        visit(value.right);
      }
    };
    visit(source);
  }

  private loadRelatedProperties(sourceFieldId: string): void {
    if (!sourceFieldId) {
      return;
    }
    if (
      this.relatedPropertyCache.has(sourceFieldId) ||
      this.relatedPropertyLoading.has(sourceFieldId)
    ) {
      return;
    }

    const field = this.schemaSignal().find(item => item.id === sourceFieldId);
    if (!field) {
      return;
    }

    const optionSource = normalizeOptionSource(field.optionSource);
    const endpoint = optionSource?.endpoint?.trim() || '';
    if (!endpoint) {
      this.relatedPropertyCache.set(sourceFieldId, []);
      return;
    }

    // States/Cities: never pull full catalogs for Related Data either.
    // Countries still go through getModuleData (cache-backed, no extra HTTP).
    if (resolveBuilderLocationKind(endpoint) === 'states'
      || resolveBuilderLocationKind(endpoint) === 'cities') {
      this.relatedPropertyCache.set(sourceFieldId, []);
      this.relatedRecordsCache.set(sourceFieldId, []);
      return;
    }

    this.relatedPropertyLoading.add(sourceFieldId);
    this.dynamicModuleOptionsService.getModuleData(endpoint).subscribe({
      next: data => {
        this.relatedPropertyLoading.delete(sourceFieldId);
        this.relatedPropertyCache.set(sourceFieldId, data.columns || []);
        this.relatedRecordsCache.set(sourceFieldId, data.records || []);
        this.relatedPropertyLabelsVersion.update((version) => version + 1);
      },
      error: () => {
        this.relatedPropertyLoading.delete(sourceFieldId);
        this.relatedPropertyCache.set(sourceFieldId, []);
        this.relatedRecordsCache.set(sourceFieldId, []);
        this.relatedPropertyLabelsVersion.update((version) => version + 1);
      },
    });
  }

  get dynamicOptionsCount(): number {
    return this.optionsMode === 'dynamic' ? this._field?.options?.length ?? 0 : 0;
  }

  /** Select Options UI — hidden for Countries/States/Cities location modules. */
  get showDynamicSelectOptions(): boolean {
    return (
      this.optionsMode === 'dynamic' &&
      !!this.selectedModuleSlug &&
      !isDynamicSelectOptionsHiddenForModule(this.selectedModuleSlug)
    );
  }

  get filteredAvailableDynamicOptions(): FieldOption[] {
    const query = this.dynamicOptionsSearchQuery.trim().toLowerCase();
    if (!query) {
      return this.availableDynamicOptions;
    }

    return this.availableDynamicOptions.filter(option =>
      String(option.label ?? '')
        .toLowerCase()
        .includes(query),
    );
  }

  /** Value picker: prefer selected dynamic options; fall back to loaded module options. */
  get configuredDynamicValueOptions(): FieldOption[] {
    const selected = (this._field?.options || [])
      .map((option, index) => {
        if (typeof option === 'string' || typeof option === 'number') {
          const match = this.availableDynamicOptions.find(
            (item) => String(item.value) === String(option),
          );
          return {
            label: match?.label ?? String(option),
            value: match?.value ?? option,
          } as FieldOption;
        }
        const normalized = normalizeFieldOption(option);
        if (!normalized) {
          return null;
        }
        return {
          label: normalized.label,
          value: normalized.value ?? index,
        } as FieldOption;
      })
      .filter((option): option is FieldOption => !!option);

    if (selected.length) {
      return selected;
    }

    return this.availableDynamicOptions;
  }

  onDynamicOptionsSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.dynamicOptionsSearchQuery = input.value ?? '';
  }

  setOptionsMode(mode: SelectOptionsMode): void {
    if (!this.isFieldEditable) {
      return;
    }

    this.optionsMode = mode;
    this.overlayService.close();

    if (mode === 'dynamic') {
      this.selectedModuleSlug = '';
      this.selectedDisplayColumn = DYNAMIC_SELECT_LABEL_KEY;
      this.moduleRecords = [];
      this.moduleColumns = [];
      this.availableDynamicOptions = [];
      this.dynamicOptionsSearchQuery = '';
      this._field.options = [];
      this._field.optionSource = undefined;
      this.ensureModulesLoaded();
      return;
    }

    this.onChange();
  }

  onModuleChange(moduleSlug: string): void {
    if (!this.isFieldEditable) {
      return;
    }

    if (!moduleSlug) {
      this.selectedModuleSlug = '';
      this.selectedDisplayColumn = DYNAMIC_SELECT_LABEL_KEY;
      this.moduleRecords = [];
      this.moduleColumns = [];
      this.availableDynamicOptions = [];
      this.dynamicOptionsSearchQuery = '';
      this._field.options = [];
      this._field.optionSource = undefined;
      this.onChange();
      return;
    }

    if (this.isModuleSlugDisabled(moduleSlug)) {
      return;
    }

    this.selectedModuleSlug = moduleSlug;
    this.selectedDisplayColumn = DYNAMIC_SELECT_LABEL_KEY;
    this.moduleRecords = [];
    this.moduleColumns = [];
    this.availableDynamicOptions = [];
    this.dynamicOptionsSearchQuery = '';
    // Changing module must not retain previous module's selected options.
    this._field.options = [];
    this._field.optionSource = this.buildDynamicOptionSource();

    // Location modules only support Single — reset Multi if switching from Items/etc.
    if (isMultiSelectionTypeHiddenForModule(moduleSlug)) {
      this._field.selectionType = 'single';
    }

    this.loadModuleData(moduleSlug, {
      preserveSelection: false,
      emitUpdate: true,
    });
  }

  isModuleOptionDisabled(module: FormModuleListItem): boolean {
    return this.isModuleSlugDisabled(this.getModuleSlug(module));
  }

  private isModuleSlugDisabled(moduleSlug: string): boolean {
    if (
      this.enforceUniqueDynamicModules &&
      isUniqueDynamicModuleOptionDisabled(
        moduleSlug,
        this.schemaSignal(),
        this.selectedFieldIdSignal() ?? undefined
      )
    ) {
      return true;
    }

    const kind = resolveBuilderLocationKind(moduleSlug);

    if (kind !== 'states' && kind !== 'cities') {
      return false;
    }

    return !this.hasCountryField();
  }

  isDynamicOptionSelected(option: FieldOption): boolean {
    const selected = this._field?.options || [];
    return selected.some(
      (item) => String(this.readOptionValue(item)) === String(option.value),
    );
  }

  /** Select All reflects the currently visible (filtered) option list. */
  get isSelectAllChecked(): boolean {
    const targets = this.filteredAvailableDynamicOptions;
    return (
      targets.length > 0 &&
      targets.every((option) => this.isDynamicOptionSelected(option))
    );
  }

  get isSelectAllIndeterminate(): boolean {
    const targets = this.filteredAvailableDynamicOptions;
    if (!targets.length) {
      return false;
    }

    const selectedCount = targets.filter((option) =>
      this.isDynamicOptionSelected(option),
    ).length;

    return selectedCount > 0 && selectedCount < targets.length;
  }

  toggleSelectAllDynamicOptions(): void {
    if (
      !this._field ||
      !this.isFieldEditable ||
      !this.selectedModuleSlug ||
      isDynamicSelectOptionsHiddenForModule(this.selectedModuleSlug)
    ) {
      return;
    }

    const targets = this.filteredAvailableDynamicOptions;
    if (!targets.length) {
      return;
    }

    const current = [...(this._field.options || [])];
    const allTargetsSelected = targets.every((option) =>
      this.isDynamicOptionSelected(option),
    );

    if (allTargetsSelected) {
      // Deselect only currently visible options; keep hidden selections.
      const removeValues = new Set(targets.map((option) => String(option.value)));
      this._field.options = current.filter(
        (item) => !removeValues.has(String(this.readOptionValue(item))),
      );
    } else {
      // Select all visible options without clearing previously selected hidden ones.
      for (const option of targets) {
        const exists = current.some(
          (item) => String(this.readOptionValue(item)) === String(option.value),
        );
        if (!exists) {
          current.push({
            id: typeof option.value === 'number' ? option.value : undefined,
            label: option.label,
            value: option.value,
          });
        }
      }
      this._field.options = current;
    }

    this._field.optionSource = this.buildDynamicOptionSource();
    this.skipFieldReinitialize = true;
    this.onChange();
  }

  toggleDynamicOption(option: FieldOption): void {
    if (
      !this._field ||
      !this.isFieldEditable ||
      !this.selectedModuleSlug ||
      isDynamicSelectOptionsHiddenForModule(this.selectedModuleSlug)
    ) {
      return;
    }

    const current = [...(this._field.options || [])];
    const existingIndex = current.findIndex(
      (item) => String(this.readOptionValue(item)) === String(option.value),
    );

    if (existingIndex >= 0) {
      current.splice(existingIndex, 1);
    } else {
      current.push({
        id: typeof option.value === 'number' ? option.value : undefined,
        label: option.label,
        value: option.value,
      });
    }

    this._field.options = current;
    this._field.optionSource = this.buildDynamicOptionSource();
    this.skipFieldReinitialize = true;
    this.onChange();
  }

  getSelectedDynamicOptionsLabel(): string {
    const count = this.dynamicOptionsCount;
    if (!this.selectedModuleSlug) {
      return 'Select a module first';
    }
    if (this.recordsLoading) {
      return 'Loading options...';
    }
    if (!this.availableDynamicOptions.length) {
      return 'No records found';
    }
    if (count === 0) {
      return 'Select options';
    }
    if (count === 1) {
      const first = this._field?.options?.[0];
      return this.resolveDynamicOptionLabel(first) || '1 option selected';
    }
    return `${count} options selected`;
  }

  /** Expand icon for Dynamic Options subset management (any list length). */
  get canExpandDynamicOptions(): boolean {
    return (
      this.showDynamicSelectOptions &&
      this.isFieldEditable &&
      !this.recordsLoading &&
      this.availableDynamicOptions.length > 0
    );
  }

  get filteredExpandDynamicOptions(): FieldOption[] {
    const query = this.dynamicOptionsExpandSearchQuery.trim().toLowerCase();
    if (!query) {
      return this.availableDynamicOptions;
    }

    return this.availableDynamicOptions.filter((option) =>
      String(option.label ?? '')
        .toLowerCase()
        .includes(query),
    );
  }

  get draftDynamicOptionsCount(): number {
    return this.draftSelectedDynamicOptions.length;
  }

  /** Apply requires at least one selected option in the expand modal. */
  get canApplyDynamicOptionsExpand(): boolean {
    return this.draftSelectedDynamicOptions.length > 0;
  }

  get showDynamicOptionsExpandEmptyError(): boolean {
    return (
      this.dynamicOptionsExpandOpen &&
      this.draftSelectedDynamicOptions.length === 0
    );
  }

  get isDraftSelectAllChecked(): boolean {
    const targets = this.filteredExpandDynamicOptions;
    return (
      targets.length > 0 &&
      targets.every((option) => this.isDraftDynamicOptionSelected(option))
    );
  }

  get isDraftSelectAllIndeterminate(): boolean {
    const targets = this.filteredExpandDynamicOptions;
    if (!targets.length) {
      return false;
    }

    const selectedCount = targets.filter((option) =>
      this.isDraftDynamicOptionSelected(option),
    ).length;

    return selectedCount > 0 && selectedCount < targets.length;
  }

  openDynamicOptionsExpand(event?: MouseEvent): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (!this.canExpandDynamicOptions || this.dynamicOptionsExpandOpen) {
      return;
    }

    const template = this.dynamicOptionsExpandTpl;
    if (!template) {
      return;
    }

    this.overlayService.close();
    this.draftSelectedDynamicOptions = this.cloneDynamicFieldOptions(
      this._field?.options,
    );
    this.dynamicOptionsExpandSearchQuery = '';
    this.dynamicOptionsExpandOpen = true;

    this.dynamicOptionsExpandOverlayRef = this.overlay.create({
      hasBackdrop: false,
      scrollStrategy: this.overlay.scrollStrategies.block(),
      positionStrategy: this.overlay.position().global().top('0').left('0'),
      width: '100vw',
      height: '100vh',
      panelClass: 'dynamic-options-expand-overlay-pane',
    });

    this.dynamicOptionsExpandOverlaySubs.unsubscribe();
    this.dynamicOptionsExpandOverlaySubs = new Subscription();
    this.dynamicOptionsExpandOverlaySubs.add(
      this.dynamicOptionsExpandOverlayRef.keydownEvents().subscribe((keydown) => {
        if (keydown.key === 'Escape') {
          this.closeDynamicOptionsExpand();
        }
      }),
    );

    this.dynamicOptionsExpandOverlayRef.attach(
      new TemplatePortal(template, this.viewContainerRef),
    );
  }

  closeDynamicOptionsExpand(): void {
    this.dynamicOptionsExpandOverlaySubs.unsubscribe();
    this.dynamicOptionsExpandOverlaySubs = new Subscription();
    this.dynamicOptionsExpandOverlayRef?.dispose();
    this.dynamicOptionsExpandOverlayRef = null;
    this.dynamicOptionsExpandOpen = false;
    this.dynamicOptionsExpandSearchQuery = '';
    this.draftSelectedDynamicOptions = [];
  }

  applyDynamicOptionsExpand(): void {
    if (!this._field || !this.canExpandDynamicOptions) {
      this.closeDynamicOptionsExpand();
      return;
    }

    if (!this.canApplyDynamicOptionsExpand) {
      return;
    }

    this._field.options = this.draftSelectedDynamicOptions.map((option) => ({
      id: typeof option.value === 'number' ? option.value : undefined,
      label: option.label,
      value: option.value,
    }));
    this._field.optionSource = this.buildDynamicOptionSource();
    this.skipFieldReinitialize = true;
    this.onChange();
    this.closeDynamicOptionsExpand();
  }

  onDynamicOptionsExpandSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.dynamicOptionsExpandSearchQuery = input.value ?? '';
  }

  isDraftDynamicOptionSelected(option: FieldOption): boolean {
    return this.draftSelectedDynamicOptions.some(
      (item) => String(item.value) === String(option.value),
    );
  }

  toggleDraftDynamicOption(option: FieldOption): void {
    if (!this.isFieldEditable) {
      return;
    }

    const current = [...this.draftSelectedDynamicOptions];
    const existingIndex = current.findIndex(
      (item) => String(item.value) === String(option.value),
    );

    if (existingIndex >= 0) {
      current.splice(existingIndex, 1);
    } else {
      current.push({
        id: typeof option.value === 'number' ? option.value : undefined,
        label: option.label,
        value: option.value,
      });
    }

    this.draftSelectedDynamicOptions = current;
  }

  toggleDraftSelectAllDynamicOptions(): void {
    if (!this.isFieldEditable) {
      return;
    }

    const targets = this.filteredExpandDynamicOptions;
    if (!targets.length) {
      return;
    }

    const current = [...this.draftSelectedDynamicOptions];
    const allTargetsSelected = targets.every((option) =>
      this.isDraftDynamicOptionSelected(option),
    );

    if (allTargetsSelected) {
      const removeValues = new Set(targets.map((option) => String(option.value)));
      this.draftSelectedDynamicOptions = current.filter(
        (item) => !removeValues.has(String(item.value)),
      );
      return;
    }

    for (const option of targets) {
      const exists = current.some(
        (item) => String(item.value) === String(option.value),
      );
      if (!exists) {
        current.push({
          id: typeof option.value === 'number' ? option.value : undefined,
          label: option.label,
          value: option.value,
        });
      }
    }
    this.draftSelectedDynamicOptions = current;
  }

  private cloneDynamicFieldOptions(
    options: FormField['options'] | undefined,
  ): FieldOption[] {
    const next: FieldOption[] = [];

    for (const item of options || []) {
      if (typeof item === 'string' || typeof item === 'number') {
        const match = this.availableDynamicOptions.find(
          (option) => String(option.value) === String(item),
        );
        next.push(
          match
            ? {
                id: typeof match.value === 'number' ? match.value : undefined,
                label: match.label,
                value: match.value,
              }
            : { label: String(item), value: item },
        );
        continue;
      }

      const normalized = normalizeFieldOption(item);
      if (!normalized || normalized.value == null || normalized.value === '') {
        continue;
      }

      const match = this.availableDynamicOptions.find(
        (option) => String(option.value) === String(normalized.value),
      );
      next.push({
        id: typeof (match?.value ?? normalized.value) === 'number'
          ? Number(match?.value ?? normalized.value)
          : undefined,
        label: match?.label ?? normalized.label,
        value: match?.value ?? normalized.value,
      });
    }

    return next;
  }

  private readOptionValue(option: string | number | FieldOption): string | number | null {
    if (typeof option === 'string' || typeof option === 'number') {
      return option;
    }
    return normalizeFieldOption(option)?.value ?? null;
  }

  /** Resolve a saved dynamic option valueKey id to its display label. */
  private resolveDynamicOptionLabel(
    option: string | number | FieldOption | undefined,
  ): string {
    if (option == null) {
      return '';
    }

    const value = this.readOptionValue(option);
    if (value != null && value !== '') {
      const match = this.availableDynamicOptions.find(
        (item) => String(item.value) === String(value),
      );
      if (match?.label) {
        return match.label;
      }
    }

    if (typeof option === 'string') {
      return option;
    }

    if (typeof option === 'number') {
      return String(option);
    }

    return normalizeFieldOption(option)?.label ?? '';
  }

  onMaxRatingChange(value: number): void {
    if (!this.isFieldEditable || !this._field) return;
    this._field.maxRating = value;
    this.onChange();
  }

  getModuleSlug(form: FormModuleListItem): string {
    return this.dynamicModuleOptionsService.getModuleSlug(form);
  }

  getModuleLabel(form: FormModuleListItem): string {
    return this.dynamicModuleOptionsService.getModuleLabel(form);
  }

  getModuleLabelBySlug(moduleSlug: string): string {
    const module = this.availableModules.find(
      item => this.getModuleSlug(item) === moduleSlug
    );

    return module ? this.getModuleLabel(module) : moduleSlug;
  }

  /** Stable static options for the editor (select / radio / checkbox). */
  getStaticChoiceOptions(): Array<{ id: string; label: string }> {
    return normalizeStaticChoiceOptions(this._field?.options).map((option) => ({
      id: String(option.id ?? option.value),
      label: option.label,
    }));
  }

  /** @deprecated Prefer getStaticChoiceOptions — label list for legacy callers. */
  getStaticOptionLabels(): string[] {
    return this.getStaticChoiceOptions().map((option) => option.label);
  }

  updateStaticOptionLabel(index: number, value: string): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    const options = this.getStaticChoiceOptions();
    if (index < 0 || index >= options.length) {
      return;
    }

    // Rename preserves the existing option id.
    options[index] = {
      ...options[index],
      label: value,
    };
    this.applyStaticChoiceOptions(options);
  }

  addStaticOption(): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    const options = this.getStaticChoiceOptions();
    options.push({
      id: createOptionId(),
      label: `Option ${options.length + 1}`,
    });
    this.applyStaticChoiceOptions(options);
  }

  /**
   * Static options (Dropdown / Checkbox / Radio) must keep at least one row.
   * Hide delete when only one option remains.
   */
  get canRemoveStaticOption(): boolean {
    return this.getStaticChoiceOptions().length > 1;
  }

  removeStaticOption(index: number): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    const options = this.getStaticChoiceOptions();
    if (index < 0 || index >= options.length || options.length <= 1) {
      return;
    }

    // Drop the option entirely — its id must never be reused.
    options.splice(index, 1);
    this.applyStaticChoiceOptions(options);
  }

  private applyStaticChoiceOptions(
    options: Array<{ id: string; label: string }>,
  ): void {
    if (!this._field || !this.isFieldEditable) {
      return;
    }

    this._field.options = normalizeStaticChoiceOptions(
      options
        .map((option) => ({
          id: option.id,
          label: option.label.trim(),
        }))
        .filter((option) => option.label.length > 0),
    );
    this._field.optionSource = undefined;
    this.onChange();
  }

  onDuplicateClick(): void {
    if (!this.isFieldEditable) {
      return;
    }

    this.duplicate.emit();
  }

  isDeleteModalOpen = false;

  get deleteModalTitle(): string {
    return this.fieldUsedInLogicRules ? 'Delete Field & Rules' : 'Remove Field';
  }

  get deleteModalMessage(): string {
    if (this.fieldUsedInLogicRules) {
      return 'This field is used in one or more logic rules. Deleting this field will also remove the related logic rules.';
    }
    return 'Remove this field from the form?';
  }

  get deleteConfirmText(): string {
    return this.fieldUsedInLogicRules ? 'Delete Field & Rules' : 'Remove';
  }

  onDeleteClick(): void {
    if (!this.isFieldEditable) {
      return;
    }

    const blockReason = getLocationFieldDeleteBlockReason(
      this._field,
      this.schemaSignal()
    );

    if (blockReason) {
      this.toastr.warning(blockReason);
      return;
    }

    this.isDeleteModalOpen = true;
  }

  onDeleteConfirm(): void {
    const blockReason = getLocationFieldDeleteBlockReason(
      this._field,
      this.schemaSignal()
    );

    if (blockReason) {
      this.isDeleteModalOpen = false;
      this.toastr.warning(blockReason);
      return;
    }

    this.isDeleteModalOpen = false;
    this.delete.emit();
  }

  onDeleteModalClose(): void {
    this.isDeleteModalOpen = false;
  }

  private assignField(value: FormField): void {
    // Capture before replacing `_field` — same-field parent echoes must keep
    // the open modal's active rule (e.g. Rule 2) instead of resetting to 0.
    const preserveActiveRule =
      this.conditionModalOpen && !!this._field?.id && this._field.id === value.id;

    // Switching fields must not keep another field's repeater modal draft.
    if (this.repeaterModalOpen && this._field?.id && this._field.id !== value.id) {
      this.closeRepeaterModal();
    }

    this._field = {
      ...value,
      defaultValue:
        value.defaultValue !== undefined && value.defaultValue !== null
          ? value.defaultValue
          : '',
      defaultValueSource: cloneDefaultValueSource(value.defaultValueSource),
      repeaterConfig: cloneRepeaterConfig(value.repeaterConfig),
      width: value.width ?? 12,
      validations: value.validations || {},
      condition: serializeConditionalLogic(value.condition),
      options: [...(value.options || [])],
      optionSource: value.optionSource ? { ...value.optionSource } : undefined,
      ...(value.type === 'image'
        ? (() => {
            const imageConfig = sanitizeImageFieldConfig(
              value as FormField & Record<string, unknown>,
            );
            return {
              referenceImages: cloneImageFiles(imageConfig.referenceImages),
              multiple: imageConfig.multiple,
              minFiles: imageConfig.minFiles,
              maxFiles: imageConfig.maxFiles,
            };
          })()
        : {
            referenceImages: undefined,
            multiple: undefined,
            minFiles: undefined,
            maxFiles: undefined,
          }),
      selectionType:
        value.type === 'select'
          ? this.resolveSelectSelectionType(value)
          : undefined,
      isShow: value.isShow !== false,
      isReadonly: value.isReadonly === true,
      allowDecimal:
        value.type === 'number' ||
        (value.type === 'range' && normalizeRangeType(value.rangeType) === 'number') ||
        isMeasurementFieldType(value.type)
          ? isMeasurementFieldType(value.type)
            ? true
            : value.allowDecimal === true
          : undefined,
      characterLimit: fieldSupportsCharacterLimit(value.type)
        ? resolveCharacterLimit(value.type, value.characterLimit)
        : undefined,
      rangeType: value.type === 'range' ? normalizeRangeType(value.rangeType) : undefined,
      rangeMin: value.rangeMin,
      rangeMax: value.rangeMax,
      rangeStep:
        value.type === 'range' && normalizeRangeType(value.rangeType) === 'number'
          ? (Number(value.rangeStep) > 0 ? Number(value.rangeStep) : DEFAULT_RANGE_STEP)
          : undefined,
      rangeMinDate: value.rangeMinDate,
      rangeMaxDate: value.rangeMaxDate,
      minDate: value.type === 'date' ? value.minDate : undefined,
      maxDate: value.type === 'date' ? value.maxDate : undefined,
      rangePlaceholderFrom:
        value.type === 'range'
          ? (typeof value.rangePlaceholderFrom === 'string'
              ? value.rangePlaceholderFrom
              : DEFAULT_RANGE_PLACEHOLDER_FROM)
          : undefined,
      rangePlaceholderTo:
        value.type === 'range'
          ? (typeof value.rangePlaceholderTo === 'string'
              ? value.rangePlaceholderTo
              : DEFAULT_RANGE_PLACEHOLDER_TO)
          : undefined,
      timeFormat:
        value.type === 'time'
          ? normalizeTimeFieldFormat(value.timeFormat)
          : value.type === 'range' && normalizeRangeType(value.rangeType) === 'time'
            ? normalizeRangeTimeFormat(value.timeFormat)
            : undefined,
      unitMode: isMeasurementFieldType(value.type)
        ? normalizeMeasurementUnitMode(value.unitMode)
        : undefined,
      unit: isMeasurementFieldType(value.type)
        ? normalizeMeasurementUnitCode(value.type, value.unit) ??
          getDefaultUnitCode(value.type)
        : undefined,
      minValue: isMeasurementFieldType(value.type)
        ? (() => {
            const min = Number(value.minValue);
            return Number.isFinite(min) ? min : 0;
          })()
        : undefined,
      maxValue: isMeasurementFieldType(value.type)
        ? (() => {
            const max = Number(value.maxValue);
            return Number.isFinite(max) ? max : undefined;
          })()
        : undefined,
    };

    this.placeholderManuallyEdited = !this.isAutoGeneratedPlaceholder(this._field);
    this.loadConditionRulesFromField(value.condition, { preserveActiveRule });
    this.ensureConditionSourceIsValid(false);
    if (hasSetValueAction(this.conditionEditor)) {
      this.prefetchSetValueRelatedProperties();
    }
    // Prefetch Related Data column labels so the Dynamic Default summary can
    // show human-readable property names instead of raw fld_… keys.
    const defaultSource = normalizeDefaultValueSource(this._field.defaultValueSource);
    if (defaultSource) {
      this.prefetchDefaultValueRelatedProperties(defaultSource);
    }
  }

  private persistConditionEditor(): void {
    if (!this._field) {
      return;
    }
    this.commitActiveConditionRule();
    if (this.conditionModalIsDraft) {
      // Draft mode: keep changes local until Save.
      return;
    }
    this._field.condition = this.serializeActiveConditionRules();
  }

  /**
   * After a draft edit: either keep local-only, or persist + emit when not drafting.
   */
  private syncConditionDraftOrPersist(): void {
    this.commitActiveConditionRule();
    if (this.conditionModalIsDraft || !this._field) {
      return;
    }
    this._field.condition = this.serializeActiveConditionRules();
    this.onChange();
  }

  private ensureConditionSourceIsValid(emit: boolean): void {
    if (!this._field) {
      return;
    }

    const sourceId = String(getPrimaryPredicate(this.conditionEditor).fieldId ?? '').trim();
    if (!sourceId) {
      return;
    }

    const schema = this.schemaSignal();
    // Schema not hydrated yet — never wipe a saved WHEN source during load/churn.
    if (!schema.length) {
      return;
    }

    // Keep saved sources that still exist on the form. Circular filtering belongs to
    // new picks (`onConditionSourceChange`), not load-time restoration.
    const existsInSchema = schema.some(field => String(field.id) === sourceId);
    if (existsInSchema) {
      return;
    }

    this.conditionEditor = {
      ...setPrimaryPredicate(this.conditionEditor, { fieldId: '', value: '' }),
      enabled: false,
    };

    // Avoid rewriting `_field.condition` during assignField / schema hydration.
    if (emit) {
      this.persistConditionEditor();
      this.onChange();
    }
  }

  private initializeSelectOptionsState(
    field: FormField,
    preservedModuleSlug = '',
  ): void {
    const dynamicConfig = this.readDynamicConfig(field);

    this.optionsMode = this.resolveOptionsMode(field);

    if (preservedModuleSlug) {
      this.selectedModuleSlug = preservedModuleSlug;
      this.selectedDisplayColumn =
        dynamicConfig?.displayColumn || DYNAMIC_SELECT_LABEL_KEY;
    } else if (dynamicConfig) {
      this.selectedModuleSlug = dynamicConfig.moduleSlug;
      this.selectedDisplayColumn =
        dynamicConfig.displayColumn || DYNAMIC_SELECT_LABEL_KEY;
    } else {
      this.selectedModuleSlug = '';
      this.selectedDisplayColumn = DYNAMIC_SELECT_LABEL_KEY;
    }

    this.dynamicOptionsSearchQuery = '';
    this.restoreModuleDataFromCache();

    // Drop stale baked Country/State/City catalogs from older schemas.
    if (getFieldLocationKind(this._field) != null && this._field.options?.length) {
      this._field.options = [];
      this.skipFieldReinitialize = true;
      this.onChange();
    }

    if (
      this.optionsMode === 'dynamic' &&
      isMultiSelectionTypeHiddenForModule(this.selectedModuleSlug) &&
      this._field.selectionType === 'multi'
    ) {
      this._field.selectionType = 'single';
    }

    if (this.optionsMode === 'dynamic') {
      this.ensureModulesLoaded(() => {
        if (this.selectedModuleSlug) {
          this.loadModuleData(this.selectedModuleSlug, {
            preserveSelection: true,
            emitUpdate: false,
          });
        }
      });
      return;
    }

    this.availableDynamicOptions = [];

    if (field.type === 'select') {
      const normalized = normalizeStaticSelectFieldOptions(this._field.options);
      if (!this.selectOptionsSemanticallyEqual(this._field.options, normalized)) {
        this._field.options = normalized;
      }
    }
  }

  private restoreModuleDataFromCache(): void {
    if (!this.selectedModuleSlug) {
      this.moduleRecords = [];
      this.moduleColumns = [];
      this.availableDynamicOptions = [];
      return;
    }

    const cached = this.moduleDataBySlug.get(this.selectedModuleSlug);

    if (cached) {
      this.applyModuleDataToLocalState(cached);
      return;
    }

    this.moduleRecords = [];
    this.moduleColumns = [];
    this.availableDynamicOptions = [];
  }

  private applyModuleDataToLocalState(data: ModuleDataCache): void {
    this.moduleRecords = data.records;
    this.moduleColumns = data.columns;
    this.selectedDisplayColumn =
      data.displayLabelKey || DYNAMIC_SELECT_LABEL_KEY;
    this.availableDynamicOptions =
      this.dynamicModuleOptionsService.buildOptionsFromRecords(
        data.records,
        this.selectedDisplayColumn,
        this.resolveDynamicValueKey(),
      );
  }

  /** Configured option value property from optionSource.response.valueKey. */
  private resolveDynamicValueKey(): string {
    const configured = String(
      this._field?.optionSource?.response?.valueKey ?? '',
    ).trim();
    return configured || 'id';
  }

  private resolveOptionsMode(field: FormField): SelectOptionsMode {
    return field.optionSource?.type === 'dynamic' ? 'dynamic' : 'static';
  }

  private ensureModulesLoaded(onLoaded?: () => void): void {
    if (this.modulesLoaded) {
      onLoaded?.();
      return;
    }

    if (onLoaded) {
      this.modulesLoadCallbacks.push(onLoaded);
    }

    if (this.modulesLoadPending) {
      return;
    }

    this.modulesLoadPending = true;
    this.modulesLoading = true;
    this.modulesError = null;
    this.beginApiLoading();

    this.dynamicModuleOptionsService
      .getAvailableModules(this.activeModuleName)
      .subscribe({
        next: modules => {
          this.availableModules = modules;
          this.modulesLoaded = true;
          this.modulesLoading = false;
          this.modulesLoadPending = false;
          this.endApiLoading();
          this.flushModulesLoadCallbacks();
        },
        error: () => {
          this.availableModules = [];
          this.modulesLoaded = false;
          this.modulesLoading = false;
          this.modulesLoadPending = false;
          this.modulesError = 'Failed to load form modules.';
          this.endApiLoading();
          this.flushModulesLoadCallbacks();
        },
      });
  }

  private flushModulesLoadCallbacks(): void {
    const callbacks = [...this.modulesLoadCallbacks];
    this.modulesLoadCallbacks = [];
    callbacks.forEach(callback => callback());
  }

  private loadModuleData(
    moduleSlug: string,
    options: LoadModuleDataOptions = {}
  ): void {
    const { preserveSelection = false, emitUpdate = true } = options;

    // Location modules: configuration-only in Form Builder (no catalog fetch/bake).
    if (resolveBuilderLocationKind(moduleSlug) != null) {
      this.applyLocationModuleConfigOnly(moduleSlug, emitUpdate);
      return;
    }

    const cached = this.moduleDataBySlug.get(moduleSlug);

    if (cached) {
      this.recordsLoading = false;
      this.applyLoadedModuleData(cached, preserveSelection, emitUpdate);
      return;
    }

    if (this.loadingModuleSlug === moduleSlug) {
      return;
    }

    this.loadingModuleSlug = moduleSlug;
    this.recordsLoading = true;
    this.beginApiLoading();

    this.dynamicModuleOptionsService.getModuleData(moduleSlug).subscribe({
      next: moduleData => {
        this.recordsLoading = false;
        this.loadingModuleSlug = null;
        this.endApiLoading();
        this.moduleDataBySlug.set(moduleSlug, moduleData);
        this.applyLoadedModuleData(moduleData, preserveSelection, emitUpdate);
      },
      error: () => {
        this.recordsLoading = false;
        this.loadingModuleSlug = null;
        this.endApiLoading();
        this.availableDynamicOptions = [];
      },
    });
  }

  /**
   * Countries / States / Cities: keep optionSource metadata, never load or bake
   * full catalogs. Runtime forms resolve options via LocationCacheService.
   */
  private applyLocationModuleConfigOnly(
    moduleSlug: string,
    emitUpdate: boolean
  ): void {
    this.recordsLoading = false;
    this.loadingModuleSlug = null;
    this.moduleRecords = [];
    this.moduleColumns = [];
    this.availableDynamicOptions = [];
    this.selectedDisplayColumn = DYNAMIC_SELECT_LABEL_KEY;

    if (!this._field) {
      return;
    }

    this.selectedModuleSlug = moduleSlug;
    this._field.optionSource = this.buildDynamicOptionSource();
    this._field.options = [];
    if (isMultiSelectionTypeHiddenForModule(moduleSlug)) {
      this._field.selectionType = 'single';
    }

    if (emitUpdate) {
      this.skipFieldReinitialize = true;
      this.onChange();
    }
  }

  private beginApiLoading(): void {
    this.apiLoadingCount += 1;

    if (this.apiLoadingCount === 1) {
      this.loadingChange.emit(true);
    }
  }

  private endApiLoading(): void {
    this.apiLoadingCount = Math.max(0, this.apiLoadingCount - 1);

    if (this.apiLoadingCount === 0) {
      this.loadingChange.emit(false);
    }
  }

  private applyLoadedModuleData(
    data: ModuleDataCache,
    preserveSelection: boolean,
    emitUpdate: boolean
  ): void {
    this.applyModuleDataToLocalState(data);

    if (!this._field || !this.selectedModuleSlug) {
      return;
    }

    this._field.optionSource = this.buildDynamicOptionSource();

    // Countries/States/Cities: configuration only — never bake catalogs into options.
    if (isDynamicSelectOptionsHiddenForModule(this.selectedModuleSlug)) {
      const hadOptions = !!(this._field.options?.length);
      this._field.options = [];
      if (emitUpdate || hadOptions) {
        this.skipFieldReinitialize = true;
        this.onChange();
      }
      return;
    }

    if (preserveSelection) {
      const before = this._field.options ?? [];
      this.syncSelectedDynamicOptionsWithAvailable();
      // Empty selection (e.g. Module Fields preset with Dynamic Options) defaults
      // to all available options — same as choosing a module in Select Module.
      if (!(this._field.options?.length) && this.availableDynamicOptions.length) {
        this._field.options = [...this.availableDynamicOptions];
      }
      const after = this._field.options ?? [];
      if (!this.selectOptionsSemanticallyEqual(before, after)) {
        this.skipFieldReinitialize = true;
        this.onChange();
      }
      return;
    }

    if (emitUpdate) {
      this._field.options = [...this.availableDynamicOptions];
      this.skipFieldReinitialize = true;
      this.onChange();
    }
  }

  /**
   * Keep previously saved selections that still exist in the module,
   * refreshing labels from the current valueKey/labelKey mapping.
   * In-memory options keep `{ label, value }` for UI; save paths strip to IDs.
   */
  private syncSelectedDynamicOptionsWithAvailable(): void {
    if (!this._field) {
      return;
    }

    const availableByValue = new Map(
      this.availableDynamicOptions.map((option) => [String(option.value), option]),
    );

    const next: FieldOption[] = [];
    for (const item of this._field.options || []) {
      const value = this.readOptionValue(item);
      if (value == null || value === '') {
        continue;
      }
      const match = availableByValue.get(String(value));
      if (match) {
        next.push({
          id: typeof match.value === 'number' ? match.value : undefined,
          label: match.label,
          value: match.value,
        });
      }
    }

    this._field.options = next;
  }

  /** Compare static choice options by stable id + label without regenerating ids. */
  private selectOptionsSemanticallyEqual(
    left: FormField['options'] | undefined,
    right: FormField['options'] | undefined,
  ): boolean {
    const leftList = left ?? [];
    const rightList = right ?? [];
    if (leftList.length !== rightList.length) {
      return false;
    }

    for (let index = 0; index < leftList.length; index += 1) {
      const leftId = getStaticChoiceOptionId(leftList[index], index);
      const rightId = getStaticChoiceOptionId(rightList[index], index);
      if (leftId !== rightId) {
        return false;
      }

      const leftLabel = getStaticChoiceOptionLabel(leftList[index], index);
      const rightLabel = getStaticChoiceOptionLabel(rightList[index], index);
      if (leftLabel !== rightLabel) {
        return false;
      }
    }

    return true;
  }

  private resolveEmittedOptionSource(): OptionSource | undefined {
    if (this.optionsMode === 'dynamic') {
      return this.buildDynamicOptionSource();
    }

    return undefined;
  }

  private buildDynamicOptionSource(): OptionSource | undefined {
    if (!this.selectedModuleSlug) {
      return undefined;
    }

    return {
      type: 'dynamic',
      endpoint: this.selectedModuleSlug,
      response: {
        labelKey: this.selectedDisplayColumn || DYNAMIC_SELECT_LABEL_KEY,
        valueKey: this.resolveDynamicValueKey(),
        dataPath: 'data',
      },
    };
  }

  private readDynamicConfig(
    field: FormField
  ): { moduleSlug: string; displayColumn: string } | null {
    if (field.optionSource?.type !== 'dynamic' || !field.optionSource.endpoint) {
      return null;
    }

    return {
      moduleSlug: field.optionSource.endpoint,
      displayColumn:
        field.optionSource.response?.labelKey || DYNAMIC_SELECT_LABEL_KEY,
    };
  }

  selectModule(slug: string): void {
    if (!this.isFieldEditable || this.isModuleSlugDisabled(slug)) {
      return;
    }

    this.selectedModuleSlug = slug;
    this.onModuleChange(slug);
    this.overlayService.close();
  }

  getSelectedModuleLabel(): string {
    const selected = this.availableModules.find(
      module => this.getModuleSlug(module) === this.selectedModuleSlug
    );

    return selected
      ? this.getModuleLabel(selected)
      : 'Select a module';
  }

}
