import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ReportingGroup } from '../../../../interfaces/reporting-group';
import { ReportingGroupService } from '../../../../services/reporting-group.service';
import { TenantItemService } from '../../../../services/tenant-item.service';
import { TenantPermissionService } from '../../../../services/tenant-permission.service';
import { FormStorageService } from '../../../forms/services/form-storage.service';
import { ToastrService } from 'ngx-toastr';
import { SetupReportingGroup } from './setup-reporting-group';

describe('SetupReportingGroup listing actions', () => {
  function create() {
    const groups = signal<ReportingGroup[]>([
      {
        id: '1',
        name: 'Dairy',
        createdAt: '',
        updatedAt: '',
        categories: [
          {
            id: 'c1',
            name: 'Milk',
            items: [
              { id: 10, name: 'Whole milk' },
              { id: 11, name: 'Skim milk' },
            ],
          },
        ],
      },
      {
        id: '2',
        name: 'Produce',
        createdAt: '',
        updatedAt: '',
        categories: [],
      },
    ]);

    const service = {
      groups: groups.asReadonly(),
      loadGroups: jasmine
        .createSpy('loadGroups')
        .and.callFake((page = 1, _limit = 15, _search = '') =>
          of({
            groups: groups(),
            meta: {
              page,
              lastPage: Math.max(1, Number(page) || 1),
              total: groups().length,
            },
          }),
        ),
      createGroup: jasmine
        .createSpy('createGroup')
        .and.returnValue(of({ id: 3, name: 'Seafood', reportingCategories: [] })),
      tryAppendCreatedGroup: jasmine
        .createSpy('tryAppendCreatedGroup')
        .and.callFake((response: { id?: number; name?: string }, fallbackName: string) => {
          const group = {
            id: String(response?.id ?? '3'),
            name: response?.name || fallbackName,
            categories: [] as ReportingGroup['categories'],
            createdAt: '',
            updatedAt: '',
          };
          groups.update((current) => [
            group,
            ...current.filter((item) => item.id !== group.id),
          ]);
          return true;
        }),
      promoteGroupToTop: jasmine
        .createSpy('promoteGroupToTop')
        .and.callFake((idOrName: string) => {
          const needle = idOrName.trim().toLowerCase();
          groups.update((current) => {
            const index = current.findIndex(
              (item) =>
                item.id.toLowerCase() === needle ||
                item.name.trim().toLowerCase() === needle,
            );
            if (index <= 0) {
              return current;
            }
            const group = current[index];
            return [group, ...current.slice(0, index), ...current.slice(index + 1)];
          });
          return true;
        }),
      updateGroup: jasmine.createSpy('updateGroup').and.returnValue(of({})),
      deleteGroup: jasmine.createSpy('deleteGroup').and.returnValue(of({})),
      addCategory: jasmine.createSpy('addCategory').and.returnValue(of({})),
      updateCategory: jasmine.createSpy('updateCategory').and.returnValue(of({})),
      deleteCategory: jasmine.createSpy('deleteCategory').and.returnValue(of({})),
      removeItemsFromCategory: jasmine.createSpy('removeItemsFromCategory').and.returnValue(of({})),
    };
    const toastr = {
      success: jasmine.createSpy('success'),
      error: jasmine.createSpy('error'),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: ReportingGroupService, useValue: service },
        { provide: TenantItemService, useValue: { getItems: () => of({ data: [] }) } },
        { provide: FormStorageService, useValue: { loadForm: () => of(null) } },
        { provide: ToastrService, useValue: toastr },
        { provide: TenantPermissionService, useValue: { hasPermissionName: () => true } },
      ],
    });

    const component = TestBed.runInInjectionContext(() => new SetupReportingGroup());
    return { component, service, toastr, groups };
  }

  afterEach(() => TestBed.resetTestingModule());

  it('resets to page 1 and reloads when searching groups', () => {
    const { component, service } = create();

    component.onGroupSearchChange('prod');

    expect(component.groupSearch()).toBe('prod');
    expect(component.page()).toBe(1);
    expect(service.loadGroups).toHaveBeenCalledWith(1, component.pageSizeValue(), 'prod');
  });

  it('navigates pages with the shared pagination controls', () => {
    const { component, service } = create();
    component.page.set(2);
    component.lastPage.set(3);
    service.loadGroups.calls.reset();

    component.nextPage();
    expect(service.loadGroups).toHaveBeenCalledWith(3, component.pageSizeValue(), '');
    expect(component.page()).toBe(3);

    component.prevPage();
    expect(service.loadGroups).toHaveBeenCalledWith(2, component.pageSizeValue(), '');
    expect(component.page()).toBe(2);
  });

  it('counts assigned items and labels an empty count as None', () => {
    const { component, groups } = create();
    const dairy = groups()[0];

    expect(component.groupItemCount(dairy)).toBe(2);
    expect(component.countLabel(2, 'item', 'items')).toBe('2 items');
    expect(component.countLabel(0, 'vendor', 'vendors')).toBe('None');
    expect(component.vendorLabel(dairy)).toBe('None');
  });

  it('creates a group from the inline name and rejects a blank name', () => {
    const { component, service, toastr, groups } = create();

    component.openCreateGroup();
    component.modalName.set('   ');
    component.saveModal();

    expect(service.createGroup).not.toHaveBeenCalled();
    expect(toastr.error).toHaveBeenCalled();

    component.modalName.set('Seafood');
    component.saveModal();

    expect(service.createGroup).toHaveBeenCalledWith('Seafood');
    expect(service.tryAppendCreatedGroup).toHaveBeenCalled();
    expect(service.loadGroups).not.toHaveBeenCalled();
    expect(toastr.success).toHaveBeenCalledWith('Reporting group created');
    expect(groups().map((group) => group.name)[0]).toBe('Seafood');
  });

  it('edits a group through the existing update call', () => {
    const { component, service, groups } = create();

    component.openEditGroup(groups()[0]);
    expect(component.modalMode()).toBe('edit-group');
    expect(component.modalName()).toBe('Dairy');

    component.modalName.set('Dairy goods');
    component.saveModal();

    expect(service.updateGroup).toHaveBeenCalledWith('1', 'Dairy goods');
  });

  it('adds a sub-group through the existing category create call', () => {
    const { component, service, groups } = create();

    component.openAddCategory(groups()[0]);
    expect(component.isGroupExpanded('1')).toBeTrue();
    expect(component.modalMode()).toBe('add-category');

    component.modalName.set('Oatmilk');
    component.saveModal();

    expect(service.addCategory).toHaveBeenCalledWith('1', 'Oatmilk');
  });

  it('deletes a group only after confirmation and leaves it in place on cancel', () => {
    const { component, service, groups } = create();
    const group = groups()[1];

    component.confirmDeleteGroup(group);
    expect(component.showDeleteConfirm()).toBeTrue();
    expect(service.deleteGroup).not.toHaveBeenCalled();

    component.closeDeleteConfirm();
    expect(component.showDeleteConfirm()).toBeFalse();
    expect(service.deleteGroup).not.toHaveBeenCalled();

    component.confirmDeleteGroup(group);
    component.onConfirmDelete();

    expect(service.deleteGroup).toHaveBeenCalledWith('2');
  });
});
