import { of, throwError } from 'rxjs';
import { SetupJobPositionComponent } from './setup-job-position.component';

describe('SetupJobPositionComponent', () => {
  const catalog = {
    data: [
      {
        module: { name: 'Users' },
        permissions: [
          { id: 1, name: 'View' },
          { id: 2, name: 'Create' },
        ],
      },
    ],
  };

  function setup(routeId: string | null, updateError = false) {
    const calls: string[] = [];
    const service = {
      getPermissions: () => of(catalog),
      getJobPositionById: () =>
        of({
          data: {
            name: 'General Manager',
            permissionIds: [1, 99],
            users: [{ name: 'Ana Diaz' }],
          },
        }),
      createJobPosition: (payload: { name: string; permissionIds: number[] }) => {
        calls.push(`create:${JSON.stringify(payload)}`);
        return of({ data: { id: 9 } });
      },
      updateJobPosition: (id: number, payload: { name: string; permissionIds: number[] }) => {
        calls.push(`update:${id}:${JSON.stringify(payload)}`);
        return updateError
          ? throwError(() => ({ error: { message: 'Failed to save permissions' } }))
          : of({});
      },
    };
    const departmentService = {
      getDepartments: () => of({ data: [] }),
    };
    const router = { navigate: jasmine.createSpy('navigate') };
    const route = { snapshot: { paramMap: { get: () => routeId } } };
    const toastr = {
      error: jasmine.createSpy('error'),
      success: jasmine.createSpy('success'),
    };
    const component = new SetupJobPositionComponent(
      service as never,
      departmentService as never,
      router as never,
      route as never,
      toastr as never,
    );
    component.ngOnInit();
    return { component, calls, router, toastr };
  }

  it('loads the permission matrix on create and saves name plus permissions in one action', () => {
    const { component, calls, router, toastr } = setup(null);

    expect(component.pageTitle).toBe('Add job position');
    expect(component.permissionModules.length).toBe(1);
    expect(component.isEditMode).toBeFalse();

    component.savePermissions();
    expect(toastr.error).toHaveBeenCalledWith('Job title is required');
    expect(calls.length).toBe(0);

    component.jobTitle = '  Manager  ';
    component.savePermissions();
    expect(toastr.error).toHaveBeenCalledWith('Please select at least one permission');
    expect(calls.length).toBe(0);

    component.togglePermission(1, true);
    component.togglePermission(2, true);
    component.savePermissions();

    expect(calls[0]).toBe('create:{"name":"Manager","permissionIds":[]}');
    expect(calls[1]).toBe('update:9:{"name":"Manager","permissionIds":[1,2]}');
    expect(toastr.success).toHaveBeenCalledWith('Job Position created successfully');
    expect(router.navigate).toHaveBeenCalledWith(['/job-position']);
  });

  it('prepopulates an existing job and updates without creating another record', () => {
    const { component, calls, toastr } = setup('4');

    expect(component.isEditMode).toBeTrue();
    expect(component.pageTitle).toBe('Edit job position');
    expect(component.jobTitle).toBe('General Manager');
    expect(component.assignedPeople).toEqual(['Ana Diaz']);
    expect(component.selectedPermissionIds).toEqual([1]);

    component.jobTitle = 'General Manager';
    component.savePermissions();

    expect(calls.some((call) => call.startsWith('create:'))).toBeFalse();
    expect(calls).toEqual(['update:4:{"name":"General Manager","permissionIds":[1]}']);
    expect(toastr.success).toHaveBeenCalledWith('Job Position permissions updated successfully');
  });

  it('keeps the created id when the permission update fails so a retry does not duplicate the job', () => {
    const { component, calls } = setup(null, true);

    component.jobTitle = 'Manager';
    component.selectedPermissionIds = [1];
    component.savePermissions();

    expect(calls[0]).toContain('create:');
    expect(calls[1]).toContain('update:9:');
    expect(component['selectedJobId']).toBe(9);

    component.savePermissions();
    expect(calls.filter((call) => call.startsWith('create:')).length).toBe(1);
    expect(calls.filter((call) => call.startsWith('update:')).length).toBe(2);
  });
});
