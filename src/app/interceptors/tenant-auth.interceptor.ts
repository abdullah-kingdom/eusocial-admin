import {
  HttpErrorResponse,
  HttpEvent,
  HttpHandler,
  HttpInterceptor,
  HttpRequest,
} from '@angular/common/http';
import { Router } from '@angular/router';
import { catchError, Observable, throwError } from 'rxjs';
import { Injectable, NgZone } from '@angular/core';
import { ToastrService } from 'ngx-toastr';
import { environment } from '../../environments/environment';
import { PortalService } from '../services/portal.service';
import { TenantSessionService } from '../services/tenant-session.service';

const TENANT_SESSION_EXPIRED_MESSAGE = 'User not authenticated for this tenant';
const TENANT_SESSION_EXPIRED_TOAST = 'Session is expired please login again';

@Injectable()
export class TenantAuthInterceptor implements HttpInterceptor {

  constructor(
    private portal: PortalService,
    private router: Router,
    private toastr: ToastrService,
    private session: TenantSessionService,
    private ngZone: NgZone,
  ) {}

  private isLoggingOut = false;

  intercept(
    req: HttpRequest<any>,
    next: HttpHandler
  ): Observable<HttpEvent<any>> {

    const isMasterApi = req.url.startsWith(environment.apiUrl);
    const isTenantApi =
      req.url.startsWith(environment.tenantApiUrl) && !isMasterApi;

    if (!isTenantApi) {
      return next.handle(req);
    }

    const token = localStorage.getItem('tenant_token');
    const tenantSlug =
      this.portal.tenantSlug || localStorage.getItem('tenant_slug');

    const isLoginRequest = /\/login(\?|$)/.test(req.url);

    // A newly stored token means the user signed in again after expiry.
    if (token) {
      this.isLoggingOut = false;
    }

    const headers: Record<string, string> = {};

    if (tenantSlug) {
      headers['X-Tenant-Slug'] = tenantSlug;
    }

    if (token && !isLoginRequest) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const authReq =
      Object.keys(headers).length > 0
        ? req.clone({ setHeaders: headers })
        : req;

    return next.handle(authReq).pipe(
      catchError((error: HttpErrorResponse) => {

        if (!isLoginRequest && this.isTenantSessionExpiredError(error)) {
          this.forceLogout(TENANT_SESSION_EXPIRED_TOAST);
        } else if (token && !isLoginRequest) {

          if (error.status === 401) {
            this.forceLogout('Session expired');
          }

          else if (error.status === 403) {
            this.toastr.error('You do not have permission');
          }
        }

        return throwError(() => error);
      })
    );
  }

  private isTenantSessionExpiredError(error: HttpErrorResponse): boolean {
    if (error.status !== 403) {
      return false;
    }

    return (
      this.readErrorMessage(error).trim().toLowerCase() ===
      TENANT_SESSION_EXPIRED_MESSAGE.toLowerCase()
    );
  }

  private readErrorMessage(error: HttpErrorResponse): string {
    const body = error?.error;

    if (typeof body === 'string') {
      const trimmed = body.trim();
      if (trimmed.startsWith('{')) {
        try {
          return this.stringifyMessage(JSON.parse(trimmed)?.message);
        } catch {
          return trimmed;
        }
      }
      return trimmed;
    }

    if (body && typeof body === 'object') {
      return this.stringifyMessage((body as { message?: unknown }).message);
    }

    return '';
  }

  private stringifyMessage(message: unknown): string {
    if (typeof message === 'string') {
      return message;
    }
    if (Array.isArray(message)) {
      return message.filter((item) => typeof item === 'string').join(' ');
    }
    return '';
  }

  private forceLogout(msg: string) {

    if (this.isLoggingOut) return;

    this.isLoggingOut = true;

    this.session.clear();

    this.toastr.error(msg);

    this.ngZone.run(() => {
      void this.router.navigate(['/login'], { replaceUrl: true });
    });
  }
}
