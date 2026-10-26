import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { distinctUntilChanged } from 'rxjs/operators';
import { Network } from '@capacitor/network';
import {
  EveItem,
  MarketPrice,
  PriceHistoryPoint,
  PriceHistoryResult,
  SellOrder,
  SellOrderBook,
} from '../models/eve-market.model';
import { UserRepository } from '../core/db/repositories/user.repository';
import { FavoriteRepository } from '../core/db/repositories/favorite.repository';
import { AnalyzerRepository } from '../core/db/repositories/analyzer.repository';
import {
  MarketCacheRecord,
  MarketCacheRepository,
  PriceHistoryRecord,
} from '../core/db/repositories/market-cache.repository';
import { MarketOrderRepository } from '../core/db/repositories/market-order.repository';
import { CatalogService } from '../core/catalog/catalog.service';
import { orderExpiry } from '../core/util/time';

const ESI_BASE = 'https://esi.evetech.net/latest';

/** Orden de mercado tal como lo devuelve ESI (solo los campos que usamos). */
interface EsiOrder {
  order_id: number;
  is_buy_order: boolean;
  location_id: number;
  price: number;
  volume_remain: number;
  volume_total: number;
  issued: string;
  duration: number;
}

/** Respuesta de `POST /universe/names/`. */
interface EsiName {
  id: number;
  name: string;
  category: string;
}

interface EsiHistoryRow {
  date: string;
  average: number;
  highest: number;
  lowest: number;
  volume: number;
  order_count: number;
}

interface EsiAveragePrice {
  type_id: number;
  average_price: number;
}

/** ESI respondió bien pero no hay precio (ni órdenes ni promedio). */
export class MarketDataUnavailableError extends Error {
  constructor(typeId: number) {
    super(`Sin datos de mercado para el tipo ${typeId}`);
    this.name = 'MarketDataUnavailableError';
  }
}

@Injectable({
  providedIn: 'root'
})
export class EveMarketService {
  private readonly JITA_REGION_ID = 10000002; // The Forge
  private readonly JITA_STATION_ID = 60003760; // Jita IV - Moon 4 - Caldari Navy Assembly Plant
  /**
   * PLEX no se comercia en The Forge: ESI lo publica en la región global
   * 19000001 (la misma que usa el mercado de PLEX del juego). Ahí están las
   * órdenes de venta, las de compra y el historial diario.
   */
  private readonly PLEX_TYPE_ID = 44992;
  private readonly PLEX_REGION_ID = 19000001;

  /** Los precios se revalidan cada 5 min; pasado ese tiempo se pide a ESI de nuevo. */
  private readonly PRICE_TTL_MS = 5 * 60 * 1000;
  /** El historial diario no cambia más de una vez por día. */
  private readonly HISTORY_TTL_MS = 24 * 60 * 60 * 1000;
  /** Cuántos días de historial se guardan por tipo (ESI devuelve todo el histórico). */
  private readonly HISTORY_MAX_DAYS = 400;
  /** Órdenes de venta que se muestran en el detalle (las más baratas primero). */
  private readonly SELL_ORDER_LIMIT = 60;
  /** Máximo de ids por request de `/universe/names/` (el endpoint acepta lotes). */
  private readonly NAME_BATCH = 100;

  private favoritesSubject = new BehaviorSubject<EveItem[]>([]);
  public favorites$ = this.favoritesSubject.asObservable();

  private analyzerSubject = new BehaviorSubject<EveItem[]>([]);
  public analyzer$ = this.analyzerSubject.asObservable();

  /** `true` cuando no hay red (eventos del navegador) o ESI no responde. */
  private offlineSubject = new BehaviorSubject<boolean>(
    typeof navigator !== 'undefined' && navigator.onLine === false,
  );
  public offline$ = this.offlineSubject.asObservable().pipe(distinctUntilChanged());

  /** Última vez que se guardó un precio real desde ESI. */
  private lastSyncSubject = new BehaviorSubject<string | null>(null);
  public lastSync$ = this.lastSyncSubject.asObservable().pipe(distinctUntilChanged());

