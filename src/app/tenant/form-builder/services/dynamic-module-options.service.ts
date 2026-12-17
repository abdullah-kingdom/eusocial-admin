import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, map, of, shareReplay, switchMap } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { FieldOption, FormField } from '../models/form-field.model';
import {
  FormModuleKind,
  FormModuleListItem,
} from '../../forms/models/form-module.model';
import { FormsService } from '../../forms/services/forms.service';
import { FormStorageService } from '../../forms/services/form-storage.service';
import { LocationCacheService } from '../../../services/location-cache.service';
import {
  isLazyLocationCatalogKind,
  resolveBuilderLocationKind,
} from '../utils/location-field-dependencies.utils';

const MODULE_API_PATHS: Record<string, string> = {
  users: '/users',
  user: '/users',
  vendors: '/vendors',
  vendor: '/vendors',
  items: '/items',
  item: '/items',
  roles: '/roles',
  role: '/roles',
  locations: '/locations',
  location: '/locations',
  'job-position': '/jobpositions',
  'job-positions': '/jobpositions',
  jobpositions: '/jobpositions',
  department: '/departments',
  departments: '/departments',
  category: '/categories',
  categories: '/categories',
  'reporting-group': '/reporting-groups',
  'reporting-groups': '/reporting-groups',
};

export interface ModuleColumnOption {
  id: string;
  label: string;
  /** Schema field type when the column maps to a module form field. */
  type?: string;
  /**
   * When this column is a dynamic Select/Radio relationship, the related
   * module endpoint/slug used to resolve display labels from stored IDs.
   */
  relatedEndpoint?: string;
  /** Preferred display key on related module records (`name`, `title`, …). */
  relatedDisplayKey?: string;
}

export interface ModuleDataCache {
  records: Record<string, unknown>[];
  columns: ModuleColumnOption[];
  /** Key used to read display labels from each record (`name` or field id). */
  displayLabelKey: string;
  moduleType: FormModuleKind;
  /** Pre-built Select Options using the resolved display key. */
  options: FieldOption[];
}

@Injectable({
  providedIn: 'root',
})
export class DynamicModuleOptionsService {
  private readonly modulesCache = new Map<string, Observable<FormModuleListItem[]>>();
  private readonly recordsCache = new Map<string, Observable<Record<string, unknown>[]>>();
  private readonly moduleDataCache = new Map<string, Observable<ModuleDataCache>>();
  private readonly schemaFieldsCache = new Map<string, Observable<FormField[]>>();
  private readonly moduleTypeBySlug = new Map<string, FormModuleKind>();
  private readonly locationCache = inject(LocationCacheService);

  constructor(
    private http: HttpClient,
    private formsService: FormsService,
    private formStorageService: FormStorageService
  ) {}

  getAvailableModules(activeModuleSlug: string): Observable<FormModuleListItem[]> {
    // Keep the active module in the list so self-referential Dynamic Options work
    // (e.g. Users form → Manager / Report to → Users).
    const cacheKey = this.normalizeSlug(activeModuleSlug) || 'all';

    if (!this.modulesCache.has(cacheKey)) {
      const request = this.formsService.getForms().pipe(
        map(response => {
          const modules = (response.data ?? []).filter(
            form => form.module?.isActive !== false,
          );
          this.rememberModuleTypes(modules);
          return modules;
        }),
        shareReplay(1)
      );
      this.modulesCache.set(cacheKey, request);
    }

    return this.modulesCache.get(cacheKey)!;
  }

