import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  ReportingGroup,
  ReportingGroupAssignedItem,
  ReportingGroupCategory,
  ReportingGroupOption,
} from '../interfaces/reporting-group';

interface ReportingGroupApiResponse {
  id: number;
  name: string;
  description?: string;
  isActive?: boolean;
  reportingCategories?: ReportingCategoryApiResponse[];
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

interface ReportingItemApiResponse {
  id: number;
  itemName?: string;
  name?: string;
  [key: string]: unknown;
}

interface ReportingCategoryApiResponse {
  id: number;
  name: string;
  description?: string;
  reportingGroupId?: number;
  items?: ReportingItemApiResponse[];
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

interface ApiResponse<T> {
  data?: T[];
  reportingGroups?: T[];
  [key: string]: unknown;
}

@Injectable({ providedIn: 'root' })
export class ReportingGroupService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.tenantApiUrl}/reporting-groups`;
  private readonly categoriesBaseUrl = `${environment.tenantApiUrl}/reporting-categories`;

  private readonly groupsSignal = signal<ReportingGroup[]>([]);

  readonly groups = this.groupsSignal.asReadonly();

  /**
   * Fetch reporting groups from the API.
   * Default limit stays high for option-cache callers (Item form / login reload).
   * Listing pages pass an explicit page size (same meta shape as Users/Items/Vendors).
   */
  loadGroups(
    page = 1,
    limit = 500,
    search = '',
  ): Observable<{
    groups: ReportingGroup[];
    meta: { page: number; lastPage: number; total: number };
  }> {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    const query = search.trim();
    if (query) {
      params.set('search', query);
    }

    return this.http.get(`${this.baseUrl}?${params.toString()}`).pipe(
      map((response) => {
        const raw = this.extractGroups(response);
        const groups = raw.map((g) => this.normalizeGroup(g));
        const meta = this.extractListMeta(response, page, groups.length);
        return { groups, meta };
      }),
      tap(({ groups }) => {
        this.groupsSignal.set(groups);
      }),
    );
  }

  getGroups(): ReportingGroup[] {
    return this.groupsSignal();
  }

  getGroupById(id: string): ReportingGroup | undefined {
    return this.groupsSignal().find((group) => group.id === id);
  }

  createGroup(name: string): Observable<unknown> {
    return this.http.post(this.baseUrl, { name });
  }

  /**
   * Insert a newly created group at the top of the in-memory listing without reloading.
   * Returns false when the create response cannot be normalized (caller may reload).
   */
  tryAppendCreatedGroup(response: unknown, fallbackName: string): boolean {
    const raw = this.extractSingleGroup(response);
    if (!raw || raw.id == null || String(raw.id).trim() === '') {
      return false;
    }

    const group = this.normalizeGroup({
      ...raw,
      name: raw.name || fallbackName,
    });

    this.groupsSignal.update((current) => {
      const without = current.filter((item) => item.id !== group.id);
      return [group, ...without];
    });

    return true;
  }

  /**
   * Move a group matching id or name to the top of the current listing.
   * Used after a server reload so API sort order does not leave a new group at the bottom.
   */
  promoteGroupToTop(idOrName: string): boolean {
    const needle = idOrName.trim().toLowerCase();
    if (!needle) {
      return false;
    }

    let moved = false;
    this.groupsSignal.update((current) => {
      const index = current.findIndex(
        (item) =>
          item.id.toLowerCase() === needle ||
          item.name.trim().toLowerCase() === needle,
      );
      if (index <= 0) {
        moved = index === 0;
        return current;
      }
      const group = current[index];
      moved = true;
      return [group, ...current.slice(0, index), ...current.slice(index + 1)];
    });

    return moved;
  }

  updateGroup(id: string, name: string): Observable<unknown> {
    return this.http.put(`${this.baseUrl}/${id}`, { name });
  }

  deleteGroup(id: string): Observable<unknown> {
    return this.http.delete(`${this.baseUrl}/${id}`);
  }

  addCategory(reportingGroupId: string, name: string): Observable<unknown> {
    return this.http.post(this.categoriesBaseUrl, {
      reportingGroupId: Number(reportingGroupId),
      name,
    });
  }

  updateCategory(categoryId: string, name: string): Observable<unknown> {
    return this.http.put(`${this.categoriesBaseUrl}/${categoryId}`, { name });
  }

  deleteCategory(categoryId: string): Observable<unknown> {
    return this.http.delete(`${this.categoriesBaseUrl}/${categoryId}`);
  }

  assignItemsToCategory(categoryId: string, itemIds: (number | string)[]): Observable<unknown> {
    return this.http.post(`${this.categoriesBaseUrl}/${categoryId}/items`, {
      itemIds: itemIds.map(Number),
    });
  }

  removeItemsFromCategory(categoryId: string, itemIds: (number | string)[]): Observable<unknown> {
    return this.http.delete(`${this.categoriesBaseUrl}/${categoryId}/items`, {
      body: { itemIds: itemIds.map(Number) },
    });
  }

  /** Flattened categories for Item form multi-select (value = category id). */
  getCategoryOptions(): ReportingGroupOption[] {
    const options: ReportingGroupOption[] = [];

    for (const group of this.groupsSignal()) {
      for (const category of group.categories) {
        options.push({
          id: category.id,
          name: category.name,
          label: `${group.name} / ${category.name}`,
          value: category.id,
          groupId: group.id,
          groupName: group.name,
        });
      }
    }

    return options;
  }

  /**
   * Returns a `{ data: [...] }` payload when the endpoint targets reporting groups,
   * otherwise null so callers fall through to the real API.
   */
  tryGetApiResponse(endpoint?: string | null): { data: ReportingGroupOption[] } | null {
    if (!this.isReportingGroupsEndpoint(endpoint)) {
      return null;
    }

    return { data: this.getCategoryOptions() };
  }

  /** Observable wrapper for form option loaders (API-shaped). */
  getApiResponse$(endpoint?: string | null): Observable<{ data: ReportingGroupOption[] } | null> {
    const result = this.tryGetApiResponse(endpoint);
    return new Observable((subscriber) => {
      subscriber.next(result);
      subscriber.complete();
    });
  }

  /** Records shaped for DynamicModuleOptionsService. */
  getModuleRecords(): Record<string, unknown>[] {
    return this.getCategoryOptions().map((option) => ({
      id: option.id,
      name: option.name,
      label: option.label,
      value: option.value,
      groupId: option.groupId,
      groupName: option.groupName,
    }));
  }

  /** Re-hydrate after slug changes (e.g. login as another tenant). */
  reload(): void {
    this.loadGroups().subscribe({
      error: () => {
        this.groupsSignal.set([]);
      },
    });
  }

  isReportingGroupsEndpoint(endpoint?: string | null): boolean {
    if (!endpoint) {
      return false;
    }

    const normalized = endpoint
      .trim()
      .toLowerCase()
      .replace(/^\/+/, '')
      .split('?')[0]
      .replace(/\/+$/, '')
      .replace(/_/g, '-');

    return (
      normalized === 'reporting-groups' ||
      normalized === 'reporting-group' ||
      normalized === 'reportinggroups'
    );
  }

  private extractGroups(response: unknown): ReportingGroupApiResponse[] {
    if (Array.isArray(response)) {
      return response as ReportingGroupApiResponse[];
    }

    if (!response || typeof response !== 'object') {
      return [];
    }

    const record = response as ApiResponse<ReportingGroupApiResponse>;

    for (const key of ['reportingGroups', 'data', 'results', 'items']) {
      const nested = record[key];
      if (Array.isArray(nested)) {
        return nested as ReportingGroupApiResponse[];
      }
    }

    return [];
  }

  private extractListMeta(
    response: unknown,
    requestedPage: number,
    pageCount: number,
  ): { page: number; lastPage: number; total: number } {
    const fallback = {
      page: requestedPage,
      lastPage: 1,
      total: pageCount,
    };

    if (!response || typeof response !== 'object') {
      return fallback;
    }

    const record = response as Record<string, unknown>;
    const meta =
      record['meta'] && typeof record['meta'] === 'object'
        ? (record['meta'] as Record<string, unknown>)
        : record;

    const page = Number(meta['page'] ?? meta['current_page'] ?? requestedPage);
    const lastPage = Number(
      meta['lastPage'] ?? meta['last_page'] ?? meta['totalPages'] ?? 1,
    );
    const total = Number(meta['total'] ?? meta['totalCount'] ?? pageCount);

    return {
      page: Number.isFinite(page) && page > 0 ? page : requestedPage,
      lastPage: Number.isFinite(lastPage) && lastPage > 0 ? lastPage : 1,
      total: Number.isFinite(total) && total >= 0 ? total : pageCount,
    };
  }

  private extractSingleGroup(response: unknown): ReportingGroupApiResponse | null {
    if (!response || typeof response !== 'object') {
      return null;
    }

    if (Array.isArray(response)) {
      const first = response[0];
      return first && typeof first === 'object'
        ? (first as ReportingGroupApiResponse)
        : null;
    }

    const record = response as Record<string, unknown>;

    if (record['id'] != null) {
      return record as ReportingGroupApiResponse;
    }

    for (const key of ['data', 'reportingGroup', 'group', 'reportingGroups']) {
      const nested = record[key];
      if (Array.isArray(nested) && nested[0] && typeof nested[0] === 'object') {
        return nested[0] as ReportingGroupApiResponse;
      }
      if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
        const nestedRecord = nested as Record<string, unknown>;
        if (nestedRecord['id'] != null) {
          return nested as ReportingGroupApiResponse;
        }
        if (
          nestedRecord['data'] &&
          typeof nestedRecord['data'] === 'object' &&
          !Array.isArray(nestedRecord['data'])
        ) {
          return nestedRecord['data'] as ReportingGroupApiResponse;
        }
      }
    }

    return null;
  }

  private normalizeGroup(raw: ReportingGroupApiResponse): ReportingGroup {
    return {
      id: String(raw.id ?? ''),
      name: String(raw.name || 'Untitled Group'),
      categories: Array.isArray(raw.reportingCategories)
        ? raw.reportingCategories.map((c) => this.normalizeCategory(c))
        : [],
      createdAt: raw.createdAt || '',
      updatedAt: raw.updatedAt || '',
    };
  }

  private normalizeCategory(raw: ReportingCategoryApiResponse): ReportingGroupCategory {
    return {
      id: String(raw.id ?? ''),
      name: String(raw.name || 'Untitled Category'),
      items: Array.isArray(raw.items)
        ? this.uniqueItems(
            raw.items.map((item) => ({
              id: item.id,
              name: String(item.itemName || item.name || `Item ${item.id}`),
            }))
          )
        : [],
    };
  }

  private uniqueItems(items: ReportingGroupAssignedItem[]): ReportingGroupAssignedItem[] {
    const seen = new Set<string>();
    const result: ReportingGroupAssignedItem[] = [];

    for (const item of items) {
      const key = String(item.id);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      result.push({ id: item.id, name: String(item.name || `Item ${item.id}`) });
    }

    return result;
  }
}
