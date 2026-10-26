import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonSearchbar,
  IonAccordionGroup,
  IonAccordion,
  IonItem,
  IonLabel,
  IonIcon,
  IonSpinner,
  IonToast,
  IonBadge,
  IonModal,
  IonButton,
  IonSkeletonText
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  searchOutline,
  star,
  starOutline,
  trendingUp,
  trendingUpOutline,
  chevronForwardOutline,
  chevronDownOutline,
  cubeOutline,
  storefrontOutline,
  cloudOfflineOutline,
  timeOutline,
  closeOutline
} from 'ionicons/icons';
import { EveMarketService } from '../services/eve-market.service';
import { AuthService } from '../services/auth.service';
import { CatalogService } from '../core/catalog/catalog.service';
import { EveItem, MarketPrice, SellOrder, SellOrderBook } from '../models/eve-market.model';
import { relativeTime, timeLeft } from '../core/util/time';
import { Router } from '@angular/router';

interface GroupNode {
  groupId: number;
  name: string;
  items: EveItem[];
  expanded: boolean;
  loading: boolean;
}

interface CategoryNode {
  categoryId: number;
  name: string;
  groups: GroupNode[];
}

@Component({
  selector: 'app-tab2',
  templateUrl: 'tab2.page.html',
  styleUrls: ['tab2.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonSearchbar,
    IonAccordionGroup,
    IonAccordion,
    IonItem,
    IonLabel,
    IonIcon,
    IonSpinner,
    IonToast,
    IonBadge,
    IonModal,
    IonButton,
    IonSkeletonText
  ]
})
export class Tab2Page implements OnInit {
  categories: CategoryNode[] = [];
  searchQuery: string = '';
  searchResults: EveItem[] = [];
  recentSearches: string[] = [];
  selectedItem: EveItem | null = null;
  selectedPrice: MarketPrice | null = null;
  loadingPrice: boolean = false;
  priceUnavailable: boolean = false;
  /** Libro de órdenes de venta de The Forge del ítem abierto. */
  selectedOrders: SellOrderBook | null = null;
  loadingOrders: boolean = false;
  ordersUnavailable: boolean = false;
  /** Bottom sheet con el detalle del ítem seleccionado. */
  detailOpen: boolean = false;

  loadingCatalog: boolean = false;
  catalogProgress: number = 0;
  catalogLabel: string = '';
  searching: boolean = false;

  toastMessage: string = '';
  showToast: boolean = false;

  /** Evita que una búsqueda vieja pise a una más nueva. */
  private searchToken = 0;

