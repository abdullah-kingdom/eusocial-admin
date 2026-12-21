import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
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

describe('DynamicFormComponent image width (Setup modules)', () => {
  let fixture: ComponentFixture<DynamicFormComponent>;
  let component: DynamicFormComponent;

  const imageField = (width = 4): DynamicField =>
    ({
      id: 'img-1',
      name: 'image',
      label: 'Image',
      type: 'image',
      width,
      options: [],
    }) as DynamicField;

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

  it('does not force Image to full width when honorFieldWidth is on', () => {
    const field = imageField(4);
    fixture.componentRef.setInput('fields', [field]);
    fixture.componentRef.setInput('honorFieldWidth', true);
    fixture.componentRef.setInput('layoutSections', [
      { id: 's1', name: '', rows: [[field]] },
    ]);
    fixture.detectChanges();

    expect(component.isFullWidthField(field)).toBeFalse();
    expect(component.fieldWidthUnits(field)).toBe(4);
    expect(component.usesStoredFieldWidth()).toBeTrue();
    expect(component.useCompactImageUpload()).toBeTrue();
  });

  it('keeps Image full width for non-Setup consumers', () => {
    const field = imageField(4);
    fixture.componentRef.setInput('fields', [field]);
    fixture.componentRef.setInput('honorFieldWidth', false);
    fixture.componentRef.setInput('layoutSections', []);
    fixture.detectChanges();

    expect(component.isFullWidthField(field)).toBeTrue();
    expect(component.useCompactImageUpload()).toBeFalse();
  });

  it('maps half and full presets the same way as other fields', () => {
    expect(component.fieldWidthUnits(imageField(6))).toBe(6);
    expect(component.fieldWidthUnits(imageField(12))).toBe(12);
  });
});
