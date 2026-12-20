import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  BIOME_MAP,
  buildPaletteLut,
  getBiomeColorHex,
  OCEAN_BIOME_IDS,
  STRONGHOLD_RINGS,
  STRUCTURE_MAP,
} from '../engine/metadata';
import { isSlimeChunk } from '../engine/seed';
import type {
  BiomeStatEntry,
  DimensionId,
  HoverInfo,
  MapOverlays,
  MeasurePoint,
  PaletteId,
  StructureKey,
  StructurePoint,
  ThemeId,
  Waypoint,
} from '../engine/types';
import type { WorldEngine } from '../engine/worldEngine';

const TILE_SIZE = 64;
const MAX_CACHED_TILES = 450;

export interface SeedMapCanvasHandle {
  exportPng: (metaLabel: { seed: string; version: string; dimension: string }) => void;
  zoomBy: (factor: number) => void;
}

export interface CameraState {
  x: number;
  z: number;
  zoom: number;
}

interface SeedMapCanvasProps {
  engine: WorldEngine;
  seedNumeric: string;
  seedBig: bigint;
  mcVersion: number;
  dimension: DimensionId;
  blockY: number;
  palette: PaletteId;
  theme: ThemeId;
  cubiomesColors: Uint8Array | null;
  overlays: MapOverlays;
  enabledStructures: Record<StructureKey, boolean>;
  structures: StructurePoint[];
  spawnPoint: { x: number; z: number };
  waypoints: Waypoint[];
  highlightedBiomes: Set<number>;
  visitedIds: Set<string>;
  selectedPointId: string | null;
  pinMode: boolean;
  measureMode: boolean;
  measureA: MeasurePoint | null;
  measureB: MeasurePoint | null;
  camera: CameraState;
  onCameraChange: (cam: CameraState) => void;
  onHoverChange: (info: HoverInfo | null) => void;
  onSelectStructure: (pt: StructurePoint | null) => void;
  onSelectWaypoint: (wp: Waypoint | null) => void;
  onMapClickForPin: (blockX: number, blockZ: number) => void;
  onMeasureClick: (blockX: number, blockZ: number) => void;
  onContextMenuAt: (clientX: number, clientY: number, blockX: number, blockZ: number) => void;
  onViewportBoundsChange: (bounds: {
    minBlockX: number;
    maxBlockX: number;
    minBlockZ: number;
    maxBlockZ: number;
    zoom: number;
  }) => void;
  onBiomeStatsChange: (stats: BiomeStatEntry[]) => void;
  onBusyChange?: (busy: boolean) => void;
  seedLo: number;
  seedHi: number;
}

interface CachedTile {
  key: string;
  scale: 4 | 16 | 64 | 256;
  tileX: number;
  tileZ: number;
  biomes: Int32Array;
  bakedCanvas: HTMLCanvasElement | null;
  bakedStyleKey: string;
  lastUsed: number;
}

function chooseScale(zoom: number): 4 | 16 | 64 | 256 {
  if (zoom >= 0.36) return 4;
  if (zoom >= 0.09) return 16;
  if (zoom >= 0.022) return 64;
  return 256;
}

export function niceScaleBar(zoom: number): { blocks: number; px: number; label: string } {
  const targetPx = 100;
  const approxBlocks = targetPx / zoom;
  const steps = [8, 16, 32, 64, 128, 256, 512, 1000, 2000, 4000, 8000, 16000, 32000, 64000];
  let chosen = steps[steps.length - 1];
  for (const s of steps) {
    if (s >= approxBlocks * 0.6) {
      chosen = s;
      break;
    }
  }
  return {
    blocks: chosen,
    px: chosen * zoom,
    label: chosen >= 1000 ? `${(chosen / 1000).toFixed(chosen % 1000 === 0 ? 0 : 1)}k` : `${chosen} bl`,
  };
}

function niceRulerStep(zoom: number, compact: boolean): number {
  const targetPx = compact ? 86 : 110;
  const approx = targetPx / zoom;
  const steps = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536];
  for (const s of steps) {
    if (s >= approx) return s;
  }
  return 65536;
}

