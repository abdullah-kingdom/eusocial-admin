import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
} from '@angular/core';
import { CdkDrag, CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { FormCanvasComponent } from '../../../form-builder/components/form-canvas/form-canvas.component';
import { FormField } from '../../../form-builder/models/form-field.model';
import { applyCanvasDrop, buildUniqueFieldName } from '../../../form-builder/utils/form-field-operations';
import {
  buildPlaceholderFromLabel,
  createFieldFromTemplate,
  supportsPlaceholderAutoGeneration,
  toFieldName,
} from '../../../form-builder/utils/form-field.factory';
import { SharedModule } from '../../../../shared/shared.module';
import {
  addSetupSection,
  clampWidthForRemaining,
  createSetupRowId,
  defaultSetupNewFieldWidth,
  duplicateSetupRow,
  duplicateSetupSection,
  flattenSetupSections,
  formatSetupSectionMeta,
  isSetupRowDragData,
  isSetupSectionDragData,
  removeSetupFieldFromOtherRows,
  removeSetupRow,
  removeSetupSection,
  renameSetupSection,
  reorderSetupRows,
  reorderSetupSections,
  setupRowAddColumnFlexBasis,
  setupRowCanAddColumn,
  setupRowUsedFlexBasis,
  type SetupFormRow,
  type SetupFormSection,
} from '../../utils/setup-form-layout.utils';
import {
  largestFittingBuilderWidth,
  normalizeBuilderWidthUnits,
  rowRemainingGridUnits,
} from '../../../pages/extra-management/forms/utils/field-builder-adapter.utils';
import { isSetupModuleBlockDragData } from '../../../pages/setup/shared/module-fields/setup-module-fields.model';

@Component({
  selector: 'app-setup-form-layout-canvas',
  standalone: true,
  imports: [CommonModule, DragDropModule, FormCanvasComponent, SharedModule],
  templateUrl: './setup-form-layout-canvas.component.html',
  styleUrl: './setup-form-layout-canvas.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetupFormLayoutCanvasComponent {
  @Input({ required: true }) sections: SetupFormSection[] = [];
  @Input() selectedFieldId: string | null = null;
  @Input() paletteListId = 'setupPaletteList';
  @Input() selectionMode = false;
  @Input() selectedFieldIds: string[] = [];
  @Input() interactionsDisabled = false;

  @Output() sectionsChange = new EventEmitter<SetupFormSection[]>();
  @Output() selectField = new EventEmitter<FormField>();
  @Output() toggleFieldSelection = new EventEmitter<FormField>();

  @ViewChild('renameInput') renameInput?: ElementRef<HTMLInputElement>;

  readonly emptyDropListData: FormField[] = [];

  renamingSectionId: string | null = null;
  renameDraft = '';
  showDeleteRowConfirm = false;
  private pendingDeleteRow: { sectionId: string; rowId: string } | null = null;
  private readonly collapsedSectionIds = new Set<string>();

  constructor(private readonly cdr: ChangeDetectorRef) {}

  /**
   * Only Setup sections may enter the section reorder list.
   * Rejects field-palette / row-canvas drags so nested field DnD into
   * the 2nd+ section is not swallowed by the parent drop list
   * (same pattern as Form Template's sectionDropListEnterPredicate).
   */
  readonly sectionDropListEnterPredicate = (drag: CdkDrag) =>
    isSetupSectionDragData(drag.data);

  /**
   * Only Setup rows may enter a section's row-reorder list.
   * Rejects field-palette / field-canvas / section drags.
   */
  readonly rowDropListEnterPredicate = (drag: CdkDrag) =>
    isSetupRowDragData(drag.data);

  rowCanvasListId(sectionId: string, rowId: string): string {
    return `setupCanvas_${sectionId}_${rowId}`;
  }

  rowAddColumnListId(sectionId: string, rowId: string): string {
    return `setupAddCol_${sectionId}_${rowId}`;
  }

  sectionRowsListId(sectionId: string): string {
    return `setupRows_${sectionId}`;
  }

  sectionNewRowListId(sectionId: string): string {
    return `setupNewRow_${sectionId}`;
  }

  /** All layout drop targets + palette — for cross-row / palette DnD. */
  get connectedDropLists(): string[] {
    const ids: string[] = [this.paletteListId];
    for (const section of this.sections || []) {
      if (this.isSectionCollapsed(section.id)) {
        continue;
      }
      for (const row of section.rows) {
        ids.push(this.rowCanvasListId(section.id, row.id));
        if (this.rowCanAddColumn(row) && !this.interactionsDisabled) {
          ids.push(this.rowAddColumnListId(section.id, row.id));
        }
      }
      if (!this.interactionsDisabled) {
        ids.push(this.sectionNewRowListId(section.id));
      }
    }
    return ids;
  }

  /** IDs the palette should connect to (excludes itself). */
  get paletteTargetDropLists(): string[] {
    return this.connectedDropLists.filter((id) => id !== this.paletteListId);
  }

  sectionMeta(section: SetupFormSection, index: number): string {
    return formatSetupSectionMeta(section, index);
  }

  sectionDisplayName(section: SetupFormSection, index: number): string {
    const name = section.name?.trim();
    return name || `Section ${index + 1}`;
  }

  isSectionCollapsed(sectionId: string): boolean {
    return this.collapsedSectionIds.has(sectionId);
  }

  toggleSectionCollapsed(sectionId: string): void {
    if (this.collapsedSectionIds.has(sectionId)) {
      this.collapsedSectionIds.delete(sectionId);
    } else {
      this.collapsedSectionIds.add(sectionId);
    }
    this.cdr.markForCheck();
  }

  addSection(): void {
    const nextIndex = (this.sections?.length || 0) + 1;
    const next = addSetupSection(this.cloneSections(), `Section ${nextIndex}`);
    const created = next[next.length - 1];
    this.emitSections(next);
    if (created) {
      this.startRename(created);
    }
  }

  startRename(section: SetupFormSection): void {
    this.renamingSectionId = section.id;
    this.renameDraft = section.name?.trim() || '';
    this.cdr.markForCheck();
    setTimeout(() => {
      this.renameInput?.nativeElement?.focus();
      this.renameInput?.nativeElement?.select();
    }, 0);
  }

  cancelRename(): void {
    this.renamingSectionId = null;
    this.renameDraft = '';
    this.cdr.markForCheck();
  }

  commitRename(sectionId: string): void {
    const name = this.renameDraft.trim();
    if (!name) {
      return;
    }
    const duplicate = this.sections.some(
      (section) =>
        section.id !== sectionId &&
        section.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase(),
    );
    if (duplicate) {
      return;
    }
    this.emitSections(renameSetupSection(this.cloneSections(), sectionId, name));
    this.cancelRename();
  }

  duplicateSection(sectionId: string): void {
    this.emitSections(duplicateSetupSection(this.cloneSections(), sectionId));
  }

  deleteSection(sectionId: string): void {
    if (this.renamingSectionId === sectionId) {
      this.cancelRename();
    }
    this.collapsedSectionIds.delete(sectionId);
    this.emitSections(removeSetupSection(this.cloneSections(), sectionId));
  }

  onSectionsDrop(event: CdkDragDrop<SetupFormSection[]>): void {
    if (event.previousContainer !== event.container) {
      return;
    }
    if (event.previousIndex === event.currentIndex) {
      return;
    }
    this.emitSections(
      reorderSetupSections(
        this.cloneSections(),
        event.previousIndex,
        event.currentIndex,
      ),
    );
  }

  onRowsDrop(
    sectionId: string,
    event: CdkDragDrop<SetupFormRow[]>,
  ): void {
    if (event.previousContainer !== event.container) {
      return;
    }
    if (event.previousIndex === event.currentIndex) {
      return;
    }
    this.emitSections(
      reorderSetupRows(
        this.cloneSections(),
        sectionId,
        event.previousIndex,
        event.currentIndex,
      ),
    );
  }

  /**
   * Locked fields (`isEditable === false`) cannot be duplicated/deleted.
   * Hide row Duplicate/Delete when any field in the row is locked.
   */
  rowHasLockedField(row: SetupFormRow): boolean {
    return row.fields.some((field) => field.isEditable === false);
  }

  duplicateRow(sectionId: string, rowId: string): void {
    const target = this.findRow(this.sections, sectionId, rowId);
    if (!target || this.rowHasLockedField(target.row)) {
      return;
    }
    this.emitSections(
      duplicateSetupRow(this.cloneSections(), sectionId, rowId),
    );
  }

  requestDeleteRow(sectionId: string, rowId: string): void {
    const target = this.findRow(this.sections, sectionId, rowId);
    if (!target || this.rowHasLockedField(target.row)) {
      return;
    }
    this.pendingDeleteRow = { sectionId, rowId };
    this.showDeleteRowConfirm = true;
    this.cdr.markForCheck();
  }

  closeDeleteRowConfirm(): void {
    this.showDeleteRowConfirm = false;
    this.pendingDeleteRow = null;
    this.cdr.markForCheck();
  }

  confirmDeleteRow(): void {
    const pending = this.pendingDeleteRow;
    this.closeDeleteRowConfirm();
    if (!pending) {
      return;
    }
    this.emitSections(
      removeSetupRow(
        this.cloneSections(),
        pending.sectionId,
        pending.rowId,
      ),
    );
  }

  rowCanAddColumn(row: SetupFormRow): boolean {
    return setupRowCanAddColumn(row);
  }

  rowUsedFlexBasis(row: SetupFormRow): string {
    return setupRowUsedFlexBasis(row);
  }

  rowAddColumnFlexBasis(row: SetupFormRow): string {
    return setupRowAddColumnFlexBasis(row);
  }

  onRowDrop(
    sectionId: string,
    rowId: string,
    event: CdkDragDrop<FormField[]>,
  ): void {
    if (this.insertModuleBlockIfDropped(sectionId, rowId, event)) {
      return;
    }

    const sections = this.cloneSections();
    const target = this.findRow(sections, sectionId, rowId);
    if (!target) {
      return;
    }

    const current = [...target.row.fields];

    if (event.previousContainer === event.container) {
      const result = applyCanvasDrop(event, current);
      target.row.fields = result.schema;
      this.emitSections(sections);
      return;
    }

    // Cross-list: if no capacity, append as a new row instead.
    if (current.length > 0 && rowRemainingGridUnits(current) < 4) {
      this.insertFieldAsNewRow(sections, sectionId, rowId, event);
      return;
    }

    const moved = this.resolveIncomingField(event);
    this.removeFieldFromOtherRows(sections, moved.id, sectionId, rowId);

    const siblings = [...target.row.fields];
    const fitting = largestFittingBuilderWidth(rowRemainingGridUnits(siblings));
    const widthAdjusted: FormField = {
      ...moved,
      width:
        fitting > 0
          ? Math.min(normalizeBuilderWidthUnits(moved.width), fitting)
          : normalizeBuilderWidthUnits(moved.width),
    };

    const insertIndex = Math.min(
      Math.max(event.currentIndex, 0),
      siblings.length,
    );
    siblings.splice(insertIndex, 0, widthAdjusted);
    target.row.fields = siblings;

    this.emitSections(sections);
    this.selectField.emit(widthAdjusted);
  }

  onAddColumnDrop(
    sectionId: string,
    rowId: string,
    event: CdkDragDrop<FormField[]>,
  ): void {
    if (event.previousContainer === event.container) {
      return;
    }
    // Same-row canvas → empty column space is not a move or palette insert.
    // Treating it as a cross-list drop re-inserts the existing field (same id).
    if (String(event.previousContainer.id) === this.rowCanvasListId(sectionId, rowId)) {
      return;
    }
    if (this.insertModuleBlockIfDropped(sectionId, rowId, event)) {
      return;
    }

    const sections = this.cloneSections();
    const target = this.findRow(sections, sectionId, rowId);
    if (!target) {
      return;
    }

    if (!setupRowCanAddColumn(target.row)) {
      this.insertFieldAsNewRow(sections, sectionId, rowId, event);
      return;
    }

    const appendEvent = {
      ...event,
      currentIndex: target.row.fields.length,
    } as CdkDragDrop<FormField[]>;
    this.onRowDrop(sectionId, rowId, appendEvent);
  }

  onNewRowDrop(sectionId: string, event: CdkDragDrop<FormField[]>): void {
    if (event.previousContainer === event.container) {
      return;
    }
    if (this.insertModuleBlockIfDropped(sectionId, null, event)) {
      return;
    }
    const sections = this.cloneSections();
    this.insertFieldAsNewRow(sections, sectionId, null, event);
  }

  /**
   * Drop onto the empty-row placeholder ("Drag fields here…").
   * Routes through the same row-insert path as a populated canvas drop.
   */
  onEmptyRowDrop(
    sectionId: string,
    rowId: string,
    event: CdkDragDrop<FormField[]>,
  ): void {
    if (event.previousContainer === event.container) {
      return;
    }
    this.onRowDrop(sectionId, rowId, event);
  }

  addEmptyRow(sectionId: string): void {
    const sections = this.cloneSections();
    const section = sections.find((item) => item.id === sectionId);
    if (!section) {
      return;
    }
    section.rows.push({ id: createSetupRowId(), fields: [] });
    this.emitSections(sections);
  }

  removeEmptyRow(sectionId: string, rowId: string): void {
    const sections = this.cloneSections();
    const section = sections.find((item) => item.id === sectionId);
    if (!section) {
      return;
    }
    const row = section.rows.find((item) => item.id === rowId);
    if (!row || row.fields.length) {
      return;
    }
    section.rows = section.rows.filter((item) => item.id !== rowId);
    if (!section.rows.length) {
      section.rows.push({ id: createSetupRowId(), fields: [] });
    }
    this.emitSections(sections);
  }

  /** Palette templates are created; existing canvas fields are moved as-is. */
  private resolveIncomingField(event: CdkDragDrop<FormField[]>): FormField {
    const data = event.item.data as FormField;
    const fromPalette =
      String(event.previousContainer.id) === this.paletteListId;

    if (!fromPalette && data?.id) {
      return { ...data };
    }

    const field = this.createPaletteField(data as Partial<FormField>);
    // New palette fields default to 1/3. Existing canvas moves return above
    // and keep the width already stored on the field.
    field.width = defaultSetupNewFieldWidth();
    return field;
  }

  /**
   * Palette template → new builder field (new id, unique name, auto placeholder).
   * Pass `existingFields` when creating several fields in one drop so names stay unique within the batch.
   */
  private createPaletteField(
    template: Partial<FormField>,
    existingFields: FormField[] = flattenSetupSections(this.sections),
  ): FormField {
    const field = createFieldFromTemplate(template);
    if (supportsPlaceholderAutoGeneration(field.type)) {
      field.placeholder = buildPlaceholderFromLabel(field.label);
    }
    // createFieldFromTemplate derives name from the default label (e.g. select_field).
    // Uniquify so multiple Custom Selects are not identical before the label is edited.
    field.name = buildUniqueFieldName(
      toFieldName(field.label) || field.name || field.type || 'field',
      existingFields,
    );
    return field;
  }

  /**
   * Module Fields block (e.g. First name + Last name) dropped from the palette:
   * each template goes through the normal palette creation path and the block
   * is inserted as new row(s) of two half-width fields after the target row.
   * Returns false for every other drag, which keeps the existing behaviour.
   */
  private insertModuleBlockIfDropped(
    sectionId: string,
    afterRowId: string | null,
    event: CdkDragDrop<FormField[]>,
  ): boolean {
    const data = event.item.data;
    if (
      String(event.previousContainer.id) !== this.paletteListId ||
      !isSetupModuleBlockDragData(data)
    ) {
      return false;
    }

    const sections = this.cloneSections();
    const section = sections.find((item) => item.id === sectionId);
    if (!section) {
      return true;
    }

    const existingForNames = [...flattenSetupSections(this.sections)];
    const newRows: SetupFormRow[] = data.blockRows
      .filter((templates) => templates.length > 0)
      .map((templates) => ({
        id: createSetupRowId(),
        fields: templates.map((template) => {
          const field = this.createPaletteField(template, existingForNames);
          existingForNames.push(field);
          return {
            ...field,
            width: templates.length > 1 ? 6 : 12,
          };
        }),
      }));
    if (!newRows.length) {
      return true;
    }

    const index = afterRowId
      ? section.rows.findIndex((row) => row.id === afterRowId)
      : -1;
    const insertAt = index >= 0 ? index + 1 : section.rows.length;
    section.rows.splice(insertAt, 0, ...newRows);
    section.rows = section.rows.filter((row) => row.fields.length > 0);

    this.emitSections(sections);
    this.selectField.emit(newRows[0].fields[0]);
    return true;
  }

  private insertFieldAsNewRow(
    sections: SetupFormSection[],
    sectionId: string,
    afterRowId: string | null,
    event: CdkDragDrop<FormField[]>,
  ): void {
    const section = sections.find((item) => item.id === sectionId);
    if (!section) {
      return;
    }

    const field = this.resolveIncomingField(event);
    this.removeFieldFromOtherRows(sections, field.id, sectionId, null);

    const widthAdjusted: FormField = {
      ...field,
      width: clampWidthForRemaining(12, field.width),
    };
    const newRow: SetupFormRow = {
      id: createSetupRowId(),
      fields: [widthAdjusted],
    };

    if (afterRowId) {
      const index = section.rows.findIndex((row) => row.id === afterRowId);
      const insertAt = index >= 0 ? index + 1 : section.rows.length;
      section.rows.splice(insertAt, 0, newRow);
    } else {
      section.rows.push(newRow);
    }

    // Drop empty rows left behind when moving the last field out.
    section.rows = section.rows.filter(
      (row) => row.fields.length > 0 || row.id === newRow.id,
    );

    this.emitSections(sections);
    this.selectField.emit(widthAdjusted);
  }

  private removeFieldFromOtherRows(
    sections: SetupFormSection[],
    fieldId: string,
    keepSectionId: string,
    keepRowId: string | null,
  ): void {
    removeSetupFieldFromOtherRows(sections, fieldId, keepSectionId, keepRowId);
  }

  private findRow(
    sections: SetupFormSection[],
    sectionId: string,
    rowId: string,
  ): { section: SetupFormSection; row: SetupFormRow } | null {
    const section = sections.find((item) => item.id === sectionId);
    const row = section?.rows.find((item) => item.id === rowId);
    if (!section || !row) {
      return null;
    }
    return { section, row };
  }

  private cloneSections(): SetupFormSection[] {
    return this.sections.map((section) => ({
      ...section,
      rows: section.rows.map((row) => ({
        ...row,
        fields: row.fields.map((field) => ({ ...field })),
      })),
    }));
  }

  private emitSections(sections: SetupFormSection[]): void {
    // Ensure every section has at least one row slot for drops.
    for (const section of sections) {
      if (!section.rows.length) {
        section.rows.push({ id: createSetupRowId(), fields: [] });
      }
    }
    this.sectionsChange.emit(sections);
  }
}
