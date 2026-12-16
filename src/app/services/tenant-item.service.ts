import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class TenantItemService {

  private baseUrl = `${environment.tenantApiUrl}/items`;

  constructor(private http: HttpClient) {}

  getItems(
    page: number = 1,
    limit?: number,
    filters: Record<string, unknown> = {},
  ) {
    let params = new HttpParams().set('page', String(page));

    if (limit != null && limit > 0) {
      params = params.set('limit', String(limit));
    }

    for (const [key, value] of Object.entries(filters)) {
      if (value === undefined || value === null || value === '') {
        continue;
      }
      params = params.set(key, String(value));
    }

    return this.http.get<any>(this.baseUrl, { params });
  }

  searchItems(filters: any = {}, limit?: number) {
    const params = new URLSearchParams({
      ...(limit ? { limit: limit.toString() } : {}),
      ...filters
    });
    return this.http.get<any>(
      `${this.baseUrl}/search?${params.toString()}`
    );
  }

  getItemById(id: number) {
    return this.http.get<any>(`${this.baseUrl}/${id}`);
  }

  createItem(payload: any) {
    return this.http.post(this.baseUrl, payload);
  }

  updateItem(id: number, data: any) {
    return this.http.put(`${this.baseUrl}/${id}`, data);
  }

  deleteItem(id: number) {
    return this.http.delete(`${this.baseUrl}/${id}`);
  }

  bulkDeleteItems(ids: number[]) {
    return this.http.delete(`${this.baseUrl}/bulk`, { body: { ids } });
  }
}
