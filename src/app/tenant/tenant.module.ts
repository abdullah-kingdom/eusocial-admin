import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms'; // ✅ IMPORTANT
import { NgSelectModule } from '@ng-select/ng-select';
import { ReactiveFormsModule } from '@angular/forms';
import { SharedModule } from '../shared/shared.module';


import { TenantRoutingModule } from './tenant-routing.module';
import { TenantLayoutComponent } from './tenant-layout/tenant-layout.component';
import { TenantSidebarComponent } from './tenant-sidebar/tenant-sidebar.component';
import { TenantTopbarComponent } from './tenant-topbar/tenant-topbar.component';
import { UserDashboardComponent } from './pages/user-dashboard/user-dashboard.component';
import { EmployeeDashboardComponent } from './pages/employee/employee-dashboard/employee-dashboard.component';
import { TenantAdminDashboardComponent } from './pages/user-dashboard/tenant-admin-dashboard.component';
import { SetupJobPositionComponent } from './pages/setup/Job-Positions/setup-job-position/setup-job-position.component';
import { TenantLoginComponent } from './tenant-login/tenant-login.component';
import { SetupVendorComponent } from './pages/setup/Vendor/setup-vendor/setup-vendor.component';
import { SetupReportingGroup } from './pages/setup/setup-reporting-group/setup-reporting-group';
import { SetupItemsListing } from './pages/setup/Items/setup-items-listing/setup-items-listing';
import { SetupItemComponent } from './pages/setup/Items/setup-item/setup-item.component';
import { SetupUserComponent } from './pages/setup/Users/setup-user/setup-user.component';
import { SetupUsersListing } from './pages/setup/Users/setup-users-listing/setup-users-listing';
import { SetupJobPositionListingComponent } from './pages/setup/Job-Positions/setup-job-position-listing/setup-job-position-listing.component';
import { SetupDepartmentListingComponent } from './pages/setup/Departments/setup-department-listing/setup-department-listing.component';
import { SetupDepartmentComponent } from './pages/setup/Departments/setup-department/setup-department.component';
import { SetupCategoryListingComponent } from './pages/setup/Categories/setup-category-listing/setup-category-listing.component';
import { SetupCategoryComponent } from './pages/setup/Categories/setup-category/setup-category.component';
import { LocationComponent } from './pages/extra-management/location/location.component';
import { LocationListingComponent } from './pages/extra-management/location-listing/location-listing.component';
import { SetupVendorsListing } from './pages/setup/Vendor/setup-vendors-listing/setup-vendors-listing';
import { TenantForgotPasswordComponent } from './tenant-forgot-password/tenant-forgot-password.component';
import { TenantResetPasswordComponent } from './tenant-reset-password/tenant-reset-password.component';
import { RoleComponent } from './pages/setup/Roles/role/role.component';
import { RoleListingComponent } from './pages/setup/Roles/role-listing/role-listing.component';
import { RouterModule } from '@angular/router';
import { FormEditorCoreModule } from './forms/form-editor-core.module';
import { SetupFormLayoutCanvasComponent } from './forms/components/setup-form-layout-canvas/setup-form-layout-canvas.component';
import { SetupEntityHeaderComponent } from './pages/setup/shared/setup-entity-header/setup-entity-header.component';
import { SetupFormBuilderHeaderComponent } from './pages/setup/shared/setup-form-builder-header/setup-form-builder-header.component';
import { TenantProfileComponent } from './pages/profile/tenant-profile.component';



@NgModule({
  declarations: [
    TenantLayoutComponent,
    TenantSidebarComponent,
    TenantTopbarComponent,
    UserDashboardComponent,
    SetupUserComponent,
    SetupUsersListing,
    SetupJobPositionComponent,
    SetupJobPositionListingComponent,
    SetupDepartmentListingComponent,
    SetupDepartmentComponent,
    SetupCategoryListingComponent,
    SetupCategoryComponent,
    TenantLoginComponent,
    TenantForgotPasswordComponent,
    TenantResetPasswordComponent,
    SetupVendorComponent,
    SetupVendorsListing,
    SetupItemsListing,
    SetupItemComponent,
    SetupReportingGroup,
    TenantProfileComponent,
    LocationComponent,
    LocationListingComponent,
    RoleComponent,
    RoleListingComponent,
  ],
  imports: [
    CommonModule,
    TenantRoutingModule,
    FormsModule,
    NgSelectModule,
    ReactiveFormsModule,
    SharedModule,
    RouterModule,
    FormEditorCoreModule,
    SetupFormLayoutCanvasComponent,
    SetupEntityHeaderComponent,
    SetupFormBuilderHeaderComponent,
    EmployeeDashboardComponent,
    TenantAdminDashboardComponent,
  ],
    exports: [
    SetupUserComponent,
    SetupJobPositionComponent,
  ]
})
export class TenantModule { }
