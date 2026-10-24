import { inject } from '@angular/core';
import { Router, CanActivateFn } from '@angular/router';
import { AuthService } from '../services/auth.service';

/**
 * Con SSO-only la sesión vive en SQLite: hay que restaurarla antes de decidir.
 * Es async a propósito (leer `active_character_id` + refresh token).
 */
export const authGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (await authService.restoreSession()) {
    return true;
  }

  return router.createUrlTree(['/login']);
};
