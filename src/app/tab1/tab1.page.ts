import { Component, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import {
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonButton,
  IonButtons,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonPopover,
  IonList,
  IonItem,
  IonLabel,
  IonSkeletonText,
  AlertController
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  star,
  starOutline,
  logOutOutline,
  storefrontOutline,
  shieldCheckmarkOutline,
  shieldHalfOutline,
  trashOutline,
  cloudOfflineOutline,
  timeOutline,
  ellipsisVerticalOutline
} from 'ionicons/icons';
import { AuthService } from '../services/auth.service';
import { EveMarketService } from '../services/eve-market.service';
import { EveItem, MarketPrice, UserProfile } from '../models/eve-market.model';
import { relativeTime, formatDateTime } from '../core/util/time';
import { Subscription } from 'rxjs';

interface FavoriteWithPrice {
  item: EveItem;
  price?: MarketPrice;
  loading: boolean;
  /** `true` si no hay precio (nunca hubo red) o el ítem no tiene mercado. */
  unavailable?: boolean;
}

@Component({
  selector: 'app-tab1',
  templateUrl: './tab1.page.html',
  styleUrls: ['./tab1.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonButton,
    IonButtons,
    IonIcon,
    IonRefresher,
    IonRefresherContent,
    IonPopover,
    IonList,
    IonItem,
    IonLabel,
    IonSkeletonText
  ]
})
export class Tab1Page implements OnInit, OnDestroy {
  user: UserProfile | null = null;
  favorites: FavoriteWithPrice[] = [];
  offline = false;
  lastSyncAt: string | null = null;
  private wasOffline = false;
  private sub = new Subscription();

  constructor(
    private authService: AuthService,
    private marketService: EveMarketService,
    private router: Router,
    private cdr: ChangeDetectorRef,
    private alertCtrl: AlertController
  ) {
    addIcons({
      star,
      starOutline,
      logOutOutline,
      storefrontOutline,
      shieldCheckmarkOutline,
      shieldHalfOutline,
      trashOutline,
      cloudOfflineOutline,
      timeOutline,
      ellipsisVerticalOutline
    });
  }

  ngOnInit() {
    this.loadUserData();
    this.wasOffline = this.marketService.isOffline();
    this.offline = this.wasOffline;

    this.sub.add(
      this.marketService.favorites$.subscribe(items => {
        this.updateFavoritePrices(items);
      })
    );

    this.sub.add(
      this.marketService.offline$.subscribe(offline => {
        const reconnected = this.wasOffline && !offline;
        this.wasOffline = offline;
        this.offline = offline;
        this.cdr.detectChanges();
        if (reconnected) {
          void this.loadPrices(false);
        }
      })
    );

    this.sub.add(
      this.marketService.lastSync$.subscribe(at => {
        this.lastSyncAt = at;
        this.cdr.detectChanges();
      })
    );

    void this.marketService.refreshLastSync();
  }

  ionViewWillEnter() {
    this.loadUserData();
  }

  ngOnDestroy() {
    this.sub.unsubscribe();
  }

  loadUserData() {
    this.user = this.authService.getUser();
    if (this.user?.username) {
      this.marketService.loadUserData(this.user.username);
    }
    if (this.user?.characterId && (!this.user?.corporationLogoUrl && !this.user?.corporation)) {
      const charId = this.user.characterId;
      this.authService.fetchCharacterDetails(charId).subscribe(details => {
        if (this.user && this.user.characterId === charId) {
          this.user.corporation = details.corporation;
          this.user.corporationId = details.corporationId;
          this.user.corporationLogoUrl = details.corporationLogoUrl;
          this.user.alliance = details.alliance;
          this.user.allianceId = details.allianceId;
          this.user.allianceLogoUrl = details.allianceLogoUrl;
          if (details.securityStatus !== undefined) {
            this.user.securityStatus = details.securityStatus;
          }
          this.authService.updateProfile(this.user);
          this.cdr.detectChanges();
        }
      });
    }
    this.cdr.detectChanges();
  }

  getPortraitSrc(): string {
    if (this.user?.portraitUrl) {
      return this.user.portraitUrl;
    }
    const name = this.user?.username || 'Pilot';
    return `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=0284c7&color=ffffff&size=256&bold=true`;
  }

  onPortraitError(event: any) {
    const target = event.target as HTMLImageElement;
    if (target) {
      const name = this.user?.username || 'Pilot';
      target.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=0284c7&color=ffffff&size=256&bold=true`;
    }
  }

  updateFavoritePrices(items: EveItem[]) {
    this.favorites = items.map(item => {
      const existing = this.favorites.find(f => f.item.typeId === item.typeId);
      return {
        item,
        price: existing?.price,
        unavailable: existing?.unavailable,
        loading: !existing?.price
      };
    });
    this.cdr.detectChanges();
    void this.loadPrices(false);
  }

  /** Pide los precios reales (o la caché) de todos los favoritos en paralelo. */
  private async loadPrices(force: boolean) {
    const items = [...this.favorites];
    await Promise.all(items.map(async fav => {
      fav.loading = true;
      this.cdr.detectChanges();
      try {
        fav.price = await this.marketService.getMarketPrice(fav.item.typeId, { force });
        fav.unavailable = false;
      } catch {
        fav.unavailable = true;
      } finally {
        fav.loading = false;
        this.cdr.detectChanges();
      }
    }));
  }

  async refreshPrices(event?: any) {
    await this.loadPrices(true);
    await this.marketService.refreshLastSync();
    if (event) {
      event.target.complete();
      this.cdr.detectChanges();
    }
  }

  /** «actualizado hace 5 min» / «dato guardado hace 2 h». */
  priceAge(iso?: string | null): string {
    return relativeTime(iso);
  }

  get lastSyncLabel(): string {
    if (!this.lastSyncAt) {
      return 'nunca';
    }
    const relative = relativeTime(this.lastSyncAt);
    const absolute = formatDateTime(this.lastSyncAt);
    return `${relative} (${absolute})`;
  }

  /** «+2.4 · Positiva» según el estado de seguridad del piloto. */
  get securityLabel(): string {
    const sec = this.user?.securityStatus;
    if (sec === undefined || sec === null) {
      return 'Sin datos';
    }
    const value = `${sec >= 0 ? '+' : ''}${sec.toFixed(1)}`;
    const band = sec >= 5 ? 'Alta' : sec >= 0 ? 'Positiva' : sec >= -5 ? 'Negativa' : 'Criminal';
    return `${value} · ${band}`;
  }

  get offlineMessage(): string {
    if (!this.lastSyncAt) {
      return 'Todavía no hay precios guardados en este dispositivo.';
    }
    return `Los precios son de la última vez que tuviste internet: ${this.lastSyncLabel}.`;
  }

  removeFavorite(item: EveItem, event: Event) {
    event.stopPropagation();
    this.marketService.toggleFavorite(item);
    this.cdr.detectChanges();
  }

  analyzeItem(item: EveItem) {
    if (!this.marketService.isInAnalyzer(item.typeId)) {
      this.marketService.toggleAnalyzer(item);
    }
    this.router.navigate(['/tabs/tab3'], { queryParams: { typeId: item.typeId } });
  }

  goToMarket() {
    this.router.navigate(['/tabs/tab2']);
  }

  logout() {
    void this.authService.logout();
  }

  async deleteAllData() {
    const alert = await this.alertCtrl.create({
      header: 'Borrar todos mis datos',
      message:
        'Se borran la sesión, los personajes vinculados, los favoritos, el analyzer y la caché de mercado de este dispositivo. Esta acción no se puede deshacer.',
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Borrar todo',
          role: 'destructive',
          handler: () => void this.authService.deleteAllData(),
        },
      ],
    });
    await alert.present();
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