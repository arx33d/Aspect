import type * as maplibregl from 'maplibre-gl';
import { sharedDemSource } from './demTileSampler';

const EARTH_CIRCUMFERENCE_M = 40075016.686;

function tileCenterCellSizeM(z: number, y: number, tileSize: number): number {
  const n = Math.PI - (2 * Math.PI * (y + 0.5)) / 2 ** z;
  const cosLat = 1 / Math.cosh(n);
  return (EARTH_CIRCUMFERENCE_M * cosLat) / (tileSize * 2 ** z);
}

function parseTileCoords(url: string): { z: number; x: number; y: number } | null {
  const match = url.match(/(\d+)\/(\d+)\/(\d+)/);
  if (!match) return null;
  return {
    z: Number(match[1]),
    x: Number(match[2]),
    y: Number(match[3]),
  };
}

async function encodeRgbaToPngBuffer(
  rgba: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number
): Promise<ArrayBuffer> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const img = new ImageData(rgba, width, height);
      ctx.putImageData(img, 0, 0);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return blob.arrayBuffer();
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new ArrayBuffer(0);
  const img = new ImageData(rgba, width, height);
  ctx.putImageData(img, 0, 0);
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve(new ArrayBuffer(0));
        return;
      }
      blob.arrayBuffer().then(resolve);
    }, 'image/png');
  });
}

async function renderTerrainOverlayTile(
  mode: 'slope' | 'aspect',
  url: string
): Promise<{ data: ArrayBuffer }> {
  const coords = parseTileCoords(url);
  if (!coords) return { data: new ArrayBuffer(0) };

  const { z, x, y } = coords;
  const n = 2 ** z;
  const wrappedX = ((x % n) + n) % n;
  const clampedY = Math.max(0, Math.min(n - 1, y));

  const tile = await sharedDemSource.getDemTile(z, wrappedX, clampedY);
  const w = tile.width;
  const h = tile.height;
  const elev = tile.data;
  const cellM = Math.max(0.5, tileCenterCellSizeM(z, clampedY, w));
  const inv8Cell = 1 / (8 * cellM);
  const radToDeg = 180 / Math.PI;

  const rgba = new Uint8ClampedArray(new ArrayBuffer(w * h * 4));

  for (let py = 0; py < h; py++) {
    const ym1 = py > 0 ? py - 1 : 0;
    const yp1 = py < h - 1 ? py + 1 : h - 1;
    const rowM1 = ym1 * w;
    const row0 = py * w;
    const rowP1 = yp1 * w;

    for (let px = 0; px < w; px++) {
      const xm1 = px > 0 ? px - 1 : 0;
      const xp1 = px < w - 1 ? px + 1 : w - 1;

      const z0 = elev[rowM1 + xm1];
      const z1 = elev[rowM1 + px];
      const z2 = elev[rowM1 + xp1];
      const z3 = elev[row0 + xm1];
      const z5 = elev[row0 + xp1];
      const z6 = elev[rowP1 + xm1];
      const z7 = elev[rowP1 + px];
      const z8 = elev[rowP1 + xp1];

      const dzdx = (z2 + 2 * z5 + z8 - (z0 + 2 * z3 + z6)) * inv8Cell;
      const dzdy = (z6 + 2 * z7 + z8 - (z0 + 2 * z1 + z2)) * inv8Cell;
      const gradMag = Math.hypot(dzdx, dzdy);
      const slopeDeg = Math.atan(gradMag) * radToDeg;

      const outIdx = (row0 + px) * 4;

      if (mode === 'slope') {
        if (slopeDeg < 27) {
          continue;
        } else if (slopeDeg < 30) {
          rgba[outIdx] = 250;
          rgba[outIdx + 1] = 204;
          rgba[outIdx + 2] = 21;
          rgba[outIdx + 3] = 140;
        } else if (slopeDeg < 35) {
          rgba[outIdx] = 249;
          rgba[outIdx + 1] = 115;
          rgba[outIdx + 2] = 22;
          rgba[outIdx + 3] = 160;
        } else if (slopeDeg < 45) {
          rgba[outIdx] = 239;
          rgba[outIdx + 1] = 68;
          rgba[outIdx + 2] = 68;
          rgba[outIdx + 3] = 175;
        } else {
          rgba[outIdx] = 168;
          rgba[outIdx + 1] = 85;
          rgba[outIdx + 2] = 247;
          rgba[outIdx + 3] = 188;
        }
      } else {
        if (slopeDeg < 5) continue;
        const rawAspect = Math.atan2(-dzdx, dzdy) * radToDeg;
        const aspectDeg = ((rawAspect % 360) + 360) % 360;

        if (aspectDeg >= 300 || aspectDeg < 60) {
          // N / NE / NW: Cool Blue-Cyan
          rgba[outIdx] = 56;
          rgba[outIdx + 1] = 189;
          rgba[outIdx + 2] = 248;
          rgba[outIdx + 3] = 132;
        } else if (aspectDeg < 120) {
          // E: Warm Gold
          rgba[outIdx] = 250;
          rgba[outIdx + 1] = 204;
          rgba[outIdx + 2] = 21;
          rgba[outIdx + 3] = 132;
        } else if (aspectDeg < 240) {
          // S / SE / SW: Warm Orange-Red
          rgba[outIdx] = 249;
          rgba[outIdx + 1] = 115;
          rgba[outIdx + 2] = 22;
          rgba[outIdx + 3] = 140;
        } else {
          // W: Amber
          rgba[outIdx] = 245;
          rgba[outIdx + 1] = 158;
          rgba[outIdx + 2] = 11;
          rgba[outIdx + 3] = 132;
        }
      }
    }
  }

  const data = await encodeRgbaToPngBuffer(rgba, w, h);
  return { data };
}

let overlayProtocolsRegistered = false;

export function registerTerrainOverlayProtocols(ml: typeof maplibregl): void {
  if (overlayProtocolsRegistered) return;
  overlayProtocolsRegistered = true;

  ml.addProtocol('aspect-slope', (params) => renderTerrainOverlayTile('slope', params.url));
  ml.addProtocol('aspect-aspect', (params) => renderTerrainOverlayTile('aspect', params.url));
}