  /** Promedios regionales de `/markets/prices/` (una sola descarga para todos los tipos). */
  private averagePrices: { at: number; byType: Map<number, number> } | null = null;

  /** Evita pedir dos veces el mismo tipo si dos pantallas lo abren a la vez. */
  private priceRequests = new Map<number, Promise<MarketPrice>>();
  private historyRequests = new Map<string, Promise<PriceHistoryResult>>();
  private bookRequests = new Map<number, Promise<SellOrderBook>>();

  /** Libros de órdenes recién descargados (TTL corto, igual que los precios). */
  private orderBooks = new Map<number, { at: number; book: SellOrderBook }>();
  /** Tipos cuya serie histórica ESI devolvió vacía: no es falta de red. */
  private missingHistory = new Map<number, number>();

  /** Usuario activo actualmente; se establece desde Tab1Page/AppComponent al hacer login */
  private currentUsername: string = '';
  private currentUserId: number | null = null;

  /** Serializa las cargas y las escrituras para no pisarse entre sí. */
  private loadChain: Promise<void> = Promise.resolve();
  private favoriteWrites: Promise<void> = Promise.resolve();
  private analyzerWrites: Promise<void> = Promise.resolve();

  constructor(
    private users: UserRepository,
    private favorites: FavoriteRepository,
    private analyzer: AnalyzerRepository,
    private cache: MarketCacheRepository,
    private orderBook: MarketOrderRepository,
    private catalog: CatalogService,
  ) {
    void this.watchNetwork();
  }

  /** Región de mercado del tipo: The Forge, salvo PLEX (mercado global). */
  private regionFor(typeId: number): number {
    return typeId === this.PLEX_TYPE_ID ? this.PLEX_REGION_ID : this.JITA_REGION_ID;
  }

  /** Nombre de la región para la UI (el detalle distingue el mercado global). */
  private regionLabel(typeId: number): string {
    return typeId === this.PLEX_TYPE_ID ? 'Mercado global de PLEX' : 'The Forge';
  }

  /** `true` cuando el tipo se comercia en el mercado global (PLEX). */
  isGlobalMarket(typeId: number): boolean {
    return typeId === this.PLEX_TYPE_ID;
  }

