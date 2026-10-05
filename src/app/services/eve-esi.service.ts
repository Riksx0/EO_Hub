import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { EveCharacter } from '../models/eve-market.model';
import { AuthService } from './auth.service';

@Injectable({
  providedIn: 'root'
})
export class EveEsiService {

  constructor(
    private http: HttpClient,
    private authService: AuthService
  ) {}

  private get API_URL(): string {
    return this.authService.API_URL;
  }

  /**
   * Obtiene la URL de autorización OAuth de EVE ESI.
   * El usuario será redirigido a esta URL para autorizar la app.
   */
  getAuthUrl(appUserId: number): Observable<{ auth_url: string }> {
    return this.http.get<any>(
      `${this.API_URL}/eve-auth.php?app_user_id=${appUserId}`
    ).pipe(
      catchError(() => of({ status: 'error', auth_url: '' }))
    );
  }

  /**
   * Lista todos los personajes ESI vinculados a un usuario de la app.
   */
  getCharacters(appUserId: number): Observable<EveCharacter[]> {
    return this.http.get<any>(
      `${this.API_URL}/eve-characters.php?app_user_id=${appUserId}`
    ).pipe(
      map(res => (res.status === 'success' ? res.characters : [])),
      catchError(() => of([]))
    );
  }

  /**
   * Elimina un personaje ESI vinculado.
   */
  deleteCharacter(appUserId: number, characterId: number): Observable<boolean> {
    return this.http.post<any>(`${this.API_URL}/eve-characters.php`, {
      action: 'delete',
      app_user_id: appUserId,
      character_id: characterId,
    }).pipe(
      map(res => res.status === 'success'),
      catchError(() => of(false))
    );
  }

  /**
   * Actualiza el label (Main / Alt / nombre personalizado) de un personaje.
   */
  updateLabel(appUserId: number, characterId: number, label: string): Observable<boolean> {
    return this.http.post<any>(`${this.API_URL}/eve-characters.php`, {
      action: 'update_label',
      app_user_id: appUserId,
      character_id: characterId,
      label,
    }).pipe(
      map(res => res.status === 'success'),
      catchError(() => of(false))
    );
  }

  /**
   * Renueva el access_token de un personaje usando su refresh_token guardado en la BD.
   */
  refreshToken(appUserId: number, characterId: number): Observable<boolean> {
    return this.http.post<any>(`${this.API_URL}/eve-refresh.php`, {
      app_user_id: appUserId,
      character_id: characterId,
    }).pipe(
      map(res => res.status === 'success'),
      catchError(() => of(false))
    );
  }

  /**
   * Helper: inicia el flujo OAuth redirigiendo el navegador a la URL de EVE.
   * El callback PHP redirige de vuelta a /tabs/characters cuando termina.
   */
  startOAuthFlow(appUserId: number): void {
    this.getAuthUrl(appUserId).subscribe(res => {
      if (res?.auth_url) {
        window.location.href = res.auth_url;
      }
    });
  }
}

