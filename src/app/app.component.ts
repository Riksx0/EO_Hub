import { Component, inject } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { SqliteService } from './core/db/sqlite.service';


@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['app.component.scss'],
  imports: [IonApp, IonRouterOutlet],
})
export class AppComponent {
  private readonly db = inject(SqliteService);

  constructor() {
    this.initDarkMode();
    void this.db.init().catch((error) => console.error('[db] no se pudo abrir la base', error));
  }

  private initDarkMode() {
    const savedTheme = localStorage.getItem('darkMode');
    const isDark = savedTheme !== null 
      ? savedTheme === 'true'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;

    document.documentElement.classList.toggle('ion-palette-dark', isDark);
  }
}
