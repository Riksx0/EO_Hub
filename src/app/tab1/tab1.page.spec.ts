import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideIonicAngular } from '@ionic/angular';
import { of } from 'rxjs';

import { Tab1Page } from './tab1.page';
import { EveMarketService } from '../services/eve-market.service';
import { AuthService } from '../services/auth.service';

describe('Tab1Page', () => {
  let component: Tab1Page;
  let fixture: ComponentFixture<Tab1Page>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Tab1Page],
      providers: [
        provideZonelessChangeDetection(),
        provideIonicAngular(),
        // La página consulta la caché de mercado al crearse; en el navegador
        // no hay SQLite nativo, así que se reemplazan los servicios.
        {
          provide: EveMarketService,
          useValue: {
            favorites$: of([]),
            analyzer$: of([]),
            offline$: of(false),
            lastSync$: of(null),
            isOffline: () => false,
            refreshLastSync: () => Promise.resolve(),
            loadUserData: () => Promise.resolve(),
            getMarketPrice: () => Promise.resolve(null),
            toggleFavorite: () => undefined,
            toggleAnalyzer: () => undefined,
            isInAnalyzer: () => false,
            isFavorite: () => false,
          },
        },
        {
          provide: AuthService,
          useValue: {
            getUser: () => null,
            fetchCharacterDetails: () => of({}),
            updateProfile: () => undefined,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Tab1Page);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
