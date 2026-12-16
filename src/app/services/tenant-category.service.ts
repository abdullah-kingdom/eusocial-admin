import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  Category,
  CategoryCreatePayload,
  CategoryListParams,
  CategoryListResponse,
  CategorySearchParams,
  CategoryUpdatePayload,
} from '../interfaces/category';

@Injectable({
  providedIn: 'root',
})
export class TenantCategoryService {
  private readonly baseUrl = `${environment.tenantApiUrl}/categories`;

  constructor(private readonly http: HttpClient) {}

  getCategories(params: CategoryListParams = {}): Observable<CategoryListResponse> {
    let httpParams = new HttpParams();

    const page = params.page ?? 1;
    httpParams = httpParams.set('page', String(page));

    if (params.limit != null && params.limit > 0) {
      httpParams = httpParams.set('limit', String(params.limit));
    }

    const search = String(params.search ?? '').trim();
    if (search) {
      httpParams = httpParams.set('search', search);
    }

    if (typeof params.is_active === 'boolean') {
      httpParams = httpParams.set('is_active', String(params.is_active));
    }

    return this.http.get<CategoryListResponse>(this.baseUrl, { params: httpParams });
  }

  /**
   * Field-level search. Do not call with an empty filter set.
   * Prefer `getCategories` when page + search pagination is needed.
   */
  searchCategories(filters: CategorySearchParams = {}): Observable<CategoryListResponse> {
    let httpParams = new HttpParams();
    const limit = filters.limit ?? 15;
    httpParams = httpParams.set('limit', String(limit));

    const name = String(filters.name ?? '').trim();
    if (name) {
      httpParams = httpParams.set('name', name);
    }

    const description = String(filters.description ?? '').trim();
    if (description) {
      httpParams = httpParams.set('description', description);
    }

    if (typeof filters.is_active === 'boolean') {
      httpParams = httpParams.set('is_active', String(filters.is_active));
    }

    return this.http.get<CategoryListResponse>(`${this.baseUrl}/search`, {
      params: httpParams,
    });
  }

  getCategoryById(id: number): Observable<{ data?: Category } | Category> {
    return this.http.get<{ data?: Category } | Category>(`${this.baseUrl}/${id}`);
  }

  createCategory(payload: CategoryCreatePayload): Observable<unknown> {
    return this.http.post(this.baseUrl, payload);
  }

  updateCategory(id: number, payload: CategoryUpdatePayload): Observable<unknown> {
    return this.http.put(`${this.baseUrl}/${id}`, payload);
  }

  deleteCategory(id: number): Observable<unknown> {
    return this.http.delete(`${this.baseUrl}/${id}`);
  }

  bulkDeleteCategories(ids: number[]): Observable<unknown> {
    return this.http.delete(`${this.baseUrl}/bulk`, { body: { ids } });
  }
}
