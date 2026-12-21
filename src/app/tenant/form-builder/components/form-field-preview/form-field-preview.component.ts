import {
  Component,
  DestroyRef,
  Input,
  OnChanges,
  SimpleChanges,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  FieldOption,
  FormField,
  OptionSource,
} from '../../models/form-field.model';
import { FieldOptionsService } from '../../services/field-options.service';
import {
  isOptionFieldType,
  normalizeFieldTypeName,
} from '../../utils/field-type.utils';
import {
  normalizeFieldOptions,
  normalizeStaticChoiceOptions,
} from '../../utils/field-options.utils';
import { resolveFieldOptionSource } from '../../utils/option-source.utils';
import { getFieldLocationKind } from '../../utils/location-field-dependencies.utils';
import {
  getRangePlaceholderFrom,
  getRangePlaceholderTo,
  normalizeRangeTimeFormat,
} from '../../../../shared/dynamic-form/range-field.utils';
import { TimeFieldInputComponent } from '../../../../shared/dynamic-form/time-field-input.component';
import { PhoneFieldInputComponent } from '../../../../shared/dynamic-form/phone-field-input.component';
import {
  getDefaultUnitCode,
  getUnitSymbol,
  isMeasurementFieldType,
  normalizeMeasurementUnitCode,
  normalizeMeasurementUnitMode,
} from '../../../../shared/dynamic-form/measurement-units';
import { isPhoneNumberField } from '../../../../shared/dynamic-form/number-field.utils';
import { ImageFile } from '../../models/image-file.model';
import { resolveImageDisplayUrl } from '../../utils/image-field.utils';

@Component({
  selector: 'app-form-field-preview',
  standalone: true,
  imports: [CommonModule, FormsModule, TimeFieldInputComponent, PhoneFieldInputComponent],
  templateUrl: './form-field-preview.component.html',
  host: {
    class: 'block min-w-0 pointer-events-none select-none',
  },
})
export class FormFieldPreviewComponent implements OnChanges {
  @Input({ required: true }) field!: FormField;
  /**
   * Form Template Build only. When true, preview matches the Figma field-card
   * controls (filled inputs, option chips, dashed image). Default false so
   * setup modules and other hosts stay unchanged.
   */
  @Input() formTemplateBuildUi = false;
  /**
   * Setup Module Form Builder only. When true, Phone Number fields render the
   * international country-code control instead of a numeric input.
   */
  @Input() setupPhonePreview = false;

  displayOptions: FieldOption[] = [];
  loadingOptions = false;
  optionsError = false;

  fieldType: FormField['type'] = 'text';
  isSelectField = false;
  isRadioField = false;
  isCheckboxField = false;
  isReadonly = false;

  /** Shared underline-style classes (setup / default hosts). */
  readonly defaultControlClass =
    'w-full border-b border-slate-300 bg-transparent py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:cursor-default disabled:text-slate-500';

  /** Figma filled control classes (Form Template Build). */
  readonly ftControlClass =
    'w-full min-w-0 truncate rounded-lg border-0 bg-[#F3F4F6] px-3 py-2.5 text-sm text-[#161616] placeholder:text-[#9CA3AF] focus:outline-none disabled:cursor-default disabled:text-[#6B7280]';

  get controlClass(): string {
    const base = this.formTemplateBuildUi
      ? this.ftControlClass
      : this.defaultControlClass;
    if (this.fieldType === 'number' && isPhoneNumberField(this.field)) {
      return `${base} hide-number-spinners`;
    }
    return base;
  }

  get labelClass(): string {
    return this.formTemplateBuildUi
      ? 'min-w-0 flex-1 truncate text-sm font-medium leading-5 text-[#161616]'
      : 'mb-1 block text-xs font-medium text-slate-500';
  }

  get showChoiceChips(): boolean {
    return (
      this.formTemplateBuildUi &&
      (this.isSelectField || this.isRadioField || this.isCheckboxField)
    );
  }

  /** Full chip labels for the truncated one-line preview tooltip. */
  get choiceChipsTitle(): string {
    if (this.loadingOptions) {
      return 'Loading options...';
    }
    if (this.optionsError) {
      return 'Unable to load options';
    }
    if (!this.displayOptions.length) {
      return this.field?.placeholder || 'No options selected';
    }
    return this.displayOptions.map((option) => option.label).join(', ');
  }

  get previewValue(): unknown {
    return this.field?.defaultValue ?? this.field?.value ?? '';
  }

