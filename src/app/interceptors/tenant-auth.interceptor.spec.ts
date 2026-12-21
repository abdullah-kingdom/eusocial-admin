import { HTTP_INTERCEPTORS, HttpClient } from '@angular/common/http';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { environment } from '../../environments/environment';
import { PortalService } from '../services/portal.service';
import { TenantSessionService } from '../services/tenant-session.service';
import { TenantAuthInterceptor } from './tenant-auth.interceptor';

describe('TenantAuthInterceptor session expiry', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let router: jasmine.SpyObj<Router>;
  let toastr: jasmine.SpyObj<ToastrService>;
  let session: TenantSessionService;

  const tenantUrl = `${environment.tenantApiUrl}/users`;
  const expiredBody = {
    message: 'User not authenticated for this tenant',
    error: 'Forbidden',
    statusCode: 403,
  };

  beforeEach(() => {
    localStorage.clear();
    router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    router.navigate.and.resolveTo(true);
    toastr = jasmine.createSpyObj<ToastrService>('ToastrService', ['error']);

    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        TenantSessionService,
        { provide: Router, useValue: router },
        { provide: ToastrService, useValue: toastr },
        {
          provide: PortalService,
          useValue: { tenantSlug: 'folio3' },
        },
        {
          provide: HTTP_INTERCEPTORS,
          useClass: TenantAuthInterceptor,
          multi: true,
        },
      ],
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    session = TestBed.inject(TenantSessionService);
    session.setSession('token-1', 'folio3', { id: 1 });
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  function flushExpired(url = tenantUrl): void {
    http.get(url).subscribe({ error: () => undefined });
    httpMock.expectOne(url).flush(expiredBody, {
      status: 403,
      statusText: 'Forbidden',
    });
  }

  it('clears the tenant session, toasts, and navigates to login on the expiry 403', () => {
    flushExpired();

    expect(session.getToken()).toBeNull();
    expect(localStorage.getItem('tenant_user')).toBeNull();
    expect(toastr.error).toHaveBeenCalledOnceWith(
      'Session is expired please login again',
    );
    expect(router.navigate).toHaveBeenCalledOnceWith(['/login'], {
      replaceUrl: true,
    });
  });

  it('handles simultaneous expiry responses only once', () => {
    http.get(tenantUrl).subscribe({ error: () => undefined });
    http.get(`${environment.tenantApiUrl}/items`).subscribe({ error: () => undefined });

    httpMock.expectOne(tenantUrl).flush(expiredBody, {
      status: 403,
      statusText: 'Forbidden',
    });
    httpMock.expectOne(`${environment.tenantApiUrl}/items`).flush(expiredBody, {
      status: 403,
      statusText: 'Forbidden',
    });

    expect(toastr.error).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledTimes(1);
  });

  it('does not log out for a permission 403', () => {
    http.get(tenantUrl).subscribe({ error: () => undefined });
    httpMock.expectOne(tenantUrl).flush(
      { message: 'Insufficient permissions', error: 'Forbidden', statusCode: 403 },
      { status: 403, statusText: 'Forbidden' },
    );

    expect(session.getToken()).toBe('token-1');
    expect(router.navigate).not.toHaveBeenCalled();
    expect(toastr.error).toHaveBeenCalledOnceWith('You do not have permission');
  });

  it('handles expiry again after the user logs back in', () => {
    flushExpired();
    expect(router.navigate).toHaveBeenCalledTimes(1);

    session.setSession('token-2', 'folio3', { id: 1 });
    flushExpired();

    expect(session.getToken()).toBeNull();
    expect(router.navigate).toHaveBeenCalledTimes(2);
    expect(toastr.error).toHaveBeenCalledTimes(2);
  });

  it('reads a stringified expiry body', () => {
    http.get(tenantUrl).subscribe({ error: () => undefined });
    httpMock.expectOne(tenantUrl).flush(JSON.stringify(expiredBody), {
      status: 403,
      statusText: 'Forbidden',
    });

    expect(session.getToken()).toBeNull();
    expect(router.navigate).toHaveBeenCalled();
  });

  it('runs login navigation inside NgZone', () => {
    const ngZone = TestBed.inject(NgZone);
    spyOn(ngZone, 'run').and.callThrough();

    flushExpired();

    expect(ngZone.run).toHaveBeenCalled();
  });
});