  /**
   * Estado real de conectividad con el plugin nativo (en Android `navigator.onLine`
   * puede seguir diciendo `true` en modo avión). Si el plugin no está, cae a los
   * eventos del navegador.
   */
  private async watchNetwork(): Promise<void> {
    try {
      const status = await Network.getStatus();
      this.offlineSubject.next(!status.connected);
      await Network.addListener('networkStatusChange', (next) => {
        this.offlineSubject.next(!next.connected);
      });
    } catch (error) {
      console.warn('[market] no se pudo usar el plugin de red; uso navigator.onLine', error);
      if (typeof window !== 'undefined') {
        this.offlineSubject.next(navigator.onLine === false);
        window.addEventListener('online', () => this.offlineSubject.next(false));
        window.addEventListener('offline', () => this.offlineSubject.next(true));
      }
    }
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
    this.averagePrices = null;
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

  // ──────────────────────────────────────────────────────
  // Mercado (ESI + caché SQLite)
  // ──────────────────────────────────────────────────────

  isOffline(): boolean {
    return this.offlineSubject.getValue();
  }

  /** Relee de SQLite cuándo fue la última descarga real (para el aviso offline). */
  async refreshLastSync(): Promise<string | null> {
    const at = await this.cache.lastFetchedAt();
    this.lastSyncSubject.next(at);
    return at;
  }

  /**
   * Precio real de Jita 4-4.
   *
   * 1. Si hay caché fresca (< 5 min) se devuelve sin tocar la red.
   * 2. Si no, se piden las órdenes de The Forge (todas las páginas) y se toma el
   *    sell mínimo / buy máximo de la estación 60003760.
   * 3. Si el ítem no tiene órdenes regionales (p. ej. PLEX), se usa el promedio
   *    de `/markets/prices/`.
   * 4. Si la red falla, se devuelve el último dato guardado marcado como `stale`.
   *
   * No hay precios inventados: si nunca hubo red, lanza `MarketDataUnavailableError`.
   */
  getMarketPrice(typeId: number, options: { force?: boolean } = {}): Promise<MarketPrice> {
    const inFlight = this.priceRequests.get(typeId);
    if (inFlight && !options.force) {
      return inFlight;
    }

    const request = this.doGetMarketPrice(typeId, options).finally(() => {
      this.priceRequests.delete(typeId);
    });
    this.priceRequests.set(typeId, request);
    return request;
  }

  private async doGetMarketPrice(
    typeId: number,
    options: { force?: boolean },
  ): Promise<MarketPrice> {
    const regionId = this.regionFor(typeId);
    const cached = await this.cache.get(typeId, regionId);
    const nowIso = new Date().toISOString();
    const isFresh = !!cached && cached.expires_at > nowIso;

    if (!options.force && isFresh) {
      return this.fromCache(cached, false);
    }

    try {
      const price = await this.fetchMarketPrice(typeId);
      await this.cache.put({
        type_id: typeId,
        region_id: regionId,
        sell_min: price.sellMin ?? null,
        buy_max: price.buyMax ?? null,
        sell_volume: price.sellVolume ?? null,
        buy_volume: price.buyVolume ?? null,
        source: price.source,
        fetched_at: price.fetchedAt,
        expires_at: new Date(Date.parse(price.fetchedAt) + this.PRICE_TTL_MS).toISOString(),
      });
      this.lastSyncSubject.next(price.fetchedAt);
      return price;
    } catch (error) {
      if (error instanceof MarketDataUnavailableError) {
        throw error;
      }
      console.warn(`[market] sin red para ${typeId}; uso la caché si existe`, error);
      this.offlineSubject.next(true);
      if (cached) {
        return this.fromCache(cached, true);
      }
      throw error;
    }
  }

  private async fetchMarketPrice(typeId: number): Promise<MarketPrice> {
    const orders = await this.fetchOrders(typeId);
    this.offlineSubject.next(false);

    const stationSell = orders.filter((o) => !o.is_buy_order && o.location_id === this.JITA_STATION_ID);
    const stationBuy = orders.filter((o) => o.is_buy_order && o.location_id === this.JITA_STATION_ID);
    const sellOrders = stationSell.length > 0 ? stationSell : orders.filter((o) => !o.is_buy_order);
    const buyOrders = stationBuy.length > 0 ? stationBuy : orders.filter((o) => o.is_buy_order);

    if (sellOrders.length === 0 && buyOrders.length === 0) {
      return this.fetchAveragePrice(typeId);
    }

    const sellMin = sellOrders.length > 0 ? Math.min(...sellOrders.map((o) => o.price)) : undefined;
    const buyMax = buyOrders.length > 0 ? Math.max(...buyOrders.map((o) => o.price)) : undefined;
    // Unidades disponibles **al mejor precio** (no la suma de todo el libro:
    // el volumen total del libro se muestra en el detalle de órdenes).
    const sellVolume = sellOrders
      .filter((o) => o.price === sellMin)
      .reduce((acc, o) => acc + (o.volume_remain || 0), 0);
    const buyVolume = buyOrders
      .filter((o) => o.price === buyMax)
      .reduce((acc, o) => acc + (o.volume_remain || 0), 0);
    const fetchedAt = new Date().toISOString();

    return {
      typeId,
      sellMin,
      buyMax,
      sellVolume: sellOrders.length > 0 ? sellVolume : undefined,
      buyVolume: buyOrders.length > 0 ? buyVolume : undefined,
      averagePrice: sellMin !== undefined && buyMax !== undefined ? (sellMin + buyMax) / 2 : (sellMin ?? buyMax),
      lastUpdated: fetchedAt,
      stationName: this.isGlobalMarket(typeId)
        ? 'Jita IV - Moon 4 · Mercado global'
        : 'Jita IV - Moon 4 (The Forge)',
      source: 'orders',
      fetchedAt,
      stale: false,
    };
  }

  /**
   * Ítems sin órdenes (PLEX en The Forge): ESI publica el precio promedio de
   * las últimas 24 h en `/markets/prices/`. Es el dato que muestran las demás apps.
   */
  private async fetchAveragePrice(typeId: number): Promise<MarketPrice> {
    const averages = await this.loadAveragePrices();
    const average = averages.get(typeId);
    if (!average || average <= 0) {
      throw new MarketDataUnavailableError(typeId);
    }

    const fetchedAt = new Date().toISOString();
    return {
      typeId,
      sellMin: average,
      buyMax: average,
      averagePrice: average,
      lastUpdated: fetchedAt,
      stationName: this.isGlobalMarket(typeId)
        ? 'Promedio global 24 h'
        : 'Promedio regional 24 h (The Forge)',
      source: 'average',
      fetchedAt,
      stale: false,
    };
  }

  private async loadAveragePrices(): Promise<Map<number, number>> {
    if (this.averagePrices && Date.now() - this.averagePrices.at < 10 * 60 * 1000) {
      return this.averagePrices.byType;
    }

    const response = await this.esiGet(`${ESI_BASE}/markets/prices/?datasource=tranquility`, 30000);
    const rows = (await response.json()) as EsiAveragePrice[];
    const byType = new Map<number, number>();
    for (const row of rows) {
      byType.set(row.type_id, row.average_price);
    }
    this.averagePrices = { at: Date.now(), byType };
    return byType;
  }

  /** Órdenes de la región del tipo, recorriendo todas las páginas de `X-Pages`. */
  private fetchOrders(typeId: number): Promise<EsiOrder[]> {
    return this.fetchOrderPages(typeId, 'all');
  }

  /** Solo órdenes de venta (el libro del detalle). */
  private fetchSellOrders(typeId: number): Promise<EsiOrder[]> {
    return this.fetchOrderPages(typeId, 'sell');
  }

  private async fetchOrderPages(typeId: number, orderType: 'all' | 'sell'): Promise<EsiOrder[]> {
    const base =
      `${ESI_BASE}/markets/${this.regionFor(typeId)}/orders/` +
      `?datasource=tranquility&order_type=${orderType}&type_id=${typeId}`;

    const first = await this.esiGet(`${base}&page=1`);
    const pages = Math.max(1, Math.min(Number(first.headers.get('x-pages') ?? 1) || 1, 10));
    const orders = (await first.json()) as EsiOrder[];

    for (let page = 2; page <= pages; page++) {
      const response = await this.esiGet(`${base}&page=${page}`);
      orders.push(...((await response.json()) as EsiOrder[]));
    }

    return orders;
  }

  // ──────────────────────────────────────────────────────
  // Libro de órdenes de venta (detalle de Mercado)
  // ──────────────────────────────────────────────────────

  /**
   * Órdenes de venta de la región del ítem (The Forge, o el mercado global de
   * PLEX) para el detalle de Mercado.
   *
   * Devuelve las `SELL_ORDER_LIMIT` más baratas con estación y vencimiento, más
   * el total real de órdenes/unidades de la región. Se cachea 5 min en memoria y
   * en SQLite; si no hay red se devuelve lo guardado con `stale = true`.
   *
   * Un libro vacío es un dato válido, no un error.
   */
  getSellOrders(typeId: number, options: { force?: boolean } = {}): Promise<SellOrderBook> {
    const inFlight = this.bookRequests.get(typeId);
    if (inFlight && !options.force) {
      return inFlight;
    }

    const request = this.doGetSellOrders(typeId, options).finally(() => {
      this.bookRequests.delete(typeId);
    });
    this.bookRequests.set(typeId, request);
    return request;
  }

  private async doGetSellOrders(
    typeId: number,
    options: { force?: boolean },
  ): Promise<SellOrderBook> {
    const regionId = this.regionFor(typeId);

    if (!options.force) {
      const memo = this.orderBooks.get(typeId);
      if (memo && Date.now() - memo.at < this.PRICE_TTL_MS) {
        return memo.book;
      }
    }

    const cachedMeta = options.force
      ? await this.orderBook.getBookMeta(typeId, regionId)
      : await this.orderBook.getFreshBookMeta(typeId, regionId);

    if (!options.force && cachedMeta) {
      const book = await this.readStoredBook(typeId, false);
      if (book) {
        this.orderBooks.set(typeId, { at: Date.now(), book });
        return book;
      }
    }

    try {
      const book = await this.fetchSellOrderBook(typeId);
      this.offlineSubject.next(false);
      this.orderBooks.set(typeId, { at: Date.now(), book });
      return book;
    } catch (error) {
      console.warn(`[market] sin red para el libro de ${typeId}; uso la caché si existe`, error);
      this.offlineSubject.next(true);
      const stored = await this.readStoredBook(typeId, true);
      if (stored) {
        return stored;
      }
      throw error;
    }
  }

  /** Descarga el libro, resuelve nombres, lo guarda y lo devuelve ordenado. */
  private async fetchSellOrderBook(typeId: number): Promise<SellOrderBook> {
    const regionId = this.regionFor(typeId);
    const all = (await this.fetchSellOrders(typeId)).filter((order) => !order.is_buy_order);
    const totalCount = all.length;
    const totalVolume = all.reduce((acc, order) => acc + (order.volume_remain || 0), 0);

    const cheapest = all
      .slice()
      .sort((a, b) => a.price - b.price || b.volume_remain - a.volume_remain)
      .slice(0, this.SELL_ORDER_LIMIT);

    const names = await this.resolveLocationNames(
      [...new Set(cheapest.map((order) => order.location_id))],
    );

    const fetchedAt = new Date().toISOString();
    const orders: SellOrder[] = cheapest.map((order) => ({
      orderId: order.order_id,
      price: order.price,
      volumeRemain: order.volume_remain,
      locationId: order.location_id,
      locationName: names.get(order.location_id) ?? `Estación ${order.location_id}`,
      issued: order.issued,
      expiresAt: orderExpiry(order.issued, order.duration),
    }));

    await this.orderBook.replaceBook(
      {
        type_id: typeId,
        region_id: regionId,
        total_count: totalCount,
        total_volume: totalVolume,
        fetched_at: fetchedAt,
        expires_at: new Date(Date.now() + this.PRICE_TTL_MS).toISOString(),
      },
      orders.map((order) => ({
        order_id: order.orderId,
        type_id: typeId,
        region_id: regionId,
        price: order.price,
        volume_remain: order.volumeRemain,
        volume_total: null,
        location_id: order.locationId,
        location_name: order.locationName,
        issued: order.issued,
        expires_at: order.expiresAt,
        fetched_at: fetchedAt,
      })),
    );

    return {
      typeId,
      regionId,
      regionName: this.regionLabel(typeId),
      orders,
      totalCount,
      totalVolume,
      fetchedAt,
      stale: false,
    };
  }

  /** Lee el libro guardado; `null` si nunca se descargó (aunque sea viejo). */
  private async readStoredBook(typeId: number, stale: boolean): Promise<SellOrderBook | null> {
    const regionId = this.regionFor(typeId);
    const meta = await this.orderBook.getBookMeta(typeId, regionId);
    if (!meta) {
      return null;
    }

    const rows = await this.orderBook.listOrders(typeId, regionId, this.SELL_ORDER_LIMIT);
    const orders: SellOrder[] = rows.map((row) => ({
      orderId: row.order_id,
      price: row.price,
      volumeRemain: row.volume_remain,
      locationId: row.location_id,
      locationName: row.location_name || `Estación ${row.location_id}`,
      issued: row.issued ?? '',
      expiresAt: row.expires_at ?? '',
    }));

    return {
      typeId,
      regionId,
      regionName: this.regionLabel(typeId),
      orders,
      totalCount: meta.total_count,
      totalVolume: meta.total_volume,
      fetchedAt: meta.fetched_at,
      stale,
    };
  }

  /**
   * Nombres de estación/structure vía `POST /universe/names/`.
   * Primero usa `market_locations`; solo pide a ESI los ids que faltan.
   * Si el lote falla (un id inválido tumba todo el request) se sigue sin nombre.
   */
  private async resolveLocationNames(ids: number[]): Promise<Map<number, string>> {
    const names = new Map<number, string>();
    if (ids.length === 0) {
      return names;
    }

    const cached = await this.orderBook.listLocations(ids);
    for (const row of cached) {
      names.set(row.location_id, row.name);
    }

    const missing = ids.filter((id) => !names.has(id));
    if (missing.length === 0) {
      return names;
    }

    const fetchedAt = new Date().toISOString();
    const records: { location_id: number; name: string; fetched_at: string }[] = [];

    for (let i = 0; i < missing.length; i += this.NAME_BATCH) {
      const batch = missing.slice(i, i + this.NAME_BATCH);
      try {
        const response = await fetch(`${ESI_BASE}/universe/names/?datasource=tranquility`, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify(batch),
        });
        if (!response.ok) {
          // Un id inaccesible (p. ej. una structure privada) tumba el lote entero:
          // se reintenta de a uno para rescatar el resto de los nombres.
          console.warn(`[market] /universe/names/ respondió ${response.status}; reintento individual`);
          const rescued = await this.resolveNamesOneByOne(batch);
          for (const row of rescued) {
            names.set(row.id, row.name);
            records.push({ location_id: row.id, name: row.name, fetched_at: fetchedAt });
          }
          continue;
        }
        const rows = (await response.json()) as EsiName[];
        for (const row of rows) {
          names.set(row.id, row.name);
          records.push({ location_id: row.id, name: row.name, fetched_at: fetchedAt });
        }
      } catch (error) {
        console.warn('[market] no se pudieron resolver nombres de estación', error);
      }
    }

    if (records.length > 0) {
      try {
        await this.orderBook.putLocations(records);
      } catch (error) {
        console.warn('[market] no se pudieron guardar los nombres de estación', error);
      }
    }

    return names;
  }