  get showSetupPhonePreview(): boolean {
    return (
      this.setupPhonePreview &&
      this.fieldType === 'number' &&
      isPhoneNumberField(this.field)
    );
  }

  get phonePreviewPlaceholder(): string {
    const placeholder = String(this.field?.placeholder ?? '').trim();
    return placeholder || '7700 900123';
  }

  get rangePlaceholderFrom(): string {
    return getRangePlaceholderFrom(this.field);
  }

  get rangePlaceholderTo(): string {
    return getRangePlaceholderTo(this.field);
  }

  /**
   * 12-hour time ranges (Working hours) use the segmented Time field.
   * 24-hour ranges keep the native time inputs.
   */
  get formTemplateTimePreviewUi(): boolean {
    return normalizeRangeTimeFormat(this.field?.timeFormat) === '12';
  }

  get isMeasurementPreview(): boolean {
    return isMeasurementFieldType(this.fieldType);
  }

  get measurementUnitMode(): 'fixed' | 'selectable' {
    return normalizeMeasurementUnitMode(this.field?.unitMode);
  }

  get measurementUnitSymbol(): string {
    if (!isMeasurementFieldType(this.fieldType)) {
      return '';
    }
    const code =
      normalizeMeasurementUnitCode(this.fieldType, this.field?.unit) ??
      getDefaultUnitCode(this.fieldType);
    return getUnitSymbol(this.fieldType, code);
  }

  getImageDisplayUrl(image: ImageFile): string {
    return resolveImageDisplayUrl(image);
  }

  private readonly destroyRef = inject(DestroyRef);
  private optionsRequestId = 0;

  constructor(private fieldOptionsService: FieldOptionsService) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['field']) {
      this.syncFieldTypeFlags();
      this.loadOptions();
    }
  }

  trackByOptionValue(_index: number, option: FieldOption): string | number {
    return option.id ?? option.value;
  }

  isCheckboxChecked(value: string | number): boolean {
    const selected = this.field.value;

    if (!Array.isArray(selected)) {
      return false;
    }

    return selected.some((item: unknown) => item === value);
  }

  private syncFieldTypeFlags(): void {
    this.fieldType = normalizeFieldTypeName(
      this.field.fieldTypeName,
      this.field.type
    );
    this.isSelectField = this.fieldType === 'select';
    this.isRadioField = this.fieldType === 'radio';
    this.isCheckboxField = this.fieldType === 'checkbox';
    this.isReadonly = this.field.isReadonly === true;
  }

  private loadOptions(): void {
    if (!isOptionFieldType(this.fieldType)) {
      this.displayOptions = [];
      this.loadingOptions = false;
      this.optionsError = false;
      return;
    }

    const optionSource: OptionSource | undefined = resolveFieldOptionSource(
      this.field
    );

    if (!optionSource) {
      this.setDisplayOptionsFromStatic();
      this.loadingOptions = false;
      this.optionsError = false;
      return;
    }

    const requestId = ++this.optionsRequestId;

    this.loadingOptions = true;
    this.optionsError = false;

    this.fieldOptionsService
      .getOptions(optionSource)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: options => {
          if (requestId !== this.optionsRequestId) {
            return;
          }

          const resolved =
            options.length > 0
              ? this.normalizeStaticOptions(options)
              : this.normalizeStaticOptions(this.field.options);

          this.displayOptions = resolved;
          this.loadingOptions = false;
          this.optionsError = resolved.length === 0;
        },
        error: () => {
          if (requestId !== this.optionsRequestId) {
            return;
          }

          this.displayOptions = [];
          this.loadingOptions = false;
          this.optionsError = true;
        },
      });
  }

  private setDisplayOptionsFromStatic(): void {
    // Location dynamic selects keep options empty (resolved at fill time).
    // Never render a stale baked Country/State/City catalog in the canvas.
    if (getFieldLocationKind(this.field) != null) {
      this.displayOptions = [];
      return;
    }

    this.displayOptions = this.normalizeStaticOptions(this.field.options);
  }

  private normalizeStaticOptions(
    options: Array<string | number | FieldOption> | undefined,
  ): FieldOption[] {
    if (this.isCheckboxField || this.field.type === 'radio') {
      return normalizeStaticChoiceOptions(options);
    }

    if (this.isSelectField) {
      if (this.field.optionSource?.type === 'dynamic') {
        return normalizeFieldOptions(options);
      }

      if (this.field.optionSource?.type !== 'api') {
        return normalizeStaticChoiceOptions(options);
      }
    }

    return normalizeFieldOptions(options);
  }
}
