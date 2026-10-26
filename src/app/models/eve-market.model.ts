export interface EveItem {
  typeId: number;
  name: string;
  categoryName: string;
  groupName: string;
  description?: string;
  iconUrl?: string;
}

export interface EveCategory {
  name: string;
  icon: string;
  groups: {
    name: string;
    items: EveItem[];
  }[];
}

export interface MarketPrice {
  typeId: number;
  sellMin?: number;
  buyMax?: number;
  sellVolume?: number;
  buyVolume?: number;
  averagePrice?: number;
  lastUpdated: string;
  stationName?: string;
  /** Origen del dato: órdenes reales de Jita o promedio regional (ítems sin órdenes). */
  source: 'orders' | 'average';
  /** Momento (ISO 8601) en que ESI devolvió el dato. */
  fetchedAt: string;
  /** `true` si se muestra un dato guardado (sin red o vencido). */
  stale: boolean;
}

export interface PriceHistoryPoint {
  date: string;
  average: number;
  highest: number;
  lowest: number;
  volume: number;
  orderCount: number;
}

/**
 * Resultado de la serie histórica.
 *
 * `seriesMissing` distingue «ESI no publica historial para este tipo» (PLEX
 * responde `[]`) de «no hay datos guardados porque nunca hubo red».
 */
export interface PriceHistoryResult {
  points: PriceHistoryPoint[];
  seriesMissing: boolean;
}

/** Una orden de venta abierta en la región (The Forge). */
export interface SellOrder {
  orderId: number;
  price: number;
  volumeRemain: number;
  locationId: number;
  locationName: string;
  /** Vencimiento calculado con `issued + duration` (ISO 8601). */
  expiresAt: string;
  issued: string;
}

/** Libro de órdenes de venta de un tipo, ordenado de más barata a más cara. */
export interface SellOrderBook {
  typeId: number;
  /** Región de la que salieron las órdenes (The Forge o el mercado global de PLEX). */
  regionId: number;
  /** Nombre legible de la región para la UI. */
  regionName: string;
  /** Las más baratas primero (máximo 60 para no saturar el sheet). */
  orders: SellOrder[];
  /** Total de órdenes de venta en la región (puede ser mayor que `orders`). */
  totalCount: number;
  /** Unidades totales en venta en la región. */
  totalVolume: number;
  fetchedAt: string;
  /** `true` si el libro viene de SQLite (sin red). */
  stale: boolean;
}

export interface UserProfile {
  app_user_id?: number;     // ID numérico en la tabla users de MySQL
  username: string;
  characterId?: number;
  portraitUrl: string;
  corporation?: string;
  corporationId?: number;
  corporationLogoUrl?: string;
  alliance?: string;
  allianceId?: number;
  allianceLogoUrl?: string;
  securityStatus?: number;
}

// Usuario almacenado en la "base de datos" local del dispositivo
export interface StoredUser {
  username: string;
  passwordHash: string;     // SHA-256 hex de la contraseña
  characterId?: number;
  portraitUrl: string;
  corporation?: string;
  registeredAt: string;     // ISO date string
}


/** Personaje EVE Online vinculado mediante OAuth ESI */
export interface EveCharacter {
  character_id: number;
  character_name: string;
  account_label: 'Main' | 'Alt' | string;
  token_expires: string;
  portrait_url: string;
  created_at: string;
}
