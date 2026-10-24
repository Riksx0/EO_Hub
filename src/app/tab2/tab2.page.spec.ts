import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideIonicAngular } from '@ionic/angular';

import { Tab2Page } from './tab2.page';
import { CatalogService } from '../core/catalog/catalog.service';

describe('Tab2Page', () => {
  let component: Tab2Page;
  let fixture: ComponentFixture<Tab2Page>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Tab2Page],
      providers: [
        provideZonelessChangeDetection(),
        provideIonicAngular(),
        // La página importa el catálogo al crearse; en el navegador no hay
        // SQLite nativo, así que se reemplaza el servicio.
        {
          provide: CatalogService,
          useValue: {
            ensureReady: () => Promise.resolve(),
            getCategoryTree: () => Promise.resolve([]),
            getTypesByGroup: () => Promise.resolve([]),
            search: () => Promise.resolve([]),
            listRecentSearches: () => Promise.resolve([]),
            addRecentSearch: () => Promise.resolve(),
            getItem: () => Promise.resolve(null),
            getItems: () => Promise.resolve([]),
            iconUrl: (typeId: number) => `icon-${typeId}`,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Tab2Page);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
