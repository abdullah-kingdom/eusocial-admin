import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';

/**
 * Form Builder header for the Setup create/edit pages (Users, Items, Vendors).
 * Back arrow + form title / breadcrumb meta on the left, builder actions on the right.
 * Presentational only: every button emits to the host page's existing handlers.
 */
@Component({
  selector: 'app-setup-form-builder-header',
  standalone: true,
  templateUrl: './setup-form-builder-header.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetupFormBuilderHeaderComponent {
  /** Form title (e.g. New user form). */
  @Input({ required: true }) title!: string;
  /** Module label shown in the breadcrumb meta line (e.g. Users). */
  @Input({ required: true }) parentLabel!: string;
  /** Page the Back button returns to, for the accessible label (e.g. Add user). */
  @Input() backLabel = '';
  @Input() hasUnsavedChanges = false;
  @Input() versionsActive = false;

  @Output() readonly back = new EventEmitter<void>();
  @Output() readonly bulkDelete = new EventEmitter<void>();
  @Output() readonly versions = new EventEmitter<void>();
  @Output() readonly preview = new EventEmitter<void>();
  @Output() readonly save = new EventEmitter<void>();
}
