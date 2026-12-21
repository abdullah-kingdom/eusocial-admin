import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import {
  PHONE_COUNTRIES,
  PhoneCountry,
  getPhoneCountryByIso,
  phoneCountryFlagUrl,
} from './phone-field.countries';
import {
  composePhoneFieldValue,
  parsePhoneFieldValue,
  sanitizePhoneNationalInput,
} from './phone-field.utils';

/**
 * International phone control for Setup Module Phone Number fields.
 * Stores one value (`+{dial} {national}`) so existing form payloads stay unchanged.
 */
@Component({
  selector: 'app-phone-field-input',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './phone-field-input.component.html',
  styleUrl: './phone-field-input.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PhoneFieldInputComponent implements OnChanges {
  private readonly host = inject(ElementRef<HTMLElement>);

  @Input() value: unknown = null;
  @Input() disabled = false;
  @Input() inputId = 'phone-field';
  @Input() placeholder = '7700 900123';
  @Input() required = false;
  @Output() valueChange = new EventEmitter<string | null>();

  readonly countries = PHONE_COUNTRIES;
  selectedCountry: PhoneCountry = getPhoneCountryByIso('GB');
  nationalNumber = '';
  dropdownOpen = false;
  flagFailed = false;

  private lastWrittenValue: unknown = undefined;
  private userEdited = false;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['value'] && this.value !== this.lastWrittenValue) {
      this.applyStoredValue(this.value);
    }
  }

  get flagUrl(): string {
    return phoneCountryFlagUrl(this.selectedCountry.iso);
  }

  toggleDropdown(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.disabled) {
      return;
    }
    this.dropdownOpen = !this.dropdownOpen;
  }

  selectCountry(country: PhoneCountry, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (this.disabled) {
      return;
    }

    this.selectedCountry = country;
    this.dropdownOpen = false;
    this.flagFailed = false;
    this.userEdited = true;
    this.emitComposedValue();
  }

  onNationalInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const digits = sanitizePhoneNationalInput(input.value);
    if (input.value !== digits) {
      input.value = digits;
    }
    this.nationalNumber = digits;
    this.userEdited = true;
    this.emitComposedValue();
  }

  onFlagError(): void {
    this.flagFailed = true;
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.dropdownOpen) {
      return;
    }
    if (!this.host.nativeElement.contains(event.target as Node)) {
      this.dropdownOpen = false;
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.dropdownOpen = false;
  }

  private applyStoredValue(value: unknown): void {
    const parsed = parsePhoneFieldValue(value);
    this.selectedCountry = parsed.country;
    this.nationalNumber = parsed.nationalNumber;
    this.flagFailed = false;
    this.userEdited = false;
    this.lastWrittenValue = value;
  }

  private emitComposedValue(): void {
    if (!this.userEdited) {
      return;
    }

    const next = composePhoneFieldValue(
      this.selectedCountry.dialCode,
      this.nationalNumber,
    );
    this.lastWrittenValue = next;
    this.valueChange.emit(next);
  }
}
