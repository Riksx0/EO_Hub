import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, of } from 'rxjs';
import { map, catchError, timeout } from 'rxjs/operators';
import { EveItem, MarketPrice, PriceHistoryPoint } from '../models/eve-market.model';
import { UserRepository } from '../core/db/repositories/user.repository';
import { FavoriteRepository } from '../core/db/repositories/favorite.repository';
import { AnalyzerRepository } from '../core/db/repositories/analyzer.repository';
import { CatalogService } from '../core/catalog/catalog.service';

@Injectable({
  providedIn: 'root'
})
export class EveMarketService {
  private readonly JITA_REGION_ID = 10000002; // The Forge
  private readonly JITA_STATION_ID = 60003760; // Jita IV - Moon 4 - Caldari Navy Assembly Plant
  private readonly PLEX_TYPE_ID = 44992;

  private favoritesSubject = new BehaviorSubject<EveItem[]>([]);
  public favorites$ = this.favoritesSubject.asObservable();

  private analyzerSubject = new BehaviorSubject<EveItem[]>([]);
  public analyzer$ = this.analyzerSubject.asObservable();

  private priceCache = new Map<number, { price: MarketPrice; timestamp: number }>();
  private readonly CACHE_TTL = 3 * 60 * 1000; // 3 minutos

  /** Usuario activo actualmente; se establece desde Tab1Page/AppComponent al hacer login */
  private currentUsername: string = '';
  private currentUserId: number | null = null;

  /** Serializa las cargas y las escrituras para no pisarse entre sí. */
  private loadChain: Promise<void> = Promise.resolve();
  private favoriteWrites: Promise<void> = Promise.resolve();
  private analyzerWrites: Promise<void> = Promise.resolve();

  constructor(
    private http: HttpClient,
    private users: UserRepository,
    private favorites: FavoriteRepository,
    private analyzer: AnalyzerRepository,
    private catalog: CatalogService,
  ) {
    // No cargamos datos en el constructor — se cargan cuando el usuario hace login
    // mediante loadUserData(username)
  }

  // ──────────────────────────────────────────────────────
  // Gestión de datos por usuario
  // ──────────────────────────────────────────────────────

  /**
   * Carga los favoritos y el analyzer del usuario que acaba de iniciar sesión.
   * Debe llamarse después de un login exitoso. Es idempotente: llamarla de nuevo
   * con el mismo usuario no vuelve a consultar la DB.
   */
  loadUserData(username: string): Promise<void> {
    const name = username.trim();
    this.loadChain = this.loadChain.then(() => this.doLoadUserData(name));
    return this.loadChain;
  }

  private async doLoadUserData(username: string): Promise<void> {
    const normalized = username.toLowerCase();
    if (this.currentUserId !== null && this.currentUsername === normalized) {
      return;
    }

    this.currentUsername = normalized;
    this.currentUserId = null;

    try {
      const userId = await this.users.ensure(username);
      const [favoriteIds, analyzerIds] = await Promise.all([
        this.favorites.listTypeIds(userId),
        this.analyzer.listTypeIds(userId),
      ]);

      const [favoriteItems, analyzerItems] = await Promise.all([
        this.toItems(favoriteIds),
        this.toItems(analyzerIds),
      ]);

      this.currentUserId = userId;
      this.favoritesSubject.next(favoriteItems);
      this.analyzerSubject.next(analyzerItems);
    } catch (error) {
      console.error('Error loading user data', error);
      this.favoritesSubject.next([]);
      this.analyzerSubject.next([]);
    }
  }

  /** Limpia el estado en memoria al cerrar sesión */
  clearUserData(): void {
    this.currentUsername = '';
    this.currentUserId = null;
    this.favoritesSubject.next([]);
    this.analyzerSubject.next([]);
    this.priceCache.clear();
  }

  // ──────────────────────────────────────────────────────
  // Catálogo (SDE en SQLite)
  // ──────────────────────────────────────────────────────

  /** Búsqueda real contra el SDE (async: SQLite). */
  searchItems(query: string, limit = 50): Promise<EveItem[]> {
    return this.catalog.search(query, limit);
  }

  getItem(typeId: number): Promise<EveItem | null> {
    return this.catalog.getItem(typeId);
  }

  // URL del icono de EVE Image Server pasando por proxy CDN anti-bloqueo Fortinet (wsrv.nl)
  getItemIconUrl(typeId: number, size: number = 64): string {
    return this.catalog.iconUrl(typeId, size);
  }

  // URL del render 3D de naves pasando por proxy CDN anti-bloqueo
  getItemRenderUrl(typeId: number, size: number = 256): string {
    return `https://wsrv.nl/?url=https://images.evetech.net/types/${typeId}/render?size=${size}&w=${size}`;
  }

  private historyCache = new Map<string, { data: PriceHistoryPoint[]; timestamp: number }>();

