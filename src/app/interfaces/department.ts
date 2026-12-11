/** Tenant Department entity (Fixed Setup module). */
export interface Department {
  id: number;
  name: string;
  description?: string | null;
  is_active: boolean;
  job_position_count?: number | null;
  /** Count of Job Positions assigned to this department (when API provides it). */
  positions_count?: number | null;
  positions?: unknown[] | null;
  created_at?: string;
  updated_at?: string;
}

export interface DepartmentListMeta {
  total: number;
  page: number;
  lastPage: number;
}

export interface DepartmentListResponse {
  success?: boolean;
  tenant?: string;
  meta?: DepartmentListMeta;
  data: Department[];
}

export interface DepartmentCreatePayload {
  name: string;
  description?: string;
  is_active: boolean;
}

/** Partial update — send only fields that change. */
export interface DepartmentUpdatePayload {
  name?: string;
  description?: string | null;
  is_active?: boolean;
}

export interface DepartmentListParams {
  page?: number;
  limit?: number;
  search?: string;
  is_active?: boolean;
}

export interface DepartmentSearchParams {
  name?: string;
  description?: string;
  is_active?: boolean;
  limit?: number;
}