  getModuleRecords(moduleSlug: string): Observable<Record<string, unknown>[]> {
    const cacheKey = this.normalizeSlug(moduleSlug);
    const locationKind = resolveBuilderLocationKind(moduleSlug);

    // Never fetch unfiltered State/City catalogs (Form Builder + Related Data).
    if (isLazyLocationCatalogKind(locationKind)) {
      return of([]);
    }

    // Countries: serve from LocationCacheService only — no extra HTTP catalog call.
    if (locationKind === 'countries') {
      const cached = this.locationCache.countries();
      const records = Array.isArray(cached)
        ? (cached as Record<string, unknown>[])
        : [];
      return of(records);
    }

    if (!this.recordsCache.has(cacheKey)) {
      const endpoint = this.resolveModuleEndpoint(moduleSlug);
      const base = environment.tenantApiUrl.replace(/\/$/, '');
      const url = `${base}${endpoint}`;

      const request = this.http.get<unknown>(url).pipe(
        map(response => this.extractRecords(response)),
        shareReplay(1)
      );
      this.recordsCache.set(cacheKey, request);
    }

    return this.recordsCache.get(cacheKey)!;
  }

  getModuleData(moduleSlug: string): Observable<ModuleDataCache> {
    const cacheKey = this.normalizeSlug(moduleSlug);

    if (!this.moduleDataCache.has(cacheKey)) {
      const request = this.resolveModuleType(moduleSlug).pipe(
        switchMap(moduleType =>
          this.getModuleRecords(moduleSlug).pipe(
            switchMap(records => this.resolveModuleData(moduleSlug, records, moduleType)),
            catchError(() =>
              this.getModuleSchemaFields(moduleSlug).pipe(
                map(fields =>
                  this.buildModuleDataCache([], fields, moduleType, 'name'),
                ),
              )
            ),
          ),
        ),
        shareReplay(1),
      );
      this.moduleDataCache.set(cacheKey, request);
    }

    return this.moduleDataCache.get(cacheKey)!;
  }

  buildModuleDataFromRecords(
    records: Record<string, unknown>[]
  ): ModuleDataCache {
    return this.buildModuleDataCache(records, [], 'static', 'name');
  }

  buildDefaultOptionsFromRecords(
    records: Record<string, unknown>[]
  ): FieldOption[] {
    return this.buildOptionsFromRecords(records, 'name');
  }

  buildOptionsFromRecords(
    records: Record<string, unknown>[],
    labelKey: string,
    valueKey = 'id'
  ): FieldOption[] {
    const normalizedLabelKey = String(labelKey ?? '').trim();
    const normalizedValueKey = String(valueKey ?? '').trim() || 'id';

    if (!normalizedLabelKey) {
      return [];
    }

    return records
      .map((record, index) => {
        const value = this.readRecordOptionValue(record, normalizedValueKey);
        const labelValue = this.readScalarValue(record, normalizedLabelKey);

        if (value == null || labelValue == null || labelValue === '') {
          return null;
        }

        const option: FieldOption = {
          label: String(labelValue),
          value,
          sortOrder: index,
        };

        if (typeof value === 'number') {
          option.id = value;
        }

        return option;
      })
      .filter((option): option is FieldOption => option !== null);
  }

  /**
   * Resolve which record property holds the human-readable name/label.
   * Static modules: prefer `name` on the record.
   * Dynamic modules: use module schema metadata (systemMappingKey / fieldKey / id).
   */
  resolveDisplayLabelKey(
    moduleType: FormModuleKind,
    fields: FormField[],
    records: Record<string, unknown>[],
  ): string {
    if (moduleType === 'static') {
      return this.resolveStaticDisplayLabelKey(records);
    }

    return this.resolveDynamicDisplayLabelKey(fields, records);
  }

  extractColumnNamesFromRecords(
    records: Record<string, unknown>[]
  ): string[] {
    const columns = new Set<string>();

    for (const record of records) {
      for (const [key, value] of Object.entries(record)) {
        if (this.isScalarColumnValue(value)) {
          columns.add(key);
        }
      }
    }

    return this.sortColumnNames(columns);
  }

  extractColumnNamesFromSchemaFields(fields: FormField[]): string[] {
    return this.buildModuleColumns([], fields).map(column => column.id);
  }