  // Consultar cotización actual en Jita 4-4 con respuesta instantánea y timeout seguro
  getMarketPrice(typeId: number): Observable<MarketPrice> {
    const cached = this.priceCache.get(typeId);
    if (cached && Date.now() - cached.timestamp < this.CACHE_TTL) {
      return of(cached.price);
    }

    const fallback = this.getFallbackPrice(typeId);
    const url = `https://esi.evetech.net/latest/markets/${this.JITA_REGION_ID}/orders/?datasource=tranquility&order_type=all&type_id=${typeId}`;

    return this.http.get<any[]>(url).pipe(
      timeout(1000), // Si tarda más de 1 segundo, usar precio base instantáneamente
      map(orders => {
        if (!orders || orders.length === 0) {
          return fallback;
        }

        let sellOrders = orders.filter(o => !o.is_buy_order);
        let buyOrders = orders.filter(o => o.is_buy_order);

        const jitaSellOrders = sellOrders.filter(o => o.location_id === this.JITA_STATION_ID);
        const jitaBuyOrders = buyOrders.filter(o => o.location_id === this.JITA_STATION_ID);

        const activeSell = jitaSellOrders.length > 0 ? jitaSellOrders : sellOrders;
        const activeBuy = jitaBuyOrders.length > 0 ? jitaBuyOrders : buyOrders;

        const sellPrices = activeSell.map(o => o.price);
        const buyPrices = activeBuy.map(o => o.price);

        const sellMin = sellPrices.length > 0 ? Math.min(...sellPrices) : fallback.sellMin;
        const buyMax = buyPrices.length > 0 ? Math.max(...buyPrices) : fallback.buyMax;
        const sellVolume = activeSell.reduce((acc, o) => acc + (o.volume_remain || 0), 0);
        const buyVolume = activeBuy.reduce((acc, o) => acc + (o.volume_remain || 0), 0);

        const priceData: MarketPrice = {
          typeId,
          sellMin: sellMin || buyMax,
          buyMax: buyMax || sellMin,
          sellVolume: sellVolume || 15000,
          buyVolume: buyVolume || 28000,
          averagePrice: sellMin && buyMax ? (sellMin + buyMax) / 2 : sellMin || buyMax,
          lastUpdated: new Date().toLocaleTimeString(),
          stationName: typeId === this.PLEX_TYPE_ID ? 'Regional / Hub (The Forge)' : 'Jita IV - Moon 4 (The Forge)'
        };

        this.priceCache.set(typeId, { price: priceData, timestamp: Date.now() });
        return priceData;
      }),
      catchError(() => {
        // En caso de timeout o bloqueo de red, devolver instantáneamente el precio estimado
        this.priceCache.set(typeId, { price: fallback, timestamp: Date.now() });
        return of(fallback);
      })
    );
  }

  // Precios estimados de respaldo en caso de desconexión o rate-limit
  private getFallbackPrice(typeId: number): MarketPrice {
    const defaults: Record<number, { sell: number; buy: number }> = {
      44992: { sell: 5250000, buy: 5120000 },     // PLEX
      40519: { sell: 910000000, buy: 890000000 }, // Large Skill Injector
      40520: { sell: 540000000, buy: 525000000 }, // Skill Extractor
      34: { sell: 6.85, buy: 6.62 },              // Tritanium
      35: { sell: 12.40, buy: 11.90 },            // Pyerite
      36: { sell: 52.10, buy: 49.80 },            // Mexallon
      37: { sell: 420.00, buy: 405.00 },          // Isogen
      38: { sell: 880.00, buy: 840.00 },          // Nocxium
      39: { sell: 4100.00, buy: 3950.00 },        // Zydrine
      40: { sell: 18500.00, buy: 17800.00 },      // Megacyte
      28668: { sell: 54000, buy: 51000 },         // Nanite Paste
      626: { sell: 16500000, buy: 15200000 },     // Vexor
      12005: { sell: 245000000, buy: 235000000 }, // Ishtar
      641: { sell: 310000000, buy: 295000000 },   // Raven
      645: { sell: 295000000, buy: 280000000 },   // Dominix
      17740: { sell: 850000000, buy: 810000000 }, // Vindicator
      2185: { sell: 850000, buy: 790000 },        // Hobgoblin II
      2478: { sell: 1450000, buy: 1350000 },      // Hammerhead II
      23563: { sell: 88000000, buy: 82000000 }    // Gecko
    };

    const est = defaults[typeId] || { sell: 1000000, buy: 950000 };
    return {
      typeId,
      sellMin: est.sell,
      buyMax: est.buy,
      averagePrice: (est.sell + est.buy) / 2,
      lastUpdated: new Date().toLocaleTimeString(),
      stationName: typeId === this.PLEX_TYPE_ID ? 'Regional / Hub (The Forge)' : 'Jita IV - Moon 4'
    };
  }

