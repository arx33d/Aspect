import type {
  HikingRoute,
  MountainSector,
  SectorSample,
} from './types';
import type { FullWeatherForecast } from '../services/openMeteo';

const DB_NAME = 'aspect-offline-v1';
const DB_VERSION = 1;
const STORE_SECTORS = 'sectors';
const STORE_ROUTES = 'routes';
const STORE_FORECASTS = 'forecasts';

export function coordCacheKey(lat: number, lon: number): string {
  return `${lat.toFixed(3)},${lon.toFixed(3)}`;
}

interface CacheEnvelope<T> {
  key: string;
  savedAt: number;
  data: T;
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SECTORS)) {
          db.createObjectStore(STORE_SECTORS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_ROUTES)) {
          db.createObjectStore(STORE_ROUTES, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_FORECASTS)) {
          db.createObjectStore(STORE_FORECASTS, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openOfflineDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => {
        const res = req.result as CacheEnvelope<T> | undefined;
        resolve(res ? res.data : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut<T>(storeName: string, key: string, data: T): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const envelope: CacheEnvelope<T> = { key, savedAt: Date.now(), data };
      store.put(envelope);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getCachedSector(
  lat: number,
  lon: number,
  sector: MountainSector
): Promise<SectorSample | null> {
  return idbGet<SectorSample>(STORE_SECTORS, `${coordCacheKey(lat, lon)}:${sector}`);
}

export async function setCachedSector(
  lat: number,
  lon: number,
  sector: MountainSector,
  sample: SectorSample
): Promise<void> {
  return idbPut(STORE_SECTORS, `${coordCacheKey(lat, lon)}:${sector}`, sample);
}

export async function getCachedRoutes(
  lat: number,
  lon: number
): Promise<HikingRoute[] | null> {
  return idbGet<HikingRoute[]>(STORE_ROUTES, coordCacheKey(lat, lon));
}

export async function setCachedRoutes(
  lat: number,
  lon: number,
  routes: HikingRoute[]
): Promise<void> {
  return idbPut(STORE_ROUTES, coordCacheKey(lat, lon), routes);
}

export async function getCachedForecast(
  lat: number,
  lon: number
): Promise<FullWeatherForecast | null> {
  return idbGet<FullWeatherForecast>(STORE_FORECASTS, coordCacheKey(lat, lon));
}

export async function setCachedForecast(
  lat: number,
  lon: number,
  forecast: FullWeatherForecast
): Promise<void> {
  return idbPut(STORE_FORECASTS, coordCacheKey(lat, lon), forecast);
}