  getDefaultDisplayColumn(columns: ModuleColumnOption[]): string {
    const ids = columns.map(column => column.id);

    if (ids.includes('name')) {
      return 'name';
    }

    if (ids.includes('title')) {
      return 'title';
    }

    return columns[0]?.id ?? '';
  }

  getModuleSlug(form: FormModuleListItem): string {
    return form.module?.slug || form.moduleName;
  }

  getModuleLabel(form: FormModuleListItem): string {
    return form.module?.name || form.name || form.moduleName;
  }

  getCachedModuleType(moduleSlug: string): FormModuleKind | undefined {
    return this.moduleTypeBySlug.get(this.normalizeSlug(moduleSlug));
  }

  private resolveModuleData(
    moduleSlug: string,
    records: Record<string, unknown>[],
    moduleType: FormModuleKind,
  ): Observable<ModuleDataCache> {
    if (moduleType === 'static') {
      const displayLabelKey = this.resolveStaticDisplayLabelKey(records);
      return of(
        this.buildModuleDataCache(records, [], moduleType, displayLabelKey),
      );
    }

    return this.getModuleSchemaFields(moduleSlug).pipe(
      map(fields => {
        const displayLabelKey = this.resolveDynamicDisplayLabelKey(fields, records);
        return this.buildModuleDataCache(
          records,
          fields,
          moduleType,
          displayLabelKey,
        );
      }),
    );
  }

  private buildModuleDataCache(
    records: Record<string, unknown>[],
    fields: FormField[],
    moduleType: FormModuleKind,
    displayLabelKey: string,
  ): ModuleDataCache {
    const resolvedKey = displayLabelKey || 'name';
    return {
      records,
      columns: this.buildModuleColumns(records, fields),
      displayLabelKey: resolvedKey,
      moduleType,
      options: this.buildOptionsFromRecords(records, resolvedKey),
    };
  }

  private resolveStaticDisplayLabelKey(
    records: Record<string, unknown>[],
  ): string {
    if (records.some(record => this.hasNonEmptyValue(record, 'name'))) {
      return 'name';
    }
    if (records.some(record => this.hasNonEmptyValue(record, 'title'))) {
      return 'title';
    }
    return 'name';
  }

  private resolveDynamicDisplayLabelKey(
    fields: FormField[],
    records: Record<string, unknown>[],
  ): string {
    const candidates = fields.filter(field => String(field.id ?? '').trim());

    const bySystemMapping = candidates.find(field =>
      this.isNameLikeKey(field.systemMappingKey),
    );
    if (bySystemMapping?.id) {
      return String(bySystemMapping.id);
    }

    const byFieldKey = candidates.find(field =>
      this.isNameLikeKey(field.fieldKey) || this.isNameLikeKey(field.name),
    );
    if (byFieldKey?.id) {
      return String(byFieldKey.id);
    }

    const byLabel = candidates.find(field => this.isNameLikeLabel(field.label));
    if (byLabel?.id) {
      return String(byLabel.id);
    }

    const presentOnRecords = candidates.find(field =>
      records.some(record => this.hasNonEmptyValue(record, String(field.id))),
    );
    if (presentOnRecords?.id) {
      return String(presentOnRecords.id);
    }

    // Fallbacks for legacy/partial schemas.
    if (records.some(record => this.hasNonEmptyValue(record, 'name'))) {
      return 'name';
    }

    return candidates[0]?.id ? String(candidates[0].id) : 'name';
  }

  private isNameLikeKey(raw: unknown): boolean {
    const key = String(raw ?? '')
      .trim()
      .toLowerCase();
    if (!key) {
      return false;
    }
    return key === 'name' || key.endsWith('_name');
  }

  private isNameLikeLabel(raw: unknown): boolean {
    const label = String(raw ?? '')
      .trim()
      .toLowerCase();
    if (!label) {
      return false;
    }
    return label === 'name' || label.endsWith(' name');
  }