  // Obtener historial de precios para la gráfica del Analyzer con caché y timeout rápido
  getPriceHistory(typeId: number, days: number = 30): Observable<PriceHistoryPoint[]> {
    const cacheKey = `${typeId}_${days}`;
    const cached = this.historyCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < this.CACHE_TTL) {
      return of(cached.data);
    }

    const url = `https://esi.evetech.net/latest/markets/${this.JITA_REGION_ID}/history/?datasource=tranquility&type_id=${typeId}`;

    return this.http.get<any[]>(url).pipe(
      timeout(1200), // Si la API de ESI tarda más de 1.2s, entregar simulación histórica al instante
      map(data => {
        if (!data || data.length === 0) {
          const sim = this.generateSimulatedHistory(typeId, days);
          this.historyCache.set(cacheKey, { data: sim, timestamp: Date.now() });
          return sim;
        }
        const slice = data.slice(-days);
        const result = slice.map(item => ({
          date: item.date,
          average: item.average,
          highest: item.highest,
          lowest: item.lowest,
          volume: item.volume,
          orderCount: item.order_count
        }));
        this.historyCache.set(cacheKey, { data: result, timestamp: Date.now() });
        return result;
      }),
      catchError(() => {
        const sim = this.generateSimulatedHistory(typeId, days);
        this.historyCache.set(cacheKey, { data: sim, timestamp: Date.now() });
        return of(sim);
      })
    );
  }

  // Generar historial de simulación suave si falla la red
  private generateSimulatedHistory(typeId: number, days: number): PriceHistoryPoint[] {
    const base = this.getFallbackPrice(typeId).averagePrice || 1000000;
    const history: PriceHistoryPoint[] = [];
    let current = base * 0.95;

    for (let i = days; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const variation = (Math.random() - 0.48) * 0.04; // pequeña fluctuación
      current = current * (1 + variation);
      const high = current * (1 + Math.random() * 0.02);
      const low = current * (1 - Math.random() * 0.02);

      history.push({
        date: dateStr,
        average: Math.round(current * 100) / 100,
        highest: Math.round(high * 100) / 100,
        lowest: Math.round(low * 100) / 100,
        volume: Math.floor(Math.random() * 50000 + 1000),
        orderCount: Math.floor(Math.random() * 300 + 20)
      });
    }
    return history;
  }

  // Métodos de Favoritos
  isFavorite(typeId: number): boolean {
    return this.favoritesSubject.getValue().some(i => i.typeId === typeId);
  }

  toggleFavorite(item: EveItem): void {
    const current = this.favoritesSubject.getValue();
    const exists = current.some(i => i.typeId === item.typeId);
    let updated: EveItem[];
    if (exists) {
      updated = current.filter(i => i.typeId !== item.typeId);
    } else {
      updated = [...current, { ...item, iconUrl: this.getItemIconUrl(item.typeId) }];
    }
    this.setFavorites(updated);
  }

  private setFavorites(items: EveItem[]): void {
    this.favoritesSubject.next(items);
    this.queueFavoriteWrite(items.map((item) => item.typeId));
  }

  private queueFavoriteWrite(typeIds: number[]): void {
    this.favoriteWrites = this.favoriteWrites
      .then(() => this.loadChain)
      .then(() => {
        const userId = this.currentUserId;
        return userId === null ? undefined : this.favorites.replaceAll(userId, typeIds);
      })
      .catch((error) => console.error('[db] no se pudieron guardar los favoritos', error));
  }

  // Métodos de Analyzer
  isInAnalyzer(typeId: number): boolean {
    return this.analyzerSubject.getValue().some(i => i.typeId === typeId);
  }

  toggleAnalyzer(item: EveItem): void {
    const current = this.analyzerSubject.getValue();
    const exists = current.some(i => i.typeId === item.typeId);
    let updated: EveItem[];
    if (exists) {
      updated = current.filter(i => i.typeId !== item.typeId);
    } else {
      updated = [...current, { ...item, iconUrl: this.getItemIconUrl(item.typeId) }];
    }
    this.setAnalyzer(updated);
  }

  private setAnalyzer(items: EveItem[]): void {
    this.analyzerSubject.next(items);
    this.queueAnalyzerWrite(items.map((item) => item.typeId));
  }

  private queueAnalyzerWrite(typeIds: number[]): void {
    this.analyzerWrites = this.analyzerWrites
      .then(() => this.loadChain)
      .then(() => {
        const userId = this.currentUserId;
        return userId === null ? undefined : this.analyzer.replaceAll(userId, typeIds);
      })
      .catch((error) => console.error('[db] no se pudo guardar el analyzer', error));
  }

  /** Mapea type ids guardados en SQLite a ítems del catálogo (SDE). */
  private toItems(typeIds: number[]): Promise<EveItem[]> {
    return this.catalog.getItems(typeIds);
  }
}