  /** Resuelve cada id por separado (lotes chicos, solo si el lote grande falló). */
  private async resolveNamesOneByOne(ids: number[]): Promise<EsiName[]> {
    const found: EsiName[] = [];
    for (const id of ids) {
      try {
        const response = await fetch(`${ESI_BASE}/universe/names/?datasource=tranquility`, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify([id]),
        });
        if (!response.ok) {
          continue;
        }
        found.push(...((await response.json()) as EsiName[]));
      } catch {
        // Se ignora: el nombre queda como «Estación <id>».
      }
    }
    return found;
  }

  /**
   * Historial diario de The Forge. Se guarda en SQLite con TTL de 24 h; sin red
   * se devuelve lo guardado (aunque esté vencido).
   *
   * `seriesMissing` distingue «ESI no publica historial para este tipo» de
   * «todavía no hay datos guardados».
   */
  getPriceHistory(typeId: number, days = 30): Promise<PriceHistoryResult> {
    const key = `${typeId}_${days}`;
    const inFlight = this.historyRequests.get(key);
    if (inFlight) {
      return inFlight;
    }

    const request = this.doGetPriceHistory(typeId, days).finally(() => {
      this.historyRequests.delete(key);
    });
    this.historyRequests.set(key, request);
    return request;
  }

  private async doGetPriceHistory(typeId: number, days: number): Promise<PriceHistoryResult> {
    const regionId = this.regionFor(typeId);
    const info = await this.cache.historyInfo(typeId, regionId);
    const isFresh =
      !!info.fetchedAt && Date.now() - Date.parse(info.fetchedAt) < this.HISTORY_TTL_MS;

    if (isFresh && info.count >= days) {
      return { points: await this.readCachedHistory(typeId, days), seriesMissing: false };
    }

    // ESI ya dijo que no hay serie para este tipo hace poco: no repetir el request.
    const missingAt = this.missingHistory.get(typeId);
    if (missingAt && Date.now() - missingAt < this.HISTORY_TTL_MS) {
      return { points: await this.readCachedHistory(typeId, days), seriesMissing: true };
    }

    try {
      const points = await this.fetchHistory(typeId);
      const fetchedAt = new Date().toISOString();
      const records: PriceHistoryRecord[] = points.map((point) => ({
        type_id: typeId,
        region_id: regionId,
        date: point.date,
        average: point.average,
        highest: point.highest,
        lowest: point.lowest,
        volume: point.volume,
        order_count: point.orderCount,
        fetched_at: fetchedAt,
      }));
      await this.cache.putHistory(records);

      if (points.length === 0) {
        this.missingHistory.set(typeId, Date.now());
      } else {
        this.missingHistory.delete(typeId);
      }

      this.offlineSubject.next(false);
      return { points: points.slice(-days), seriesMissing: points.length === 0 };
    } catch (error) {
      console.warn(`[market] sin red para el historial de ${typeId}`, error);
      this.offlineSubject.next(true);
      const points = await this.readCachedHistory(typeId, days);
      return {
        points,
        seriesMissing: points.length === 0 && this.missingHistory.has(typeId),
      };
    }
  }

  private async readCachedHistory(typeId: number, days: number): Promise<PriceHistoryPoint[]> {
    const rows = await this.cache.listHistory(typeId, this.regionFor(typeId), days);
    return rows.map((row) => ({
      date: row.date,
      average: row.average ?? 0,
      highest: row.highest ?? row.average ?? 0,
      lowest: row.lowest ?? row.average ?? 0,
      volume: row.volume ?? 0,
      orderCount: row.order_count ?? 0,
    }));
  }

  private async fetchHistory(typeId: number): Promise<PriceHistoryPoint[]> {
    const url =
      `${ESI_BASE}/markets/${this.regionFor(typeId)}/history/` +
      `?datasource=tranquility&type_id=${typeId}`;
    const response = await this.esiGet(url, 30000, true);

    if (response.status === 404) {
      return [];
    }

    const rows = (await response.json()) as EsiHistoryRow[];
    return rows.slice(-this.HISTORY_MAX_DAYS).map((row) => ({
      date: row.date,
      average: row.average,
      highest: row.highest,
      lowest: row.lowest,
      volume: row.volume,
      orderCount: row.order_count,
    }));
  }

  /** GET a ESI con timeout; lanza si la respuesta no es 2xx (salvo `allowNotFound`). */
  private async esiGet(
    url: string,
    timeoutMs = 15000,
    allowNotFound = false,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!response.ok && !(allowNotFound && response.status === 404)) {
        throw new Error(`ESI ${response.status} en ${url}`);
      }
      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  private fromCache(row: MarketCacheRecord, stale: boolean): MarketPrice {
    const isAverage = row.source === 'average';
    const isGlobal = row.region_id === this.PLEX_REGION_ID;
    return {
      typeId: row.type_id,
      sellMin: row.sell_min ?? undefined,
      buyMax: row.buy_max ?? undefined,
      sellVolume: row.sell_volume ?? undefined,
      buyVolume: row.buy_volume ?? undefined,
      averagePrice:
        row.sell_min !== null && row.buy_max !== null
          ? (row.sell_min + row.buy_max) / 2
          : (row.sell_min ?? row.buy_max ?? undefined),
      lastUpdated: row.fetched_at,
      stationName: isAverage
        ? (isGlobal ? 'Promedio global 24 h' : 'Promedio regional 24 h (The Forge)')
        : (isGlobal
            ? 'Jita IV - Moon 4 · Mercado global'
            : 'Jita IV - Moon 4 (The Forge)'),
      source: isAverage ? 'average' : 'orders',
      fetchedAt: row.fetched_at,
      stale,
    };
  }

  // ──────────────────────────────────────────────────────
  // Favoritos y analyzer
  // ──────────────────────────────────────────────────────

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