  private hasNonEmptyValue(
    record: Record<string, unknown>,
    key: string,
  ): boolean {
    const value = this.readScalarValue(record, key);
    return value != null && String(value).trim() !== '';
  }

  private resolveModuleType(moduleSlug: string): Observable<FormModuleKind> {
    const cached = this.getCachedModuleType(moduleSlug);
    if (cached) {
      return of(cached);
    }

    return this.formsService.getForms().pipe(
      map(response => {
        this.rememberModuleTypes(response.data ?? []);
        return (
          this.getCachedModuleType(moduleSlug) ?? this.inferModuleType(moduleSlug)
        );
      }),
    );
  }

  private inferModuleType(moduleSlug: string): FormModuleKind {
    // Location catalogs and similar known static modules when type is missing.
    const kind = this.normalizeSlug(moduleSlug);
    if (
      kind === 'countries' ||
      kind === 'states' ||
      kind === 'cities' ||
      kind === 'roles' ||
      kind === 'locations'
    ) {
      return 'static';
    }
    return 'dynamic';
  }

  private rememberModuleTypes(modules: FormModuleListItem[]): void {
    for (const form of modules) {
      const slug = this.normalizeSlug(this.getModuleSlug(form));
      const type = this.normalizeModuleType(form.module?.type ?? form.type);
      if (slug && type) {
        this.moduleTypeBySlug.set(slug, type);
      }
    }
  }

  private normalizeModuleType(raw: unknown): FormModuleKind | undefined {
    const value = String(raw ?? '')
      .trim()
      .toLowerCase();
    if (value === 'static' || value === 'dynamic') {
      return value;
    }
    return undefined;
  }

  private getModuleSchemaFields(moduleSlug: string): Observable<FormField[]> {
    const cacheKey = this.normalizeSlug(moduleSlug);

    if (!this.schemaFieldsCache.has(cacheKey)) {
      const request = this.formStorageService.loadForm(moduleSlug).pipe(
        map(schema => schema?.fields ?? []),
        catchError(() => of([])),
        shareReplay(1)
      );
      this.schemaFieldsCache.set(cacheKey, request);
    }

    return this.schemaFieldsCache.get(cacheKey)!;
  }

  private buildModuleColumns(
    records: Record<string, unknown>[],
    fields: FormField[]
  ): ModuleColumnOption[] {
    const labelByKey = this.buildSchemaColumnLabelMap(fields);
    const typeByKey = this.buildSchemaColumnTypeMap(fields);
    const relationByKey = this.buildSchemaColumnRelationMap(fields);
    const columnIds = new Set<string>();

    for (const field of fields) {
      const id = String(field.id ?? '').trim();
      if (id) {
        columnIds.add(id);
      }
    }

    for (const columnId of this.extractColumnNamesFromRecords(records)) {
      columnIds.add(columnId);
    }

    if (!columnIds.size) {
      return this.getFallbackColumns();
    }

    const columns: ModuleColumnOption[] = Array.from(columnIds).map((id) => {
      const relation =
        relationByKey.get(id) ?? this.inferRelationFromPropertyKey(id);
      return {
        id,
        label: this.resolveColumnDisplayLabel(id, labelByKey.get(id)),
        type: typeByKey.get(id) ?? (relation ? 'select' : undefined),
        relatedEndpoint: relation?.endpoint,
        relatedDisplayKey: relation?.displayKey,
      };
    });

    return this.sortModuleColumns(columns);
  }

