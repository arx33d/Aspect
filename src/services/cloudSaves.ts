import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { HikingRoute, SelectedMountain } from '../core/types';

export interface SavedPeak {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
  savedAt: number;
}

export interface SavedRoute {
  id: string;
  peakName: string;
  peakLat: number;
  peakLon: number;
  route: HikingRoute;
  savedAt: number;
}

export function getPeakSaveId(lat: number, lon: number): string {
  return `${lat.toFixed(4)}_${lon.toFixed(4)}`;
}

export function getRouteSaveId(
  peakLat: number,
  peakLon: number,
  routeId: string
): string {
  return `${peakLat.toFixed(4)}_${peakLon.toFixed(4)}_${routeId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

function peaksStorageKey(uid: string | null): string {
  return `aspect_saved_peaks_${uid ?? 'guest'}`;
}

function routesStorageKey(uid: string | null): string {
  return `aspect_saved_routes_${uid ?? 'guest'}`;
}

function readLocal<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function writeLocal<T>(key: string, items: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadSavedItems(uid: string | null): Promise<{
  peaks: SavedPeak[];
  routes: SavedRoute[];
  cloudSynced: boolean;
}> {
  const localPeaks = readLocal<SavedPeak>(peaksStorageKey(uid));
  const localRoutes = readLocal<SavedRoute>(routesStorageKey(uid));

  if (!uid) {
    return { peaks: localPeaks, routes: localRoutes, cloudSynced: false };
  }

  try {
    const [peaksSnap, routesSnap] = await Promise.all([
      getDocs(
        query(collection(db, 'users', uid, 'savedPeaks'), orderBy('savedAt', 'desc'))
      ),
      getDocs(
        query(collection(db, 'users', uid, 'savedRoutes'), orderBy('savedAt', 'desc'))
      ),
    ]);

    const cloudPeaks: SavedPeak[] = peaksSnap.docs.map((d) => d.data() as SavedPeak);
    const cloudRoutes: SavedRoute[] = routesSnap.docs.map((d) => {
      const data = d.data() as {
        id: string;
        peakName: string;
        peakLat: number;
        peakLon: number;
        savedAt: number;
        routeMeta: Omit<HikingRoute, 'coordinates'>;
        coordinatesJson: string;
      };
      return {
        id: data.id,
        peakName: data.peakName,
        peakLat: data.peakLat,
        peakLon: data.peakLon,
        savedAt: data.savedAt,
        route: {
          ...data.routeMeta,
          coordinates: JSON.parse(data.coordinatesJson) as Array<[number, number]>,
        },
      };
    });

    writeLocal(peaksStorageKey(uid), cloudPeaks);
    writeLocal(routesStorageKey(uid), cloudRoutes);
    return { peaks: cloudPeaks, routes: cloudRoutes, cloudSynced: true };
  } catch {
    return { peaks: localPeaks, routes: localRoutes, cloudSynced: false };
  }
}

export async function savePeakItem(
  uid: string | null,
  mountain: SelectedMountain
): Promise<SavedPeak> {
  const id = getPeakSaveId(mountain.lat, mountain.lon);
  const item: SavedPeak = {
    id,
    name: mountain.name,
    subtitle: mountain.subtitle,
    lat: mountain.lat,
    lon: mountain.lon,
    savedAt: Date.now(),
  };

  const existing = readLocal<SavedPeak>(peaksStorageKey(uid)).filter((p) => p.id !== id);
  writeLocal(peaksStorageKey(uid), [item, ...existing]);

  if (uid) {
    try {
      await setDoc(doc(db, 'users', uid, 'savedPeaks', id), item);
    } catch {
      // Local cache already updated
    }
  }
  return item;
}

export async function removePeakItem(
  uid: string | null,
  id: string
): Promise<void> {
  const existing = readLocal<SavedPeak>(peaksStorageKey(uid)).filter((p) => p.id !== id);
  writeLocal(peaksStorageKey(uid), existing);

  if (uid) {
    try {
      await deleteDoc(doc(db, 'users', uid, 'savedPeaks', id));
    } catch {
      // Local cache already updated
    }
  }
}

export async function saveRouteItem(
  uid: string | null,
  mountain: SelectedMountain,
  route: HikingRoute
): Promise<SavedRoute> {
  const id = getRouteSaveId(mountain.lat, mountain.lon, route.id);
  const item: SavedRoute = {
    id,
    peakName: mountain.name,
    peakLat: mountain.lat,
    peakLon: mountain.lon,
    route,
    savedAt: Date.now(),
  };

  const existing = readLocal<SavedRoute>(routesStorageKey(uid)).filter((r) => r.id !== id);
  writeLocal(routesStorageKey(uid), [item, ...existing]);

  if (uid) {
    try {
      const { coordinates, ...routeMeta } = route;
      await setDoc(doc(db, 'users', uid, 'savedRoutes', id), {
        id,
        peakName: mountain.name,
        peakLat: mountain.lat,
        peakLon: mountain.lon,
        savedAt: item.savedAt,
        routeMeta,
        coordinatesJson: JSON.stringify(coordinates),
      });
    } catch {
      // Local cache already updated
    }
  }
  return item;
}

export async function removeRouteItem(
  uid: string | null,
  id: string
): Promise<void> {
  const existing = readLocal<SavedRoute>(routesStorageKey(uid)).filter((r) => r.id !== id);
  writeLocal(routesStorageKey(uid), existing);

  if (uid) {
    try {
      await deleteDoc(doc(db, 'users', uid, 'savedRoutes', id));
    } catch {
      // Local cache already updated
    }
  }
}
