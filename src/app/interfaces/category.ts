/** Tenant Category entity (Fixed Setup module). */
export interface Category {
  id: number;
  name: string;
  description?: string | null;
  is_active: boolean;
  /** Count of Items assigned to this category (when API provides it). */
  items_count?: number | null;
  item_count?: number | null;
  items?: unknown[] | null;
  created_at?: string;
  updated_at?: string;
}

export interface CategoryListMeta {
  total: number;
  page: number;
  lastPage: number;
}

export interface CategoryListResponse {
  success?: boolean;
  tenant?: string;
  meta?: CategoryListMeta;
  data: Category[];
}

export interface CategoryCreatePayload {
  name: string;
  description?: string;
  is_active: boolean;
}

/** Partial update — send only fields that change. */
export interface CategoryUpdatePayload {
  name?: string;
  description?: string | null;
  is_active?: boolean;
}

export interface CategoryListParams {
  page?: number;
  limit?: number;
  search?: string;
  is_active?: boolean;
}

export interface CategorySearchParams {
  name?: string;
  description?: string;
  is_active?: boolean;
  limit?: number;
}
