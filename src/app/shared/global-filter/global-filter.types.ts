export type GlobalFilterValue = Record<string, unknown>;

export interface GlobalFilterOption {
  id?: number | string;
  name?: string;
  label?: string;
  value?: unknown;
}

export interface GlobalFilterHierarchicalChild {
  id: string;
  name: string;
}

export interface GlobalFilterHierarchicalGroup {
  id: string;
  name: string;
  children: GlobalFilterHierarchicalChild[];
}

export interface GlobalFilterField {
  key: string;
  label: string;
  type?: string;
  placeholder?: string;
  options?: any[];
  loading?: boolean;
  /**
   * When true, the select trigger shows only the placeholder / selected value
   * (e.g. "All statuses") without a "Label:" prefix.
   */
  standaloneSelect?: boolean;
  /**
   * Parent/child options for `hierarchicalSelect` filters
   * (e.g. Reporting Group → Subgroup).
   */
  hierarchicalGroups?: GlobalFilterHierarchicalGroup[];
  /** Dynamic module endpoint used to identify location fields (states/cities). */
  endpoint?: string;
  labelKey?: string;
  valueKey?: string;
}

export type FilterLocationKind = 'countries' | 'states' | 'cities';

export interface FilterLocationFields {
  country: GlobalFilterField | null;
  state: GlobalFilterField | null;
  city: GlobalFilterField | null;
}
