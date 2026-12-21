import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { DynamicField } from '../../interfaces/dynamic-field';
import { FormStorageService } from '../../tenant/forms/services/form-storage.service';
import { FormImageUploadService } from '../../tenant/form-builder/services/form-image-upload.service';
import { DynamicModuleOptionsService } from '../../tenant/form-builder/services/dynamic-module-options.service';
import { LocationCacheService } from '../../services/location-cache.service';
import { DropdownOverlayService } from '../directives/dropdown-panel/dropdown-overlay.service';
import { DropdownPanelDirective } from '../directives/dropdown-panel/dropdown-panel.directive';
import { FlatpickrDirective } from '../directives/flatpickr/flatpickr.directive';
import { DynamicFormComponent } from './dynamic-form.component';
import { PhoneFieldInputComponent } from './phone-field-input.component';
import { TimeFieldInputComponent } from './time-field-input.component';

describe('DynamicFormComponent Setup phone field', () => {
  let fixture: ComponentFixture<DynamicFormComponent>;
  let component: DynamicFormComponent;

  const phoneField = (): DynamicField =>
    ({
      id: 'fld_phone',
      name: 'phone_number',
      label: 'Phone Number',
      type: 'number',
      fieldKey: 'phone_number',
      required: true,
    }) as DynamicField;

  const quantityField = (): DynamicField => ({
    id: 'fld_qty',
    name: 'quantity',
    label: 'Quantity',
    type: 'number',
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [DynamicFormComponent, DropdownPanelDirective],
      imports: [
        CommonModule,
        ReactiveFormsModule,
        FlatpickrDirective,
        PhoneFieldInputComponent,
        TimeFieldInputComponent,
      ],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: DropdownOverlayService,
          useValue: {
            close: () => undefined,
            open: () => undefined,
            isOpen: () => false,
            register: () => undefined,
            unregister: () => undefined,
          },
        },
        {
          provide: LocationCacheService,
          useValue: {
            getCachedResponse: () => null,
            setCachedResponse: () => undefined,
            getCountries: () => of([]),
            getStates: () => of([]),
            getCities: () => of([]),
          },
        },
        { provide: FormImageUploadService, useValue: { upload: () => of(null) } },
        { provide: DynamicModuleOptionsService, useValue: { loadOptionsForField: () => of([]) } },
        { provide: FormStorageService, useValue: { loadForm: () => of(null) } },
        {
          provide: ToastrService,
          useValue: {
            success: () => undefined,
            error: () => undefined,
            warning: () => undefined,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DynamicFormComponent);
    component = fixture.componentInstance;
  });

  async function render(fields: DynamicField[], honorFieldWidth: boolean): Promise<void> {
    fixture.componentRef.setInput('fields', fields);
    fixture.componentRef.setInput('honorFieldWidth', honorFieldWidth);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('renders the international phone control for Setup Phone Number fields', async () => {
    await render([phoneField()], true);

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('app-phone-field-input')).not.toBeNull();
    expect(host.querySelector('input[type="number"]')).toBeNull();
    expect(host.querySelector('.phone-field__dial')?.textContent).toContain('+44');
  });

  it('keeps a normal Number field as a numeric input on Setup forms', async () => {
    await render([quantityField()], true);

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('app-phone-field-input')).toBeNull();
    expect(host.querySelector('input[type="number"]')).not.toBeNull();
  });

  it('leaves Phone Number as a numeric input outside Setup forms', async () => {
    await render([phoneField()], false);

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('app-phone-field-input')).toBeNull();
    expect(host.querySelector('input[type="number"]')).not.toBeNull();
  });

  it('updates the dial code when a different country is selected', async () => {
    await render([phoneField()], true);

    const host = fixture.nativeElement as HTMLElement;
    (host.querySelector('.phone-field__country') as HTMLButtonElement).click();
    fixture.detectChanges();

    const croatia = Array.from(host.querySelectorAll('.phone-field__option')).find((option) =>
      option.textContent?.includes('Croatia'),
    ) as HTMLButtonElement;
    croatia.click();
    fixture.detectChanges();

    expect(host.querySelector('.phone-field__dial')?.textContent).toContain('+385');

    const numberInput = host.querySelector('.phone-field__number') as HTMLInputElement;
    numberInput.value = '912345678';
    numberInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(component.getControl('phone_number')?.value).toBe('+385 912345678');
  });

  it('saves country code and national number as one existing field value', async () => {
    await render([phoneField()], true);

    component.onPhoneValueChange('+385 912345678', phoneField());
    expect(component.getControl('phone_number')?.value).toBe('+385 912345678');
    expect(component.getControl('phone_number')?.valid).toBeTrue();
  });

  it('restores an international value and keeps a legacy numeric value loadable', async () => {
    await render([phoneField()], true);

    component.patchValue({ phone_number: '+44 7700900123' });
    fixture.detectChanges();
    const restoredInput = (fixture.nativeElement as HTMLElement).querySelector(
      '.phone-field__number',
    ) as HTMLInputElement;
    expect(component.getPhoneFieldValue(phoneField())).toBe('+44 7700900123');
    expect(restoredInput.value).toBe('7700900123');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('.phone-field__dial')?.textContent,
    ).toContain('+44');

    component.patchValue({ phone_number: 7700900123 });
    fixture.detectChanges();
    const legacyInput = (fixture.nativeElement as HTMLElement).querySelector(
      '.phone-field__number',
    ) as HTMLInputElement;
    expect(component.getControl('phone_number')?.value).toBe(7700900123);
    expect(component.getControl('phone_number')?.valid).toBeTrue();
    expect(legacyInput.value).toBe('7700900123');
  });
});