function biomeElevationScore(id: number): number {
  if (id === 24 || id === 47 || id === 48 || id === 49 || id === 50) return -3;
  if (OCEAN_BIOME_IDS.has(id)) return -2;
  if (id === 7 || id === 11) return -1.5;
  if (id === 16 || id === 26 || id === 25 || id === 15) return -0.3;
  if (id === 6 || id === 184) return -0.5;
  if (id === 180 || id === 181) return 3.2;
  if (id === 179 || id === 182 || id === 13 || id === 3 || id === 34) return 2.2;
  if (id === 178 || id === 177 || id === 185 || id === 17 || id === 18 || id === 19 || id === 39 || id === 36)
    return 1.2;
  if (id === 42) return 1.5;
  if (id === 40 || id === 127) return -2;
  return 0.4;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export const SeedMapCanvas = forwardRef<SeedMapCanvasHandle, SeedMapCanvasProps>(
  function SeedMapCanvas(props, ref) {
    const {
      engine,
      seedNumeric,
      seedBig,
      mcVersion,
      dimension,
      blockY,
      palette,
      theme,
      cubiomesColors,
      overlays,
      enabledStructures,
      structures,
      spawnPoint,
      waypoints,
      highlightedBiomes,
      visitedIds,
      selectedPointId,
      pinMode,
      measureMode,
      measureA,
      measureB,
      camera,
      onCameraChange,
      onHoverChange,
      onSelectStructure,
      onSelectWaypoint,
      onMapClickForPin,
      onMeasureClick,
      onContextMenuAt,
      onViewportBoundsChange,
      onBiomeStatsChange,
      onBusyChange,
    } = props;

    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const tilesRef = useRef<Map<string, CachedTile>>(new Map());
    const slimeCacheRef = useRef<{ seed: string; blocks: Map<string, Uint8Array> }>({
      seed: '',
      blocks: new Map(),
    });
    const iconCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
    const inFlightCountRef = useRef(0);
    const worldEpochRef = useRef(0);
    const rafRef = useRef<number | null>(null);
    const cursorWorldRef = useRef<{ x: number; z: number } | null>(null);
    const latestPropsRef = useRef(props);
    latestPropsRef.current = props;

    const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
    const pinchRef = useRef<{
      active: boolean;
      startDist: number;
      startZoom: number;
      anchorWx: number;
      anchorWz: number;
    }>({ active: false, startDist: 1, startZoom: 0.2, anchorWx: 0, anchorWz: 0 });
    const longPressTimerRef = useRef<number | null>(null);
    const longPressFiredRef = useRef(false);

    const dragRef = useRef<{
      active: boolean;
      moved: boolean;
      boxMode: boolean;
      startX: number;
      startY: number;
      curX: number;
      curY: number;
      origCamX: number;
      origCamZ: number;
    }>({
      active: false,
      moved: false,
      boxMode: false,
      startX: 0,
      startY: 0,
      curX: 0,
      curY: 0,
      origCamX: 0,
      origCamZ: 0,
    });

    const hitTargetsRef = useRef<
      Array<
        | { kind: 'struct'; pt: StructurePoint; sx: number; sy: number; r: number }
        | { kind: 'waypoint'; wp: Waypoint; sx: number; sy: number; r: number }
      >
    >([]);

    const [dragging, setDragging] = useState(false);
    const [hoveredTarget, setHoveredTarget] = useState<{
      label: string;
      sub: string;
      icon: string;
      sx: number;
      sy: number;
      accent?: string;
    } | null>(null);

    const effectiveY = dimension === 1 ? 64 : blockY;
    const worldKey = `${mcVersion}:${dimension}:${seedNumeric}:${dimension === 1 ? 0 : Math.floor(effectiveY / 4)}`;
    const styleKey = `${palette}:${overlays.biomeBorders ? 1 : 0}:${overlays.reliefShading ? 1 : 0}:${Array.from(highlightedBiomes).sort((a, b) => a - b).join(',')}`;

    const paletteLutRef = useRef<Uint8Array>(buildPaletteLut(palette, cubiomesColors));
    useEffect(() => {
      paletteLutRef.current = buildPaletteLut(palette, cubiomesColors);
    }, [palette, cubiomesColors]);

    const scheduleDrawRef = useRef<() => void>(() => {});

    const clearLongPress = () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    };

    const getIcon = useCallback((src: string): HTMLImageElement | null => {
      let img = iconCacheRef.current.get(src);
      if (!img) {
        img = new Image();
        img.src = src;
        img.onload = () => scheduleDrawRef.current();
        iconCacheRef.current.set(src, img);
      }
      return img.complete && img.naturalWidth > 0 ? img : null;
    }, []);

    const bakeTile = useCallback((tile: CachedTile, curStyleKey: string): HTMLCanvasElement => {
      if (tile.bakedCanvas && tile.bakedStyleKey === curStyleKey) return tile.bakedCanvas;
      const p = latestPropsRef.current;
      const lut = paletteLutRef.current;
      const highlightActive = p.highlightedBiomes.size > 0;
      const borders = p.overlays.biomeBorders;
      const relief = p.overlays.reliefShading;

      const c = tile.bakedCanvas ?? document.createElement('canvas');
      if (c.width !== TILE_SIZE || c.height !== TILE_SIZE) {
        c.width = TILE_SIZE;
        c.height = TILE_SIZE;
      }
      const ctx = c.getContext('2d')!;
      const img = ctx.createImageData(TILE_SIZE, TILE_SIZE);
      const data = img.data;
      const biomes = tile.biomes;

      for (let z = 0; z < TILE_SIZE; z++) {
        for (let x = 0; x < TILE_SIZE; x++) {
          const idx = z * TILE_SIZE + x;
          const rawId = biomes[idx];
          const id = rawId >= 0 && rawId < 256 ? rawId : 0;
          let r = lut[id * 3];
          let g = lut[id * 3 + 1];
          let b = lut[id * 3 + 2];

          const isMatch = !highlightActive || p.highlightedBiomes.has(id);

          if (!isMatch) {
            const lum = (r * 0.299 + g * 0.587 + b * 0.114) * 0.26 + 10;
            r = lum;
            g = lum;
            b = lum;
          } else {
            if (relief) {
              const eSelf = biomeElevationScore(id);
              const eLeft = x > 0 ? biomeElevationScore(biomes[idx - 1]) : eSelf;
              const eUp = z > 0 ? biomeElevationScore(biomes[idx - TILE_SIZE]) : eSelf;
              const slope = eSelf - eLeft + (eSelf - eUp);
              if (slope !== 0) {
                const delta = Math.max(-24, Math.min(24, slope * 6.5));
                r = Math.max(0, Math.min(255, r + delta));
                g = Math.max(0, Math.min(255, g + delta));
                b = Math.max(0, Math.min(255, b + delta));
              }
            }

            if (borders) {
              const bRight = x < TILE_SIZE - 1 ? biomes[idx + 1] : rawId;
              const bDown = z < TILE_SIZE - 1 ? biomes[idx + TILE_SIZE] : rawId;
              if (bRight !== rawId || bDown !== rawId) {
                const factor = highlightActive ? 0.92 : 0.78;
                r *= factor;
                g *= factor;
                b *= factor;
              }
            }

            if (highlightActive && isMatch) {
              r = Math.min(255, r * 1.08 + 6);
              g = Math.min(255, g * 1.08 + 6);
              b = Math.min(255, b * 1.08 + 6);
            }
          }

          const o = idx * 4;
          data[o] = r;
          data[o + 1] = g;
          data[o + 2] = b;
          data[o + 3] = 255;
        }
      }

      ctx.putImageData(img, 0, 0);
      tile.bakedCanvas = c;
      tile.bakedStyleKey = curStyleKey;
      return c;
    }, []);

    const prevWorldKeyRef = useRef(worldKey);
    useEffect(() => {
      if (prevWorldKeyRef.current !== worldKey) {
        prevWorldKeyRef.current = worldKey;
        worldEpochRef.current++;
        engine.clearQueuedTiles();
        tilesRef.current.clear();
        inFlightCountRef.current = 0;
        onBusyChange?.(false);
      }
    }, [worldKey, engine, onBusyChange]);

    const renderScene = useCallback(
      (
        ctx: CanvasRenderingContext2D,
        width: number,
        height: number,
        p: SeedMapCanvasProps,
        requestMissingTiles: boolean,
      ) => {
        const curCam = p.camera;
        const zoom = curCam.zoom;
        const curStyleKey = `${p.palette}:${p.overlays.biomeBorders ? 1 : 0}:${p.overlays.reliefShading ? 1 : 0}:${Array.from(p.highlightedBiomes).sort((a, b) => a - b).join(',')}`;
        const curEffY = p.dimension === 1 ? 64 : p.blockY;
        const curWorldKey = `${p.mcVersion}:${p.dimension}:${p.seedNumeric}:${p.dimension === 1 ? 0 : Math.floor(curEffY / 4)}`;
        const curEpoch = worldEpochRef.current;

        const minBlockX = curCam.x - width / 2 / zoom;
        const maxBlockX = curCam.x + width / 2 / zoom;
        const minBlockZ = curCam.z - height / 2 / zoom;
        const maxBlockZ = curCam.z + height / 2 / zoom;

        const toScreenX = (bx: number) => (bx - curCam.x) * zoom + width / 2;
        const toScreenY = (bz: number) => (bz - curCam.z) * zoom + height / 2;

        const isLight = p.theme === 'light';
        ctx.fillStyle = isLight ? '#e8e8e8' : '#0a0a0a';
        ctx.fillRect(0, 0, width, height);

        ctx.imageSmoothingEnabled = false;

        if (p.overlays.showBiomes) {
          const targetScale = chooseScale(zoom);
          const now = performance.now();
          const fallbackScales: Array<4 | 16 | 64 | 256> = [256, 64, 16, 4];

          for (const sc of fallbackScales) {
            if (sc === targetScale) continue;
            const tileBlocks = TILE_SIZE * sc;
            const tx0 = Math.floor(minBlockX / tileBlocks);
            const tx1 = Math.floor(maxBlockX / tileBlocks);
            const tz0 = Math.floor(minBlockZ / tileBlocks);
            const tz1 = Math.floor(maxBlockZ / tileBlocks);
            if ((tx1 - tx0 + 1) * (tz1 - tz0 + 1) > 120) continue;
            for (let tz = tz0; tz <= tz1; tz++) {
              for (let tx = tx0; tx <= tx1; tx++) {
                const cached = tilesRef.current.get(`${curWorldKey}:${sc}:${tx}:${tz}`);
                if (cached) {
                  cached.lastUsed = now;
                  const img = bakeTile(cached, curStyleKey);
                  const sx = Math.floor(toScreenX(tx * tileBlocks));
                  const sy = Math.floor(toScreenY(tz * tileBlocks));
                  const ex = Math.ceil(toScreenX((tx + 1) * tileBlocks));
                  const ey = Math.ceil(toScreenY((tz + 1) * tileBlocks));
                  ctx.drawImage(img, sx, sy, ex - sx, ey - sy);
                }
              }
            }
          }

          const tileBlocks = TILE_SIZE * targetScale;
          const tx0 = Math.floor(minBlockX / tileBlocks);
          const tx1 = Math.floor(maxBlockX / tileBlocks);
          const tz0 = Math.floor(minBlockZ / tileBlocks);
          const tz1 = Math.floor(maxBlockZ / tileBlocks);
          const centerTx = curCam.x / tileBlocks - 0.5;
          const centerTz = curCam.z / tileBlocks - 0.5;

          for (let tz = tz0; tz <= tz1; tz++) {
            for (let tx = tx0; tx <= tx1; tx++) {
              const tKey = `${curWorldKey}:${targetScale}:${tx}:${tz}`;
              const cached = tilesRef.current.get(tKey);
              if (cached) {
                cached.lastUsed = now;
                const img = bakeTile(cached, curStyleKey);
                const sx = Math.floor(toScreenX(tx * tileBlocks));
                const sy = Math.floor(toScreenY(tz * tileBlocks));
                const ex = Math.ceil(toScreenX((tx + 1) * tileBlocks));
                const ey = Math.ceil(toScreenY((tz + 1) * tileBlocks));
                ctx.drawImage(img, sx, sy, ex - sx, ey - sy);
              } else if (requestMissingTiles) {
                const priority = Math.hypot(tx - centerTx, tz - centerTz);
                const promise = engine.requestTile(
                  tKey,
                  {
                    mc: p.mcVersion,
                    dim: p.dimension,
                    seedLo: p.seedLo,
                    seedHi: p.seedHi,
                    scale: targetScale,
                    tileX: tx,
                    tileZ: tz,
                    size: TILE_SIZE,
                    blockY: curEffY,
                  },
                  priority,
                );
                if (promise) {
                  inFlightCountRef.current++;
                  onBusyChange?.(true);
                  promise.then((res) => {
                    if (worldEpochRef.current !== curEpoch) return;
                    inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
                    if (inFlightCountRef.current === 0) onBusyChange?.(false);

                    tilesRef.current.set(tKey, {
                      key: tKey,
                      scale: res.scale as 4 | 16 | 64 | 256,
                      tileX: res.tileX,
                      tileZ: res.tileZ,
                      biomes: res.biomes,
                      bakedCanvas: null,
                      bakedStyleKey: '',
                      lastUsed: performance.now(),
                    });

                    if (tilesRef.current.size > MAX_CACHED_TILES) {
                      const entries = Array.from(tilesRef.current.values()).sort(
                        (a, b) => a.lastUsed - b.lastUsed,
                      );
                      const drop = entries.length - MAX_CACHED_TILES;
                      for (let i = 0; i < drop; i++) {
                        tilesRef.current.delete(entries[i].key);
                      }
                    }
                    scheduleDrawRef.current();
                  });
                }
              }
            }
          }
        }

        if (p.overlays.slimeChunks && p.dimension === 0 && zoom >= 0.28) {
          if (slimeCacheRef.current.seed !== p.seedNumeric) {
            slimeCacheRef.current = { seed: p.seedNumeric, blocks: new Map() };
          }
          const cx0 = Math.floor(minBlockX / 16);
          const cx1 = Math.floor(maxBlockX / 16);
          const cz0 = Math.floor(minBlockZ / 16);
          const cz1 = Math.floor(maxBlockZ / 16);
          if ((cx1 - cx0 + 1) * (cz1 - cz0 + 1) <= 90000) {
            const bx0 = Math.floor(cx0 / 32);
            const bx1 = Math.floor(cx1 / 32);
            const bz0 = Math.floor(cz0 / 32);
            const bz1 = Math.floor(cz1 / 32);
            const cache = slimeCacheRef.current.blocks;

            ctx.fillStyle = 'rgba(84, 212, 48, 0.44)';
            ctx.strokeStyle = 'rgba(56, 168, 28, 0.85)';
            ctx.lineWidth = 1;

            for (let bz = bz0; bz <= bz1; bz++) {
              for (let bx = bx0; bx <= bx1; bx++) {
                const bk = `${bx}:${bz}`;
                let block = cache.get(bk);
                if (!block) {
                  block = new Uint8Array(32 * 32);
                  const baseCx = bx * 32;
                  const baseCz = bz * 32;
                  for (let lz = 0; lz < 32; lz++) {
                    for (let lx = 0; lx < 32; lx++) {
                      if (isSlimeChunk(p.seedBig, baseCx + lx, baseCz + lz)) {
                        block[lz * 32 + lx] = 1;
                      }
                    }
                  }
                  if (cache.size > 256) cache.clear();
                  cache.set(bk, block);
                }
                const baseCx = bx * 32;
                const baseCz = bz * 32;
                const minLx = Math.max(0, cx0 - baseCx);
                const maxLx = Math.min(31, cx1 - baseCx);
                const minLz = Math.max(0, cz0 - baseCz);
                const maxLz = Math.min(31, cz1 - baseCz);
                for (let lz = minLz; lz <= maxLz; lz++) {
                  const row = lz * 32;
                  const cz = baseCz + lz;
                  const sy = Math.floor(toScreenY(cz * 16));
                  const ey = Math.ceil(toScreenY((cz + 1) * 16));
                  for (let lx = minLx; lx <= maxLx; lx++) {
                    if (block[row + lx]) {
                      const cx = baseCx + lx;
                      const sx = Math.floor(toScreenX(cx * 16));
                      const ex = Math.ceil(toScreenX((cx + 1) * 16));
                      ctx.fillRect(sx, sy, ex - sx, ey - sy);
                      if (zoom >= 0.45) {
                        ctx.strokeRect(sx + 0.5, sy + 0.5, ex - sx - 1, ey - sy - 1);
                      }
                    }
                  }
                }
              }
            }
          }
        }

        if (p.overlays.chunkGrid && zoom >= 0.35) {
          ctx.beginPath();
          ctx.strokeStyle = isLight
            ? 'rgba(0,0,0,0.16)'
            : zoom >= 1
              ? 'rgba(255,255,255,0.16)'
              : 'rgba(255,255,255,0.09)';
          ctx.lineWidth = 1;
          const startCx = Math.floor(minBlockX / 16) * 16;
          for (let bx = startCx; bx <= maxBlockX; bx += 16) {
            const sx = Math.floor(toScreenX(bx)) + 0.5;
            ctx.moveTo(sx, 0);
            ctx.lineTo(sx, height);
          }
          const startCz = Math.floor(minBlockZ / 16) * 16;
          for (let bz = startCz; bz <= maxBlockZ; bz += 16) {
            const sy = Math.floor(toScreenY(bz)) + 0.5;
            ctx.moveTo(0, sy);
            ctx.lineTo(width, sy);
          }
          ctx.stroke();
        }

        if (p.overlays.netherGrid && p.dimension !== 1) {
          const step = p.dimension === -1 ? 16 : 128;
          if (step * zoom >= 22) {
            ctx.beginPath();
            ctx.strokeStyle = 'rgba(182, 92, 230, 0.38)';
            ctx.setLineDash([4, 4]);
            ctx.lineWidth = 1;
            const startX = Math.floor(minBlockX / step) * step;
            for (let bx = startX; bx <= maxBlockX; bx += step) {
              const sx = Math.floor(toScreenX(bx)) + 0.5;
              ctx.moveTo(sx, 0);
              ctx.lineTo(sx, height);
            }
            const startZ = Math.floor(minBlockZ / step) * step;
            for (let bz = startZ; bz <= maxBlockZ; bz += step) {
              const sy = Math.floor(toScreenY(bz)) + 0.5;
              ctx.moveTo(0, sy);
              ctx.lineTo(width, sy);
            }
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        if (p.overlays.regionGrid && 512 * zoom >= 28) {
          ctx.beginPath();
          ctx.strokeStyle = isLight ? 'rgba(0,0,0,0.34)' : 'rgba(255,255,255,0.34)';
          ctx.lineWidth = 1;
          const rx0 = Math.floor(minBlockX / 512);
          const rx1 = Math.floor(maxBlockX / 512);
          const rz0 = Math.floor(minBlockZ / 512);
          const rz1 = Math.floor(maxBlockZ / 512);
          for (let rx = rx0; rx <= rx1 + 1; rx++) {
            const sx = Math.floor(toScreenX(rx * 512)) + 0.5;
            ctx.moveTo(sx, 0);
            ctx.lineTo(sx, height);
          }
          for (let rz = rz0; rz <= rz1 + 1; rz++) {
            const sy = Math.floor(toScreenY(rz * 512)) + 0.5;
            ctx.moveTo(0, sy);
            ctx.lineTo(width, sy);
          }
          ctx.stroke();

          if (512 * zoom >= 78) {
            ctx.font = '600 10px ui-monospace, Menlo, Consolas, monospace';
            ctx.fillStyle = isLight ? 'rgba(0,0,0,0.68)' : 'rgba(255,255,255,0.68)';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            for (let rz = rz0; rz <= rz1; rz++) {
              for (let rx = rx0; rx <= rx1; rx++) {
                const lx = toScreenX(rx * 512) + 5;
                const ly = toScreenY(rz * 512) + 4;
                if (lx > -80 && lx < width && ly > -20 && ly < height) {
                  ctx.fillText(`r.${rx}.${rz}.mca`, lx, ly);
                }
              }
            }
          }
        }

        const ox = toScreenX(0);
        const oz = toScreenY(0);
        ctx.beginPath();
        ctx.strokeStyle = isLight ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 1;
        if (ox >= 0 && ox <= width) {
          ctx.moveTo(Math.floor(ox) + 0.5, 0);
          ctx.lineTo(Math.floor(ox) + 0.5, height);
        }
        if (oz >= 0 && oz <= height) {
          ctx.moveTo(0, Math.floor(oz) + 0.5);
          ctx.lineTo(width, Math.floor(oz) + 0.5);
        }
        ctx.stroke();

        if (p.overlays.spawnChunks && p.dimension === 0) {
          const spCx = Math.floor(p.spawnPoint.x / 16);
          const spCz = Math.floor(p.spawnPoint.z / 16);
          const modernRadius = p.mcVersion >= 26 ? 2 : 9;
          const x1 = toScreenX((spCx - modernRadius) * 16);
          const y1 = toScreenY((spCz - modernRadius) * 16);
          const x2 = toScreenX((spCx + modernRadius + 1) * 16);
          const y2 = toScreenY((spCz + modernRadius + 1) * 16);
          ctx.fillStyle = 'rgba(217, 165, 59, 0.14)';
          ctx.strokeStyle = 'rgba(217, 165, 59, 0.9)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 3]);
          ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
          ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
          ctx.setLineDash([]);
          if (x2 - x1 > 46) {
            ctx.font = '600 10px ui-monospace, Menlo, Consolas, monospace';
            ctx.fillStyle = '#d9a53b';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            ctx.fillText(
              p.mcVersion >= 26 ? 'Spawn Chunks (5×5)' : 'Spawn Chunks (19×19)',
              x1 + 3,
              y1 - 3,
            );
          }
        }

        if (p.overlays.strongholdRings && p.dimension === 0 && p.mcVersion >= 12) {
          ctx.save();
          for (const ring of STRONGHOLD_RINGS) {
            const rad = ((ring.min + ring.max) / 2) * zoom;
            ctx.beginPath();
            ctx.arc(ox, oz, rad, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(58, 168, 143, 0.55)';
            ctx.lineWidth = 1.25;
            ctx.setLineDash([6, 6]);
            ctx.stroke();
            const labelY = oz - rad;
            if (labelY > 26 && labelY < height - 20 && ox > 0 && ox < width) {
              ctx.font = '600 10px ui-monospace, Menlo, Consolas, monospace';
              ctx.fillStyle = isLight ? '#1c6d5c' : '#6fe3c8';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'bottom';
              ctx.fillText(`Ring ${ring.ring} (${ring.count})`, ox, labelY - 3);
            }
          }
          ctx.restore();
        }

        if (p.dimension === 1 && zoom >= 0.015) {
          ctx.beginPath();
          ctx.arc(ox, oz, 1000 * zoom, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(184, 138, 212, 0.4)';
          ctx.setLineDash([5, 5]);
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.setLineDash([]);
        }

        if (ox >= -20 && ox <= width + 20 && oz >= -20 && oz <= height + 20) {
          ctx.save();
          ctx.fillStyle = '#000000';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(ox, oz - 5);
          ctx.lineTo(ox + 5, oz);
          ctx.lineTo(ox, oz + 5);
          ctx.lineTo(ox - 5, oz);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        const hitTargets: typeof hitTargetsRef.current = [];
        const allPoints: StructurePoint[] = [...p.structures];
        if (p.dimension === 0 && p.enabledStructures.spawn) {
          allPoints.push({
            id: `spawn:${p.spawnPoint.x}:${p.spawnPoint.z}`,
            key: 'spawn',
            x: p.spawnPoint.x,
            z: p.spawnPoint.z,
            dimension: 0,
            note: 'World Spawn',
          });
        }

        const compact = zoom < 0.22;
        const badgeSize = p.overlays.framedIcons ? (compact ? 20 : 24) : compact ? 16 : 20;
        const half = badgeSize / 2;
        ctx.imageSmoothingEnabled = false;

        allPoints.sort((a, b) => {
          const rank = (k: StructureKey) =>
            k === 'spawn' ? 4 : k === 'stronghold' ? 3 : k === 'mansion' || k === 'monument' ? 2 : 1;
          return rank(a.key) - rank(b.key);
        });

        for (const pt of allPoints) {
          const meta = STRUCTURE_MAP[pt.key];
          if (!meta || meta.dimension !== p.dimension) continue;
          if (!p.enabledStructures[pt.key]) continue;
          if (zoom < meta.minZoom) continue;

          const sx = toScreenX(pt.x);
          const sy = toScreenY(pt.z);
          if (sx < -30 || sx > width + 30 || sy < -30 || sy > height + 30) continue;

          const isSelected = p.selectedPointId === pt.id;
          const isVisited = p.visitedIds.has(pt.id);

          ctx.save();
          if (isVisited) ctx.globalAlpha = 0.55;

          if (isSelected) {
            ctx.beginPath();
            ctx.arc(sx, sy, half + 5, 0, Math.PI * 2);
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2;
            ctx.stroke();
          }

          if (p.overlays.framedIcons) {
            ctx.fillStyle = '#141414';
            roundRectPath(ctx, sx - half, sy - half, badgeSize, badgeSize, 3);
            ctx.fill();
            ctx.strokeStyle = isSelected ? '#ffffff' : meta.accent;
            ctx.lineWidth = isSelected ? 2 : 1.5;
            ctx.stroke();
          }

          const icon = getIcon(meta.icon);
          if (icon) {
            const drawS = p.overlays.framedIcons ? (compact ? 14 : 16) : compact ? 16 : 20;
            ctx.drawImage(icon, Math.round(sx - drawS / 2), Math.round(sy - drawS / 2), drawS, drawS);
          }

          if (isVisited) {
            ctx.globalAlpha = 1;
            ctx.fillStyle = '#3d9a3b';
            ctx.beginPath();
            ctx.arc(sx + half - 2, sy - half + 2, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(sx + half - 4.2, sy - half + 2);
            ctx.lineTo(sx + half - 2.2, sy - half + 4);
            ctx.lineTo(sx + half + 0.8, sy - half + 0.2);
            ctx.stroke();
          }

          if (p.overlays.showLabels && (zoom >= 0.14 || pt.key === 'spawn' || pt.key === 'stronghold')) {
            ctx.globalAlpha = isVisited ? 0.65 : 1;
            ctx.font = '600 10px -apple-system, Segoe UI, sans-serif';
            const lbl = pt.key === 'stronghold' && pt.index ? `Stronghold #${pt.index}` : meta.shortLabel;
            const tw = ctx.measureText(lbl).width;
            ctx.fillStyle = '#141414';
            ctx.fillRect(sx - tw / 2 - 4, sy + half + 2, tw + 8, 14);
            ctx.fillStyle = '#f0f0f0';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(lbl, sx, sy + half + 9);
          }

          ctx.restore();
          hitTargets.push({ kind: 'struct', pt, sx, sy, r: half + (width < 640 ? 9 : 4) });
        }

        for (const wp of p.waypoints) {
          if (wp.dimension !== p.dimension) continue;
          const sx = toScreenX(wp.x);
          const sy = toScreenY(wp.z);
          if (sx < -40 || sx > width + 40 || sy < -40 || sy > height + 40) continue;

          const isSelected = p.selectedPointId === `wp:${wp.id}`;
          ctx.save();
          ctx.fillStyle = wp.color;
          ctx.beginPath();
          ctx.moveTo(sx, sy + 2);
          ctx.lineTo(sx - 5, sy - 9);
          ctx.lineTo(sx + 5, sy - 9);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = '#141414';
          ctx.strokeStyle = isSelected ? '#ffffff' : wp.color;
          ctx.lineWidth = 2;
          ctx.fillRect(sx - 12, sy - 31, 24, 24);
          ctx.strokeRect(sx - 12, sy - 31, 24, 24);

          const icon = getIcon(wp.icon);
          if (icon) {
            ctx.drawImage(icon, Math.round(sx - 8), Math.round(sy - 27), 16, 16);
          }

          ctx.font = '600 10px -apple-system, Segoe UI, sans-serif';
          const tw = ctx.measureText(wp.name).width;
          ctx.fillStyle = '#141414';
          ctx.fillRect(sx - tw / 2 - 4, sy + 4, tw + 8, 14);
          ctx.strokeStyle = wp.color;
          ctx.lineWidth = 1;
          ctx.strokeRect(sx - tw / 2 - 4, sy + 4, tw + 8, 14);
          ctx.fillStyle = '#f5f5f5';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(wp.name, sx, sy + 11);
          ctx.restore();

          hitTargets.push({ kind: 'waypoint', wp, sx, sy: sy - 18, r: width < 640 ? 22 : 16 });
        }

        const mTarget = p.measureB ?? (p.measureMode ? cursorWorldRef.current : null);
        if (p.measureA && mTarget) {
          const ax = toScreenX(p.measureA.x);
          const ay = toScreenY(p.measureA.z);
          const bx = toScreenX(mTarget.x);
          const by = toScreenY(mTarget.z);

          ctx.save();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.setLineDash([]);

          for (const [px, py] of [
            [ax, ay],
            [bx, by],
          ]) {
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(px, py, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }

          const dx = mTarget.x - p.measureA.x;
          const dz = mTarget.z - p.measureA.z;
          const dist = Math.hypot(dx, dz);
          const midX = (ax + bx) / 2;
          const midY = (ay + by) / 2;
          const label = `${Math.round(dist).toLocaleString()} bl${p.dimension === 0 ? ` (${Math.round(dist / 8).toLocaleString()} nether)` : ''}`;
          ctx.font = '600 11px ui-monospace, Menlo, Consolas, monospace';
          const tw = ctx.measureText(label).width;
          ctx.fillStyle = '#141414';
          ctx.fillRect(midX - tw / 2 - 6, midY - 12, tw + 12, 22);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1;
          ctx.strokeRect(midX - tw / 2 - 6, midY - 12, tw + 12, 22);
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, midX, midY - 1);
          ctx.restore();
        } else if (p.measureA) {
          const ax = toScreenX(p.measureA.x);
          const ay = toScreenY(p.measureA.z);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ax, ay, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        if (dragRef.current.active && dragRef.current.boxMode) {
          const x = Math.min(dragRef.current.startX, dragRef.current.curX);
          const y = Math.min(dragRef.current.startY, dragRef.current.curY);
          const bw = Math.abs(dragRef.current.curX - dragRef.current.startX);
          const bh = Math.abs(dragRef.current.curY - dragRef.current.startY);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
          ctx.fillRect(x, y, bw, bh);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(x, y, bw, bh);
          ctx.setLineDash([]);
        }

        if (p.overlays.coordRuler) {
          const compactRuler = width < 640;
          const rSizeTop = compactRuler ? 18 : 20;
          const rSizeLeft = compactRuler ? 34 : 38;
          const bg = isLight ? '#f5f5f5' : '#141414';
          const fg = isLight ? '#4a4a4a' : '#a3a3a3';
          const lineCol = isLight ? '#cccccc' : '#2e2e2e';
          const step = niceRulerStep(zoom, compactRuler);

          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, width, rSizeTop);
          ctx.fillRect(0, 0, rSizeLeft, height);

          ctx.strokeStyle = lineCol;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, rSizeTop - 0.5);
          ctx.lineTo(width, rSizeTop - 0.5);
          ctx.moveTo(rSizeLeft - 0.5, 0);
          ctx.lineTo(rSizeLeft - 0.5, height);
          ctx.stroke();

          ctx.font = compactRuler
            ? '500 9px ui-monospace, Menlo, Consolas, monospace'
            : '500 10px ui-monospace, Menlo, Consolas, monospace';
          ctx.fillStyle = fg;

          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const startRx = Math.floor(minBlockX / step) * step;
          for (let bx = startRx; bx <= maxBlockX; bx += step) {
            const sx = toScreenX(bx);
            if (sx < rSizeLeft + 18 || sx > width - 16) continue;
            ctx.beginPath();
            ctx.moveTo(Math.floor(sx) + 0.5, rSizeTop - 4);
            ctx.lineTo(Math.floor(sx) + 0.5, rSizeTop);
            ctx.stroke();
            ctx.fillText(String(bx), sx, rSizeTop / 2);
          }

          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          const startRz = Math.floor(minBlockZ / step) * step;
          for (let bz = startRz; bz <= maxBlockZ; bz += step) {
            const sy = toScreenY(bz);
            if (sy < rSizeTop + 10 || sy > height - 10) continue;
            ctx.beginPath();
            ctx.moveTo(rSizeLeft - 4, Math.floor(sy) + 0.5);
            ctx.lineTo(rSizeLeft, Math.floor(sy) + 0.5);
            ctx.stroke();
            ctx.fillText(String(bz), rSizeLeft - 5, sy);
          }

          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, rSizeLeft - 1, rSizeTop - 1);
          ctx.fillStyle = fg;
          ctx.textAlign = 'center';
          ctx.fillText('X/Z', rSizeLeft / 2, rSizeTop / 2);
        }

        if (requestMissingTiles) {
          hitTargetsRef.current = hitTargets;
        }
      },
      [engine, bakeTile, getIcon, onBusyChange],
    );

    const scheduleDraw = useCallback(() => {
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const canvas = canvasRef.current;
        const container = containerRef.current;
        if (!canvas || !container) return;
        const rect = container.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, Math.floor(rect.width));
        const h = Math.max(1, Math.floor(rect.height));
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderScene(ctx, w, h, latestPropsRef.current, true);
      });
    }, [renderScene]);

    scheduleDrawRef.current = scheduleDraw;

    useEffect(() => {
      scheduleDraw();
    }, [
      camera,
      worldKey,
      styleKey,
      theme,
      structures,
      enabledStructures,
      spawnPoint,
      waypoints,
      visitedIds,
      selectedPointId,
      overlays,
      cubiomesColors,
      measureA,
      measureB,
      measureMode,
      scheduleDraw,
    ]);

    const lookupBiomeAt = useCallback((bx: number, bz: number): number | null => {
      const p = latestPropsRef.current;
      const curEffY = p.dimension === 1 ? 64 : p.blockY;
      const curWorldKey = `${p.mcVersion}:${p.dimension}:${p.seedNumeric}:${p.dimension === 1 ? 0 : Math.floor(curEffY / 4)}`;
      for (const sc of [4, 16, 64, 256] as const) {
        const tileBlocks = TILE_SIZE * sc;
        const tx = Math.floor(bx / tileBlocks);
        const tz = Math.floor(bz / tileBlocks);
        const tile = tilesRef.current.get(`${curWorldKey}:${sc}:${tx}:${tz}`);
        if (tile) {
          const lx = Math.floor((bx - tx * tileBlocks) / sc);
          const lz = Math.floor((bz - tz * tileBlocks) / sc);
          if (lx >= 0 && lx < TILE_SIZE && lz >= 0 && lz < TILE_SIZE) {
            return tile.biomes[lz * TILE_SIZE + lx];
          }
        }
      }
      return null;
    }, []);

    useEffect(() => {
      const timer = setTimeout(() => {
        const container = containerRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;

        onViewportBoundsChange({
          minBlockX: camera.x - rect.width / 2 / camera.zoom,
          maxBlockX: camera.x + rect.width / 2 / camera.zoom,
          minBlockZ: camera.z - rect.height / 2 / camera.zoom,
          maxBlockZ: camera.z + rect.height / 2 / camera.zoom,
          zoom: camera.zoom,
        });

        const counts = new Map<number, number>();
        let sampled = 0;
        const cols = 20;
        const rows = 14;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const sx = ((c + 0.5) / cols) * rect.width;
            const sy = ((r + 0.5) / rows) * rect.height;
            const bx = camera.x + (sx - rect.width / 2) / camera.zoom;
            const bz = camera.z + (sy - rect.height / 2) / camera.zoom;
            const b = lookupBiomeAt(bx, bz);
            if (b !== null && b >= 0) {
              counts.set(b, (counts.get(b) ?? 0) + 1);
              sampled++;
            }
          }
        }
        if (sampled > 0) {
          const stats: BiomeStatEntry[] = Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6)
            .map(([id, cnt]) => ({
              id,
              label: BIOME_MAP[id]?.label ?? `Biome #${id}`,
              color: getBiomeColorHex(id, palette, cubiomesColors),
              percent: Math.round((cnt / sampled) * 100),
            }));
          onBiomeStatsChange(stats);
        } else {
          onBiomeStatsChange([]);
        }
      }, 110);
      return () => clearTimeout(timer);
    }, [
      camera.x,
      camera.z,
      camera.zoom,
      dimension,
      mcVersion,
      seedNumeric,
      blockY,
      palette,
      cubiomesColors,
      lookupBiomeAt,
      onViewportBoundsChange,
      onBiomeStatsChange,
    ]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;
      const ro = new ResizeObserver(() => scheduleDraw());
      ro.observe(container);
      return () => ro.disconnect();
    }, [scheduleDraw]);

    useEffect(() => () => clearLongPress(), []);

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const canvas = e.currentTarget;
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      canvas.setPointerCapture(e.pointerId);
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointersRef.current.size === 2) {
        clearLongPress();
        const pts = Array.from(pointersRef.current.values());
        const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
        const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
        const cam = latestPropsRef.current.camera;
        pinchRef.current = {
          active: true,
          startDist: dist,
          startZoom: cam.zoom,
          anchorWx: cam.x + (midX - rect.width / 2) / cam.zoom,
          anchorWz: cam.z + (midY - rect.height / 2) / cam.zoom,
        };
        dragRef.current.active = false;
        dragRef.current.moved = true;
        setHoveredTarget(null);
        return;
      }

      longPressFiredRef.current = false;
      if (e.pointerType === 'touch') {
        const startClientX = e.clientX;
        const startClientY = e.clientY;
        const bx = Math.floor(camera.x + (sx - rect.width / 2) / camera.zoom);
        const bz = Math.floor(camera.z + (sy - rect.height / 2) / camera.zoom);
        clearLongPress();
        longPressTimerRef.current = window.setTimeout(() => {
          if (pointersRef.current.size === 1 && !dragRef.current.moved) {
            longPressFiredRef.current = true;
            dragRef.current.active = false;
            setDragging(false);
            onContextMenuAt(startClientX, startClientY, bx, bz);
          }
        }, 550);
      }

      dragRef.current = {
        active: true,
        moved: false,
        boxMode: e.pointerType === 'mouse' && e.shiftKey,
        startX: e.pointerType === 'mouse' && e.shiftKey ? sx : e.clientX,
        startY: e.pointerType === 'mouse' && e.shiftKey ? sy : e.clientY,
        curX: sx,
        curY: sy,
        origCamX: camera.x,
        origCamZ: camera.z,
      };
      setDragging(true);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (pointersRef.current.has(e.pointerId)) {
        pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (pinchRef.current.active && pointersRef.current.size >= 2) {
        const pts = Array.from(pointersRef.current.values());
        const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
        const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
        const nextZoom = Math.max(0.012, Math.min(8, pinchRef.current.startZoom * (dist / pinchRef.current.startDist)));
        onCameraChange({
          x: pinchRef.current.anchorWx - (midX - rect.width / 2) / nextZoom,
          z: pinchRef.current.anchorWz - (midY - rect.height / 2) / nextZoom,
          zoom: nextZoom,
        });
        return;
      }

      if (dragRef.current.active) {
        if (dragRef.current.boxMode) {
          dragRef.current.curX = sx;
          dragRef.current.curY = sy;
          dragRef.current.moved = true;
          scheduleDraw();
          return;
        }
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        const moveThreshold = e.pointerType === 'touch' ? 7 : 3;
        if (Math.hypot(dx, dy) > moveThreshold) {
          dragRef.current.moved = true;
          clearLongPress();
        }
        onCameraChange({
          x: dragRef.current.origCamX - dx / camera.zoom,
          z: dragRef.current.origCamZ - dy / camera.zoom,
          zoom: camera.zoom,
        });
        setHoveredTarget(null);
        return;
      }

      const bx = Math.floor(camera.x + (sx - rect.width / 2) / camera.zoom);
      const bz = Math.floor(camera.z + (sy - rect.height / 2) / camera.zoom);
      cursorWorldRef.current = { x: bx, z: bz };
      if (measureMode && measureA && !measureB) {
        scheduleDraw();
      }

      const cx = Math.floor(bx / 16);
      const cz = Math.floor(bz / 16);
      const bId = lookupBiomeAt(bx, bz);
      const bMeta = bId !== null ? BIOME_MAP[bId] : undefined;

      onHoverChange({
        blockX: bx,
        blockZ: bz,
        chunkX: cx,
        chunkZ: cz,
        chunkOffsetX: ((bx % 16) + 16) % 16,
        chunkOffsetZ: ((bz % 16) + 16) % 16,
        regionX: Math.floor(bx / 512),
        regionZ: Math.floor(bz / 512),
        biomeId: bId ?? -1,
        biomeLabel: bMeta?.label ?? (bId === null ? 'Loading' : `Biome #${bId}`),
        biomeSlug: bMeta?.slug ?? '',
        biomeColor: bId !== null ? getBiomeColorHex(bId, palette, cubiomesColors) : '#404040',
        isSlime: dimension === 0 && isSlimeChunk(seedBig, cx, cz),
        distFromSpawn: Math.hypot(bx - spawnPoint.x, bz - spawnPoint.z),
        distFromOrigin: Math.hypot(bx, bz),
      });

      if (e.pointerType === 'mouse') {
        const targets = hitTargetsRef.current;
        let hit = null;
        for (let i = targets.length - 1; i >= 0; i--) {
          const t = targets[i];
          if (Math.hypot(sx - t.sx, sy - t.sy) <= t.r) {
            if (t.kind === 'waypoint') {
              hit = {
                label: t.wp.name,
                sub: `X: ${t.wp.x}  Z: ${t.wp.z}`,
                icon: t.wp.icon,
                sx: t.sx,
                sy: t.sy,
                accent: t.wp.color,
              };
            } else {
              const meta = STRUCTURE_MAP[t.pt.key];
              hit = {
                label: t.pt.index ? `${meta.label} #${t.pt.index}` : meta.label,
                sub: `X: ${t.pt.x}  Z: ${t.pt.z}${t.pt.ring ? ` · Ring ${t.pt.ring}` : ''}`,
                icon: meta.icon,
                sx: t.sx,
                sy: t.sy,
                accent: meta.accent,
              };
            }
            break;
          }
        }
        setHoveredTarget(hit);
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
      clearLongPress();
      pointersRef.current.delete(e.pointerId);

      if (pinchRef.current.active) {
        if (pointersRef.current.size < 2) {
          pinchRef.current.active = false;
          if (pointersRef.current.size === 1) {
            const remaining = Array.from(pointersRef.current.values())[0];
            dragRef.current = {
              active: true,
              moved: true,
              boxMode: false,
              startX: remaining.x,
              startY: remaining.y,
              curX: remaining.x,
              curY: remaining.y,
              origCamX: latestPropsRef.current.camera.x,
              origCamZ: latestPropsRef.current.camera.z,
            };
          } else {
            dragRef.current.active = false;
            setDragging(false);
          }
        }
        return;
      }

      if (longPressFiredRef.current) {
        longPressFiredRef.current = false;
        dragRef.current.active = false;
        setDragging(false);
        return;
      }

      if (!dragRef.current.active) return;
      const canvas = canvasRef.current;
      const wasBox = dragRef.current.boxMode;
      const wasClick = !dragRef.current.moved;
      const sx0 = dragRef.current.startX;
      const sy0 = dragRef.current.startY;
      const sx1 = dragRef.current.curX;
      const sy1 = dragRef.current.curY;
      dragRef.current.active = false;
      dragRef.current.boxMode = false;
      setDragging(false);

      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();

      if (wasBox) {
        const bw = Math.abs(sx1 - sx0);
        const bh = Math.abs(sy1 - sy0);
        if (bw > 14 && bh > 14) {
          const midSx = (sx0 + sx1) / 2;
          const midSy = (sy0 + sy1) / 2;
          const worldMidX = camera.x + (midSx - rect.width / 2) / camera.zoom;
          const worldMidZ = camera.z + (midSy - rect.height / 2) / camera.zoom;
          const scaleFactor = Math.min(rect.width / bw, rect.height / bh);
          const nextZoom = Math.max(0.012, Math.min(8, camera.zoom * scaleFactor));
          onCameraChange({ x: worldMidX, z: worldMidZ, zoom: nextZoom });
        }
        scheduleDraw();
        return;
      }

      if (!wasClick) return;
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const bx = Math.floor(camera.x + (sx - rect.width / 2) / camera.zoom);
      const bz = Math.floor(camera.z + (sy - rect.height / 2) / camera.zoom);

      if (measureMode) {
        onMeasureClick(bx, bz);
        return;
      }

      if (pinMode) {
        onMapClickForPin(bx, bz);
        return;
      }

      const targets = hitTargetsRef.current;
      for (let i = targets.length - 1; i >= 0; i--) {
        const t = targets[i];
        if (Math.hypot(sx - t.sx, sy - t.sy) <= t.r) {
          if (t.kind === 'waypoint') {
            onSelectStructure(null);
            onSelectWaypoint(t.wp);
          } else {
            onSelectWaypoint(null);
            onSelectStructure(t.pt);
          }
          return;
        }
      }
      onSelectStructure(null);
      onSelectWaypoint(null);
    };

    const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const bx = Math.floor(camera.x + (sx - rect.width / 2) / camera.zoom);
      const bz = Math.floor(camera.z + (sy - rect.height / 2) / camera.zoom);
      onContextMenuAt(e.clientX, e.clientY, bx, bz);
    };

    const handleWheel = useCallback(
      (e: WheelEvent) => {
        e.preventDefault();
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const p = latestPropsRef.current;
        const oldZoom = p.camera.zoom;
        const factor = e.deltaY < 0 ? 1.22 : 1 / 1.22;
        const newZoom = Math.max(0.012, Math.min(8, oldZoom * factor));
        const wx = p.camera.x + (sx - rect.width / 2) / oldZoom;
        const wz = p.camera.z + (sy - rect.height / 2) / oldZoom;
        onCameraChange({
          x: wx - (sx - rect.width / 2) / newZoom,
          z: wz - (sy - rect.height / 2) / newZoom,
          zoom: newZoom,
        });
      },
      [onCameraChange],
    );

    useEffect(() => {
      const el = canvasRef.current;
      if (!el) return;
      el.addEventListener('wheel', handleWheel, { passive: false });
      return () => el.removeEventListener('wheel', handleWheel);
    }, [handleWheel]);

    useImperativeHandle(ref, () => ({
      zoomBy(factor: number) {
        const p = latestPropsRef.current;
        const newZoom = Math.max(0.012, Math.min(8, p.camera.zoom * factor));
        onCameraChange({ ...p.camera, zoom: newZoom });
      },
      exportPng(metaLabel) {
        const container = containerRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        const w = Math.max(640, Math.floor(rect.width));
        const h = Math.max(400, Math.floor(rect.height));
        const out = document.createElement('canvas');
        out.width = w;
        out.height = h;
        const ctx = out.getContext('2d')!;
        renderScene(ctx, w, h, latestPropsRef.current, false);

        ctx.fillStyle = '#141414';
        ctx.fillRect(0, h - 30, w, 30);
        ctx.strokeStyle = '#3d3d3d';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, h - 30.5);
        ctx.lineTo(w, h - 30.5);
        ctx.stroke();

        ctx.font = '600 11px ui-monospace, Menlo, Consolas, monospace';
        ctx.fillStyle = '#ededed';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          `chunkmap.us.ci | Seed: ${metaLabel.seed} | ${metaLabel.version} | ${metaLabel.dimension} | (${Math.round(latestPropsRef.current.camera.x)}, ${Math.round(latestPropsRef.current.camera.z)})`,
          10,
          h - 15,
        );

        const sb = niceScaleBar(latestPropsRef.current.camera.zoom);
        ctx.strokeStyle = '#ededed';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(w - 14 - sb.px, h - 18);
        ctx.lineTo(w - 14 - sb.px, h - 10);
        ctx.lineTo(w - 14, h - 10);
        ctx.lineTo(w - 14, h - 18);
        ctx.stroke();
        ctx.textAlign = 'right';
        ctx.fillText(sb.label, w - 20 - sb.px, h - 15);

        const url = out.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = url;
        a.download = `sana-seed-map-${metaLabel.seed}-${metaLabel.dimension.toLowerCase().replace(/\s+/g, '')}.png`;
        a.click();
      },
    }));

    return (
      <div ref={containerRef} className="map-wrap">
        <canvas
          ref={canvasRef}
          className={`map-canvas${dragging ? ' dragging' : ''}${pinMode || measureMode ? ' crosshair' : ''}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onContextMenu={handleContextMenu}
          onPointerLeave={() => {
            clearLongPress();
            onHoverChange(null);
            setHoveredTarget(null);
            cursorWorldRef.current = null;
          }}
        />
        {hoveredTarget && (
          <div
            className="tooltip"
            style={{
              left: Math.min(hoveredTarget.sx, (containerRef.current?.clientWidth ?? 800) - 180),
              top: Math.max(36, hoveredTarget.sy - 20),
            }}
          >
            <div className="tooltip-head">
              <img src={hoveredTarget.icon} alt="" className="pixel-img" />
              <span style={hoveredTarget.accent ? { color: hoveredTarget.accent } : undefined}>
                {hoveredTarget.label}
              </span>
            </div>
            <div className="mono" style={{ fontSize: 10, color: 'var(--text-2)' }}>
              {hoveredTarget.sub}
            </div>
          </div>
        )}
      </div>
    );
  },
);
