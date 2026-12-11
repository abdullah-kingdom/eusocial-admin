import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  Department,
  DepartmentCreatePayload,
  DepartmentListParams,
  DepartmentListResponse,
  DepartmentSearchParams,
  DepartmentUpdatePayload,
} from '../interfaces/department';

@Injectable({
  providedIn: 'root',
})
export class TenantDepartmentService {
  private readonly baseUrl = `${environment.tenantApiUrl}/departments`;

  constructor(private readonly http: HttpClient) {}

  getDepartments(params: DepartmentListParams = {}): Observable<DepartmentListResponse> {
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

    return this.http.get<DepartmentListResponse>(this.baseUrl, { params: httpParams });
  }

  /**
   * Field-level search. Do not call with an empty filter set.
   * Prefer `getDepartments` when page + search pagination is needed.
   */
  searchDepartments(filters: DepartmentSearchParams = {}): Observable<DepartmentListResponse> {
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

    return this.http.get<DepartmentListResponse>(`${this.baseUrl}/search`, {
      params: httpParams,
    });
  }

  getDepartmentById(id: number): Observable<{ data?: Department } | Department> {
    return this.http.get<{ data?: Department } | Department>(`${this.baseUrl}/${id}`);
  }

  createDepartment(payload: DepartmentCreatePayload): Observable<unknown> {
    return this.http.post(this.baseUrl, payload);
  }

  updateDepartment(id: number, payload: DepartmentUpdatePayload): Observable<unknown> {
    return this.http.put(`${this.baseUrl}/${id}`, payload);
  }

  deleteDepartment(id: number): Observable<unknown> {
    return this.http.delete(`${this.baseUrl}/${id}`);
  }

  bulkDeleteDepartments(ids: number[]): Observable<unknown> {
    return this.http.delete(`${this.baseUrl}/bulk`, { body: { ids } });
  }
}
