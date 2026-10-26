import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { of } from 'rxjs';

import { Tab3Page } from './tab3.page';
import { EveMarketService } from '../services/eve-market.service';

describe('Tab3Page', () => {
  let component: Tab3Page;
  let fixture: ComponentFixture<Tab3Page>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Tab3Page],
      providers: [
        provideZonelessChangeDetection(),
        provideIonicAngular(),
        provideRouter([]),
        // Evita que la página consulte la DB nativa al crearse.
        {
          provide: EveMarketService,
          useValue: {
            analyzer$: of([]),
            favorites$: of([]),
            getItem: () => Promise.resolve(null),
            getPriceHistory: () => Promise.resolve({ points: [], seriesMissing: false }),
            getMarketPrice: () =>
              Promise.resolve({
                typeId: 44992,
                sellMin: 4713828.95,
                averagePrice: 4713828.95,
                lastUpdated: '2026-10-25T12:00:00.000Z',
                source: 'average',
                fetchedAt: '2026-10-25T12:00:00.000Z',
                stale: false,
              }),
            loadUserData: () => Promise.resolve(),
            toggleAnalyzer: () => undefined,
            toggleFavorite: () => undefined,
            isFavorite: () => false,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Tab3Page);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