  constructor(
    private marketService: EveMarketService,
    private authService: AuthService,
    private catalog: CatalogService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {
    addIcons({
      searchOutline,
      star,
      starOutline,
      trendingUp,
      trendingUpOutline,
      chevronForwardOutline,
      chevronDownOutline,
      cubeOutline,
      storefrontOutline,
      cloudOfflineOutline,
      timeOutline,
      closeOutline
    });
  }

  ngOnInit() {
    this.ensureUserData();
    void this.initCatalog();
  }

  ionViewWillEnter() {
    this.ensureUserData();
    if (this.selectedItem && this.priceUnavailable) {
      void this.loadSelectedPrice(this.selectedItem, false);
    }
    if (this.selectedItem && this.ordersUnavailable) {
      void this.loadSelectedOrders(this.selectedItem);
    }
  }

  private ensureUserData() {
    const user = this.authService.getUser();
    if (user?.username) {
      this.marketService.loadUserData(user.username);
    }
  }

  /** Primera vez: importa el SDE (~20k tipos) y arma el árbol de categorías. */
  private async initCatalog() {
    this.loadingCatalog = true;
    this.cdr.detectChanges();

    try {
      await this.catalog.ensureReady((percent, label) => {
        this.catalogProgress = percent;
        this.catalogLabel = label;
        this.cdr.detectChanges();
      });
      const tree = await this.catalog.getCategoryTree();
      this.categories = tree.map((category) => ({
        categoryId: category.categoryId,
        name: category.name,
        groups: category.groups.map((group) => ({
          groupId: group.groupId,
          name: group.name,
          items: [],
          expanded: false,
          loading: false,
        })),
      }));
      this.recentSearches = await this.catalog.listRecentSearches();

      if (!this.selectedItem) {
        const plex = await this.catalog.getItem(44992);
        if (plex) {
          // Preselección silenciosa: no abrimos el sheet al entrar.
          this.selectItem(plex, false);
        }
      }
    } catch (error) {
      console.error('[catalog] no se pudo cargar el catálogo', error);
      this.displayToast('No se pudo cargar el catálogo local. Reabrí la app.');
    } finally {
      this.loadingCatalog = false;
      this.cdr.detectChanges();
    }
  }

  async onSearch(event: any) {
    const val = event.target.value || '';
    this.searchQuery = val;

    const token = ++this.searchToken;
    if (val.trim() === '') {
      this.searchResults = [];
      this.searching = false;
      this.cdr.detectChanges();
      return;
    }

    this.searching = true;
    this.cdr.detectChanges();

    try {
      const results = await this.marketService.searchItems(val, 60);
      if (token !== this.searchToken) {
        return;
      }
      this.searchResults = results;
      if (results.length > 0) {
        void this.catalog.addRecentSearch(val).then(async () => {
          this.recentSearches = await this.catalog.listRecentSearches();
        });
      }
    } finally {
      if (token === this.searchToken) {
        this.searching = false;
        this.cdr.detectChanges();
      }
    }
  }

  useRecentSearch(query: string) {
    this.searchQuery = query;
    void this.onSearch({ target: { value: query } });
  }

  async toggleGroup(group: GroupNode) {
    group.expanded = !group.expanded;
    this.cdr.detectChanges();

    if (!group.expanded || group.items.length > 0 || group.loading) {
      return;
    }

    group.loading = true;
    this.cdr.detectChanges();
    try {
      group.items = await this.catalog.getTypesByGroup(group.groupId);
    } catch (error) {
      console.error('[catalog] no se pudieron cargar los tipos del grupo', error);
      group.expanded = false;
    } finally {
      group.loading = false;
      this.cdr.detectChanges();
    }
  }

  selectItem(item: EveItem, openSheet = true) {
    this.selectedItem = item;
    this.selectedPrice = null;
    this.selectedOrders = null;
    this.priceUnavailable = false;
    this.ordersUnavailable = false;
    this.loadingPrice = true;
    this.loadingOrders = true;
    this.detailOpen = openSheet;
    this.cdr.detectChanges();

    void this.loadSelectedPrice(item, false);
    void this.loadSelectedOrders(item);
  }

  closeDetail() {
    this.detailOpen = false;
  }

  private async loadSelectedPrice(item: EveItem, force: boolean) {
    this.loadingPrice = true;
    this.priceUnavailable = false;
    this.cdr.detectChanges();

    try {
      const price = await this.marketService.getMarketPrice(item.typeId, { force });
      if (this.selectedItem?.typeId !== item.typeId) {
        return;
      }
      this.selectedPrice = price;
    } catch {
      if (this.selectedItem?.typeId !== item.typeId) {
        return;
      }
      this.selectedPrice = null;
      this.priceUnavailable = true;
    } finally {
      if (this.selectedItem?.typeId === item.typeId) {
        this.loadingPrice = false;
        this.cdr.detectChanges();
      }
    }
  }

  private async loadSelectedOrders(item: EveItem) {
    this.loadingOrders = true;
    this.ordersUnavailable = false;
    this.cdr.detectChanges();

    try {
      const book = await this.marketService.getSellOrders(item.typeId);
      if (this.selectedItem?.typeId !== item.typeId) {
        return;
      }
      this.selectedOrders = book;
    } catch {
      if (this.selectedItem?.typeId !== item.typeId) {
        return;
      }
      this.selectedOrders = null;
      this.ordersUnavailable = true;
    } finally {
      if (this.selectedItem?.typeId === item.typeId) {
        this.loadingOrders = false;
        this.cdr.detectChanges();
      }
    }
  }

  /** Nombre del mercado del ítem abierto (PLEX usa el mercado global). */
  marketName(): string {
    const typeId = this.selectedItem?.typeId;
    return typeId && this.marketService.isGlobalMarket(typeId) ? 'Mercado global' : 'The Forge';
  }

  /** Tiempo hasta que la orden se caduque («12 d 3 h», «20 min»…). */
  expiresIn(order: SellOrder): string {
    return timeLeft(order.expiresAt);
  }

  /** `true` si la orden vence en menos de 24 h (se resalta en la tabla). */
  isExpiringSoon(order: SellOrder): boolean {
    const time = Date.parse(order.expiresAt);
    return !Number.isNaN(time) && time - Date.now() < 24 * 60 * 60 * 1000;
  }

  priceAge(iso?: string | null): string {
    return relativeTime(iso);
  }

  isFavorite(typeId?: number): boolean {
    if (!typeId) return false;
    return this.marketService.isFavorite(typeId);
  }

  toggleFavorite(item: EveItem) {
    this.marketService.toggleFavorite(item);
    const added = this.marketService.isFavorite(item.typeId);
    this.displayToast(
      added ? `«${item.name}» agregado a favoritos` : `«${item.name}» removido de favoritos`
    );
    this.cdr.detectChanges();
  }

  isInAnalyzer(typeId?: number): boolean {
    if (!typeId) return false;
    return this.marketService.isInAnalyzer(typeId);
  }

  toggleAnalyzer(item: EveItem) {
    this.marketService.toggleAnalyzer(item);
    const added = this.marketService.isInAnalyzer(item.typeId);
    this.displayToast(
      added ? `«${item.name}» agregado al Analyzer` : `«${item.name}» removido del Analyzer`
    );
    this.cdr.detectChanges();
  }

  goToAnalyzer(item: EveItem) {
    if (!this.marketService.isInAnalyzer(item.typeId)) {
      this.marketService.toggleAnalyzer(item);
    }
    this.router.navigate(['/tabs/tab3'], { queryParams: { typeId: item.typeId } });
  }

  displayToast(msg: string) {
    this.toastMessage = msg;
    this.showToast = true;
    this.cdr.detectChanges();
  }

  formatIsk(amount?: number | null): string {
    if (amount === undefined || amount === null) return '—';
    if (amount >= 1000000000) {
      return (amount / 1000000000).toFixed(2) + ' B ISK';
    }
    if (amount >= 1000000) {
      return (amount / 1000000).toFixed(2) + ' M ISK';
    }
    if (amount >= 1000) {
      return (amount / 1000).toFixed(2) + ' K ISK';
    }
    return amount.toFixed(2) + ' ISK';
  }
}
