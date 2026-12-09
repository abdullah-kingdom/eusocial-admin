import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { SetupJobPositionListingComponent } from './setup-job-position-listing.component';
import { TenantPermissionService } from '../../../../../services/tenant-permission.service';

describe('SetupJobPositionListingComponent delete confirmation', () => {
  function create() {
    const deletedIds: number[] = [];
    const service = {
      getJobPositions: () => of({ data: [], meta: { total: 0, page: 1, lastPage: 1 } }),
      searchJobPositions: () => of({ data: [], meta: { total: 0, page: 1, lastPage: 1 } }),
      deleteJobPosition: (id: number) => {
        deletedIds.push(id);
        return of({});
      },
      bulkDeleteJobPositions: () => of({}),
    };
    const router = { navigate: jasmine.createSpy('navigate') };
    const toastr = { success: jasmine.createSpy('success'), error: jasmine.createSpy('error') };


    TestBed.configureTestingModule({
      providers: [
        { provide: TenantPermissionService, useValue: { hasPermissionName: () => true } },
      ],
    });

    const component = TestBed.runInInjectionContext(
      () =>
        new SetupJobPositionListingComponent(
          service as never,
          router as never,
          toastr as never,
        ),
    );

    return { component, deletedIds };
  }

  afterEach(() => TestBed.resetTestingModule());

  it('opens the shared confirmation with the job name and does not delete yet', () => {
    const { component, deletedIds } = create();

    component.openDeleteConfirm({ id: 4, name: 'Line cook' });

    expect(component.showDeleteConfirmModal).toBeTrue();
    expect(component.deleteConfirmDescription).toBe(
      'Are you sure you want to delete "Line cook"? This action cannot be undone.',
    );
    expect(deletedIds).toEqual([]);
  });

  it('closes on cancel without calling the delete API', () => {
    const { component, deletedIds } = create();

    component.openDeleteConfirm({ id: 4, name: 'Line cook' });
    component.closeDeleteConfirmModal();

    expect(component.showDeleteConfirmModal).toBeFalse();
    expect(deletedIds).toEqual([]);
  });

  it('deletes only after confirmation', () => {
    const { component, deletedIds } = create();

    component.openDeleteConfirm({ id: 4, name: 'Line cook' });
    component.onConfirmDelete();

    expect(component.showDeleteConfirmModal).toBeFalse();
    expect(deletedIds).toEqual([4]);
  });
});
