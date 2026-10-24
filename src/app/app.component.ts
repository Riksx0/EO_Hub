import { Component, inject } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { App } from '@capacitor/app';
import { SqliteService } from './core/db/sqlite.service';
import { AuthService } from './services/auth.service';


@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['app.component.scss'],
  imports: [IonApp, IonRouterOutlet],
})
export class AppComponent {
  private readonly db = inject(SqliteService);
  private readonly auth = inject(AuthService);

  constructor() {
    this.initDarkMode();
    void this.db.init().catch((error) => console.error('[db] no se pudo abrir la base', error));
    void this.initDeepLinks();
  }

  /** Captura el callback del SSO de EVE (app abierta o arranque en frío). */
  private async initDeepLinks(): Promise<void> {
    await App.addListener('appUrlOpen', ({ url }) => {
      void this.auth.handleCallbackUrl(url);
    });

    const launch = await App.getLaunchUrl();
    if (launch?.url) {
      void this.auth.handleCallbackUrl(launch.url);
    }
  }

  private initDarkMode() {
    const savedTheme = localStorage.getItem('darkMode');
    const isDark = savedTheme !== null 
      ? savedTheme === 'true'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;

    document.documentElement.classList.toggle('ion-palette-dark', isDark);
  }
}