  private buildSchemaColumnRelationMap(
    fields: FormField[],
  ): Map<string, { endpoint: string; displayKey?: string }> {
    const relations = new Map<string, { endpoint: string; displayKey?: string }>();

    for (const field of fields) {
      if (field.type !== 'select' && field.type !== 'radio') {
        continue;
      }
      const sourceType = String(field.optionSource?.type ?? '')
        .trim()
        .toLowerCase();
      const endpoint = String(field.optionSource?.endpoint ?? '').trim();
      if ((sourceType !== 'dynamic' && sourceType !== 'api') || !endpoint) {
        continue;
      }

      const displayKey =
        String(field.optionSource?.response?.labelKey ?? '').trim() || 'name';
      const meta = { endpoint, displayKey };

      const id = String(field.id ?? '').trim();
      const name = String(field.name ?? '').trim();
      const fieldKey = String(field.fieldKey ?? '').trim();
      const systemMappingKey = String(field.systemMappingKey ?? '').trim();

      if (id) {
        relations.set(id, meta);
      }
      if (name) {
        relations.set(name, meta);
      }
      if (fieldKey) {
        relations.set(fieldKey, meta);
      }
      if (systemMappingKey) {
        relations.set(systemMappingKey, meta);
      }
    }

    return relations;
  }

  /**
   * Fallback when record keys exist without matching schema optionSource.
   * Maps semantic property names to module endpoints — not concrete record IDs.
   */
  private inferRelationFromPropertyKey(
    columnId: string,
  ): { endpoint: string; displayKey?: string } | undefined {
    const key = String(columnId ?? '')
      .trim()
      .toLowerCase()
      .replace(/-/g, '_');
    if (!key || /^fld_/i.test(key)) {
      return undefined;
    }

    const hints: Array<{ match: RegExp; endpoint: string }> = [
      { match: /(^|_)job_?positions?(_id)?$/, endpoint: 'jobpositions' },
      { match: /(^|_)departments?(_id)?$/, endpoint: 'departments' },
      { match: /(^|_)categor(y|ies)(_id)?$/, endpoint: 'categories' },
      { match: /(^|_)roles?(_id)?$/, endpoint: 'roles' },
      { match: /(^|_)vendors?(_id)?$/, endpoint: 'vendors' },
      { match: /(^|_)items?(_id)?$/, endpoint: 'items' },
      { match: /(^|_)users?(_id)?$/, endpoint: 'users' },
      { match: /(^|_)reporting_?groups?(_id)?$/, endpoint: 'reporting-groups' },
    ];

    for (const hint of hints) {
      if (hint.match.test(key)) {
        return { endpoint: hint.endpoint, displayKey: 'name' };
      }
    }
    return undefined;
  }

  private buildSchemaColumnLabelMap(fields: FormField[]): Map<string, string> {
    const labels = new Map<string, string>();

    for (const field of fields) {
      const label = String(field.label ?? '').trim();
      if (!label) {
        continue;
      }

      const id = String(field.id ?? '').trim();
      const name = String(field.name ?? '').trim();
      const fieldKey = String(field.fieldKey ?? '').trim();
      const systemMappingKey = String(field.systemMappingKey ?? '').trim();

      if (id) {
        labels.set(id, label);
      }
      if (name) {
        labels.set(name, label);
      }
      if (fieldKey) {
        labels.set(fieldKey, label);
      }
      if (systemMappingKey) {
        labels.set(systemMappingKey, label);
      }
    }

    return labels;
  }

  private buildSchemaColumnTypeMap(fields: FormField[]): Map<string, string> {
    const types = new Map<string, string>();

    for (const field of fields) {
      const type = String(field.type ?? '').trim();
      if (!type) {
        continue;
      }

      const id = String(field.id ?? '').trim();
      const name = String(field.name ?? '').trim();
      const fieldKey = String(field.fieldKey ?? '').trim();
      const systemMappingKey = String(field.systemMappingKey ?? '').trim();

      if (id) {
        types.set(id, type);
      }
      if (name) {
        types.set(name, type);
      }
      if (fieldKey) {
        types.set(fieldKey, type);
      }
      if (systemMappingKey) {
        types.set(systemMappingKey, type);
      }
    }

    return types;
  }

  private resolveColumnDisplayLabel(
    columnId: string,
    schemaLabel?: string | null,
  ): string {
    const fromSchema = String(schemaLabel ?? '').trim();
    if (fromSchema) {
      return fromSchema;
    }
    return this.formatColumnLabel(columnId);
  }

  /**
   * Display-only column label. Never returns a raw `fld_…` technical id.
   * Persisted property keys remain the column `id`.
   */
  private formatColumnLabel(columnId: string): string {
    const normalized = String(columnId ?? '').trim();

    if (!normalized) {
      return 'Unnamed property';
    }

    if (/^fld_/i.test(normalized)) {
      return 'Unnamed property';
    }

    return (
      normalized
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\b\w/g, (character) => character.toUpperCase())
        .replace(/\bId\b/g, 'ID') || 'Unnamed property'
    );
  }

  private getFallbackColumns(): ModuleColumnOption[] {
    return ['id', 'name', 'title', 'email', 'phone', 'status'].map((id) => ({
      id,
      label: this.formatColumnLabel(id),
      type:
        id === 'email'
          ? 'email'
          : id === 'id'
            ? 'text'
            : undefined,
    }));
  }

  private sortModuleColumns(columns: ModuleColumnOption[]): ModuleColumnOption[] {
    const orderedIds = this.sortColumnNames(
      new Set(columns.map(column => column.id))
    );
    const columnsById = new Map(columns.map(column => [column.id, column]));

    return orderedIds
      .map(id => columnsById.get(id))
      .filter((column): column is ModuleColumnOption => !!column);
  }

  private resolveModuleEndpoint(moduleSlug: string): string {
    const normalized = this.normalizeSlug(moduleSlug);

    if (MODULE_API_PATHS[normalized]) {
      return MODULE_API_PATHS[normalized];
    }

    return `/${normalized.replace(/-/g, '')}`;
  }

  private extractRecords(response: unknown): Record<string, unknown>[] {
    if (Array.isArray(response)) {
      return response.filter(this.isRecord);
    }

    if (!response || typeof response !== 'object') {
      return [];
    }

    const record = response as Record<string, unknown>;

    for (const key of ['data', 'results', 'items']) {
      const nested = record[key];
      if (Array.isArray(nested)) {
        return nested.filter(this.isRecord);
      }
    }

    return [];
  }

  private readRecordId(record: Record<string, unknown>): string | number | null {
    const id = record['id'] ?? record['_id'];

    if (typeof id === 'string' || typeof id === 'number') {
      return id;
    }

    return null;
  }

  /** Read option value using configured `valueKey` (falls back to id/_id when key is `id`). */
  private readRecordOptionValue(
    record: Record<string, unknown>,
    valueKey: string
  ): string | number | null {
    const fromKey = this.readScalarValue(record, valueKey);

    if (typeof fromKey === 'string' || typeof fromKey === 'number') {
      return fromKey;
    }

    if (valueKey === 'id' || valueKey === '_id') {
      return this.readRecordId(record);
    }

    return null;
  }

  private sortColumnNames(columns: Set<string>): string[] {
    const preferredOrder = ['id', 'name', 'title', 'email', 'phone', 'status'];

    return Array.from(columns).sort((left, right) => {
      const leftIndex = preferredOrder.indexOf(left);
      const rightIndex = preferredOrder.indexOf(right);

      if (leftIndex !== -1 || rightIndex !== -1) {
        if (leftIndex === -1) {
          return 1;
        }

        if (rightIndex === -1) {
          return -1;
        }

        return leftIndex - rightIndex;
      }

      return left.localeCompare(right);
    });
  }

  private isScalarColumnValue(value: unknown): boolean {
    return (
      value == null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    );
  }

  private readScalarValue(
    record: Record<string, unknown>,
    key: string
  ): unknown {
    if (key in record) {
      return record[key];
    }

    const snakeKey = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);

    if (snakeKey in record) {
      return record[snakeKey];
    }

    return undefined;
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  private normalizeSlug(slug: string): string {
    return String(slug ?? '')
      .trim()
      .toLowerCase()
      .replace(/_/g, '-');
  }
}
