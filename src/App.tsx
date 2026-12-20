import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Home, Minus, Plus, X } from 'lucide-react';
import { InspectorCard } from './components/InspectorCard';
import {
  niceScaleBar,
  SeedMapCanvas,
  type CameraState,
  type SeedMapCanvasHandle,
} from './components/SeedMapCanvas';
import { Sidebar, type SidebarTab } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import {
  BIOME_MAP,
  DEFAULT_ENABLED_STRUCTURES,
  DEFAULT_MC_VERSION,
  DIMENSIONS,
  MC_VERSIONS,
  STRUCTURE_MAP,
  STRUCTURES,
  WAYPOINT_COLORS,
} from './engine/metadata';
import { parseLevelDat } from './engine/nbt';
import { assetUrl } from './engine/paths';
import {
  cardinalDirection,
  formatCoord,
  matchVersionName,
  parseSeedInput,
  randomSeed64,
} from './engine/seed';
import type {
  BiomeStatEntry,
  DimensionId,
  HoverInfo,
  MapOverlays,
  MeasurePoint,
  PaletteId,
  SavedSeedEntry,
  SeedBookmark,
  StructureKey,
  StructurePoint,
  ThemeId,
  Waypoint,
} from './engine/types';
import { WorldEngine } from './engine/worldEngine';

const DEFAULT_SEED = '4685432473427293297';

const DEFAULT_OVERLAYS: MapOverlays = {
  showBiomes: true,
  biomeBorders: true,
  reliefShading: true,
  chunkGrid: false,
  regionGrid: false,
  coordRuler: true,
  slimeChunks: false,
  spawnChunks: true,
  strongholdRings: false,
  netherGrid: false,
  framedIcons: true,
  showLabels: false,
};

const STORAGE_KEYS = {
  theme: 'sana.theme.v1',
  palette: 'sana.palette.v1',
  overlays: 'sana.overlays.v1',
  history: 'sana.history.v1',
  bookmarks: 'sana.bookmarks.v1',
  waypoints: 'sana.waypoints.v1',
  visited: 'sana.visited.v1',
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function readInitialHash() {
  try {
    const h = window.location.hash.replace(/^#/, '');
    if (!h) return null;
    const params = new URLSearchParams(h);
    const seed = params.get('seed');
    const v = params.get('v');
    const dim = params.get('dim');
    const x = params.get('x');
    const z = params.get('z');
    const zoom = params.get('zoom');
    const y = params.get('y');
    return {
      seed: seed ?? DEFAULT_SEED,
      mcVersion: v && MC_VERSIONS.some((m) => m.id === Number(v)) ? Number(v) : DEFAULT_MC_VERSION,
      dimension: (dim === '-1' ? -1 : dim === '1' ? 1 : 0) as DimensionId,
      x: x !== null && Number.isFinite(Number(x)) ? Number(x) : 0,
      z: z !== null && Number.isFinite(Number(z)) ? Number(z) : 0,
      zoom:
        zoom !== null && Number.isFinite(Number(zoom))
          ? Math.max(0.012, Math.min(8, Number(zoom)))
          : 0.2,
      blockY: y !== null && Number.isFinite(Number(y)) ? Number(y) : 320,
    };
  } catch {
    return null;
  }
}

export default function App() {
  const initHash = useMemo(() => readInitialHash(), []);

  const [seedInput, setSeedInput] = useState(initHash?.seed ?? DEFAULT_SEED);
  const [mcVersion, setMcVersion] = useState(initHash?.mcVersion ?? DEFAULT_MC_VERSION);
  const [dimension, setDimension] = useState<DimensionId>(initHash?.dimension ?? 0);
  const [blockY, setBlockY] = useState(initHash?.blockY ?? 320);
  const [camera, setCamera] = useState<CameraState>({
    x: initHash?.x ?? 0,
    z: initHash?.z ?? 0,
    zoom: initHash?.zoom ?? 0.2,
  });
  const savedDimCamerasRef = useRef<Partial<Record<DimensionId, CameraState>>>({});

  const [theme, setTheme] = useState<ThemeId>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    return saved === 'light' ? 'light' : 'dark';
  });
  const [palette, setPalette] = useState<PaletteId>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.palette);
    return saved === 'cubiomes' || saved === 'ingame' ? saved : 'atlas';
  });
  const [overlays, setOverlays] = useState<MapOverlays>(() => ({
    ...DEFAULT_OVERLAYS,
    ...loadJson<Partial<MapOverlays>>(STORAGE_KEYS.overlays, {}),
  }));
  const [enabledStructures, setEnabledStructures] = useState<Record<StructureKey, boolean>>({
    ...DEFAULT_ENABLED_STRUCTURES,
  });

  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth > 900 : true,
  );
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('layers');
  const [linkPortalCoords, setLinkPortalCoords] = useState(true);
  const [pinMode, setPinMode] = useState(false);
  const [measureMode, setMeasureMode] = useState(false);
  const [measureA, setMeasureA] = useState<MeasurePoint | null>(null);
  const [measureB, setMeasureB] = useState<MeasurePoint | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [gotoOpen, setGotoOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [gotoX, setGotoX] = useState('0');
  const [gotoZ, setGotoZ] = useState('0');
  const [inlineX, setInlineX] = useState('0');
  const [inlineZ, setInlineZ] = useState('0');
  const [gotoChunkMode, setGotoChunkMode] = useState(false);

  const [cubiomesColors, setCubiomesColors] = useState<Uint8Array | null>(null);
  const [metaReady, setMetaReady] = useState(false);
  const [spawnPoint, setSpawnPoint] = useState<{ x: number; z: number }>({ x: 0, z: 0 });
  const [structuresMap, setStructuresMap] = useState<Map<string, StructurePoint>>(() => new Map());
  const [strongholdProgress, setStrongholdProgress] = useState({ loaded: 0, done: false });
  const [highlightedBiomes, setHighlightedBiomes] = useState<Set<number>>(() => new Set());
  const [biomeStats, setBiomeStats] = useState<BiomeStatEntry[]>([]);
  const [selectedStructure, setSelectedStructure] = useState<StructurePoint | null>(null);
  const [selectedWaypoint, setSelectedWaypoint] = useState<Waypoint | null>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ clientX: number; clientY: number; bx: number; bz: number } | null>(null);
  const [mapBusy, setMapBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [seedHistory, setSeedHistory] = useState<SavedSeedEntry[]>(() =>
    loadJson<SavedSeedEntry[]>(STORAGE_KEYS.history, []),
  );
  const [bookmarks, setBookmarks] = useState<SeedBookmark[]>(() =>
    loadJson<SeedBookmark[]>(STORAGE_KEYS.bookmarks, []),
  );
  const [waypointsBySeed, setWaypointsBySeed] = useState<Record<string, Waypoint[]>>(() =>
    loadJson<Record<string, Waypoint[]>>(STORAGE_KEYS.waypoints, {}),
  );
  const [visitedBySeed, setVisitedBySeed] = useState<Record<string, string[]>>(() =>
    loadJson<Record<string, string[]>>(STORAGE_KEYS.visited, {}),
  );

  const parsedSeed = useMemo(() => parseSeedInput(seedInput), [seedInput]);
  const canvasRef = useRef<SeedMapCanvasHandle>(null);
  const engineRef = useRef<WorldEngine | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const queriedBoundsRef = useRef<string>('');
  const lastBoundsRef = useRef<{
    minBlockX: number;
    maxBlockX: number;
    minBlockZ: number;
    maxBlockZ: number;
    zoom: number;
  } | null>(null);
  const worldTokenRef = useRef(0);

  if (!engineRef.current) {
    engineRef.current = new WorldEngine();
  }
  const engine = engineRef.current;

  useEffect(() => {
    let active = true;
    engine.getMeta().then((m) => {
      if (!active) return;
      setCubiomesColors(m.colors);
      setMetaReady(true);
    });
    return () => {
      active = false;
    };
  }, [engine]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(STORAGE_KEYS.theme, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.palette, palette);
  }, [palette]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.overlays, JSON.stringify(overlays));
  }, [overlays]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(seedHistory));
  }, [seedHistory]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(bookmarks));
  }, [bookmarks]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.waypoints, JSON.stringify(waypointsBySeed));
  }, [waypointsBySeed]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.visited, JSON.stringify(visitedBySeed));
  }, [visitedBySeed]);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [ctxMenu]);

  useEffect(() => {
    const t = setTimeout(() => {
      const p = new URLSearchParams();
      p.set('seed', parsedSeed.raw);
      p.set('v', String(mcVersion));
      p.set('dim', String(dimension));
      p.set('x', String(Math.round(camera.x)));
      p.set('z', String(Math.round(camera.z)));
      p.set('zoom', camera.zoom.toFixed(3));
      if (dimension !== 1) p.set('y', String(blockY));
      window.history.replaceState(null, '', `#${p.toString()}`);
    }, 260);
    return () => clearTimeout(t);
  }, [parsedSeed.raw, mcVersion, dimension, camera.x, camera.z, camera.zoom, blockY]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 1800);
  }, []);

  const handleCopyText = useCallback(
    (text: string, label: string) => {
      navigator.clipboard?.writeText(text).catch(() => {});
      showToast(label);
    },
    [showToast],
  );

  useEffect(() => {
    setSeedHistory((prev) => {
      const key = `${parsedSeed.numericString}:${mcVersion}`;
      const filtered = prev.filter((e) => `${e.numericSeed}:${e.mcVersion}` !== key);
      return [
        {
          seedInput: parsedSeed.raw,
          numericSeed: parsedSeed.numericString,
          mcVersion,
          savedAt: Date.now(),
        },
        ...filtered,
      ].slice(0, 20);
    });
  }, [parsedSeed.raw, parsedSeed.numericString, mcVersion]);

  useEffect(() => {
    worldTokenRef.current++;
    const token = worldTokenRef.current;
    queriedBoundsRef.current = '';
    setStructuresMap(new Map());
    setSelectedStructure(null);
    setSelectedWaypoint(null);
    setMeasureA(null);
    setMeasureB(null);
    setStrongholdProgress({ loaded: 0, done: false });

    engine.requestSpawn(mcVersion, parsedSeed.lo, parsedSeed.hi).then((sp) => {
      if (worldTokenRef.current !== token) return;
      setSpawnPoint({ x: sp.x, z: sp.z });
    });

    if (mcVersion >= 2) {
      let totalLoaded = 0;
      engine.startStrongholds(
        mcVersion,
        parsedSeed.lo,
        parsedSeed.hi,
        parsedSeed.numericString,
        (batch, done) => {
          if (worldTokenRef.current !== token) return;
          if (batch.length > 0) {
            totalLoaded += batch.length;
            setStructuresMap((prev) => {
              const next = new Map(prev);
              for (const pt of batch) next.set(pt.id, pt);
              return next;
            });
          }
          setStrongholdProgress({ loaded: totalLoaded, done });
        },
      );
    } else {
      setStrongholdProgress({ loaded: 0, done: true });
    }
  }, [engine, mcVersion, parsedSeed.lo, parsedSeed.hi, parsedSeed.numericString]);

  const isStructAvailable = useCallback(
    (key: StructureKey): boolean => {
      const meta = STRUCTURE_MAP[key];
      if (!meta) return false;
      return engine.isStructureAvailable(mcVersion, meta.cubiomesId, meta.minMc);
    },
    [engine, mcVersion, metaReady],
  );

  const fetchStructuresInBounds = useCallback(
    (
      bounds: {
        minBlockX: number;
        maxBlockX: number;
        minBlockZ: number;
        maxBlockZ: number;
        zoom: number;
      },
      forceAll = false,
    ) => {
      const token = worldTokenRef.current;
      const pad = forceAll ? 0 : Math.min(2048, (bounds.maxBlockX - bounds.minBlockX) * 0.25);
      const minX = Math.floor(bounds.minBlockX - pad);
      const maxX = Math.ceil(bounds.maxBlockX + pad);
      const minZ = Math.floor(bounds.minBlockZ - pad);
      const maxZ = Math.ceil(bounds.maxBlockZ + pad);

      const candidates = STRUCTURES.filter((s) => {
        if (s.dimension !== dimension) return false;
        if (s.cubiomesId < 0) return false;
        if (!engine.isStructureAvailable(mcVersion, s.cubiomesId, s.minMc)) return false;
        if (forceAll) {
          return engine.getRegionSize(mcVersion, s.cubiomesId) >= 16;
        }
        if (!enabledStructures[s.key]) return false;
        if (bounds.zoom < s.minZoom) return false;
        return true;
      });

      if (candidates.length === 0) return;

      if (forceAll) setScanning(true);
      let remaining = candidates.length;

      for (const s of candidates) {
        engine
          .requestStructures({
            mc: mcVersion,
            dim: dimension,
            seedLo: parsedSeed.lo,
            seedHi: parsedSeed.hi,
            structKey: s.key,
            cubiomesId: s.cubiomesId,
            minBlockX: minX,
            maxBlockX: maxX,
            minBlockZ: minZ,
            maxBlockZ: maxZ,
          })
          .then((pts) => {
            if (worldTokenRef.current === token && pts.length > 0) {
              setStructuresMap((prev) => {
                let changed = false;
                const next = new Map(prev);
                for (const pt of pts) {
                  if (!next.has(pt.id)) {
                    next.set(pt.id, pt);
                    changed = true;
                  }
                }
                return changed ? next : prev;
              });
            }
          })
          .finally(() => {
            remaining--;
            if (forceAll && remaining === 0 && worldTokenRef.current === token) {
              setScanning(false);
              showToast(`Scanned +/- ${Math.round((maxX - minX) / 2).toLocaleString()} blocks`);
            }
          });
      }
    },
    [engine, mcVersion, dimension, parsedSeed.lo, parsedSeed.hi, enabledStructures, showToast],
  );

  const handleViewportBoundsChange = useCallback(
    (bounds: {
      minBlockX: number;
      maxBlockX: number;
      minBlockZ: number;
      maxBlockZ: number;
      zoom: number;
    }) => {
      lastBoundsRef.current = bounds;
      const sig = `${mcVersion}:${dimension}:${parsedSeed.numericString}:${Math.floor(bounds.minBlockX / 128)}:${Math.floor(bounds.maxBlockX / 128)}:${Math.floor(bounds.minBlockZ / 128)}:${Math.floor(bounds.maxBlockZ / 128)}:${bounds.zoom.toFixed(2)}`;
      if (sig === queriedBoundsRef.current) return;
      queriedBoundsRef.current = sig;
      fetchStructuresInBounds(bounds, false);
    },
    [mcVersion, dimension, parsedSeed.numericString, fetchStructuresInBounds],
  );

  useEffect(() => {
    if (!metaReady || !lastBoundsRef.current) return;
    queriedBoundsRef.current = '';
    fetchStructuresInBounds(lastBoundsRef.current, false);
  }, [enabledStructures, metaReady, dimension, fetchStructuresInBounds]);

  const handleDimensionChange = useCallback(
    (newDim: DimensionId, useLink: boolean) => {
      if (newDim === dimension) return;
      const prevDim = dimension;
      savedDimCamerasRef.current[prevDim] = camera;
      setDimension(newDim);
      setSelectedStructure(null);
      setSelectedWaypoint(null);
      setHighlightedBiomes(new Set());
      setMeasureA(null);
      setMeasureB(null);
      const dimMeta = DIMENSIONS.find((d) => d.id === newDim);
      if (dimMeta) setBlockY(dimMeta.defaultY);

      if (useLink && prevDim === 0 && newDim === -1) {
        setCamera((c) => ({ x: c.x / 8, z: c.z / 8, zoom: Math.min(4, c.zoom * 4) }));
      } else if (useLink && prevDim === -1 && newDim === 0) {
        setCamera((c) => ({ x: c.x * 8, z: c.z * 8, zoom: Math.max(0.05, c.zoom / 4) }));
      } else if (savedDimCamerasRef.current[newDim]) {
        setCamera(savedDimCamerasRef.current[newDim]!);
      } else if (newDim === 1) {
        setCamera({ x: 0, z: 0, zoom: 0.14 });
      }
    },
    [dimension, camera],
  );

  const handleJumpTo = useCallback((x: number, z: number, zoom?: number) => {
    setCamera((prev) => ({
      x,
      z,
      zoom: zoom !== undefined ? zoom : prev.zoom,
    }));
    setInlineX(String(Math.round(x)));
    setInlineZ(String(Math.round(z)));
    if (window.innerWidth <= 900) {
      setSidebarOpen(false);
    }
  }, []);

  const handleJumpLinkedPortal = useCallback(
    (targetDim: 0 | -1, x: number, z: number) => {
      setDimension(targetDim);
      setBlockY(targetDim === 0 ? 320 : 64);
      setSelectedStructure(null);
      setSelectedWaypoint(null);
      setCamera({ x, z, zoom: targetDim === -1 ? 0.8 : 0.35 });
      showToast(`Moved to ${targetDim === -1 ? 'Nether' : 'Overworld'} (${x}, ${z})`);
    },
    [showToast],
  );

  const handleRandomSeed = useCallback(() => {
    const s = randomSeed64();
    setSeedInput(s);
    setCamera((c) => ({ ...c, x: 0, z: 0 }));
    showToast(`Seed: ${s}`);
  }, [showToast]);

  const handleLoadLevelDat = useCallback(
    async (file: File) => {
      try {
        const info = await parseLevelDat(file);
        setSeedInput(info.seed);
        if (info.versionName) {
          const matched = matchVersionName(info.versionName);
          if (matched) setMcVersion(matched);
        }
        if (info.spawnX !== undefined && info.spawnZ !== undefined) {
          setCamera((c) => ({ ...c, x: info.spawnX!, z: info.spawnZ! }));
        }
        showToast(
          `Loaded ${info.levelName ? `"${info.levelName}"` : 'level.dat'} (${info.seed})`,
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to read level.dat');
      }
    },
    [showToast],
  );

  const handleToggleOverlay = useCallback((key: keyof MapOverlays) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleToggleStructure = useCallback((key: StructureKey) => {
    setEnabledStructures((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleSetStructuresBulk = useCallback(
    (mode: 'all' | 'none' | 'default') => {
      setEnabledStructures((prev) => {
        const next = { ...prev };
        for (const s of STRUCTURES) {
          if (s.dimension !== dimension) continue;
          if (mode === 'all') next[s.key] = true;
          else if (mode === 'none') next[s.key] = false;
          else next[s.key] = s.defaultEnabled;
        }
        return next;
      });
    },
    [dimension],
  );

  const handleToggleHighlightBiome = useCallback((id: number) => {
    setHighlightedBiomes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleSaveBookmark = useCallback(
    (label: string, note: string) => {
      const entry: SeedBookmark = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        seedInput: parsedSeed.raw,
        numericSeed: parsedSeed.numericString,
        mcVersion,
        note,
        createdAt: Date.now(),
      };
      setBookmarks((prev) => [entry, ...prev]);
      showToast(`Bookmarked "${label}"`);
    },
    [parsedSeed.raw, parsedSeed.numericString, mcVersion, showToast],
  );

  const waypoints = waypointsBySeed[parsedSeed.numericString] ?? [];
  const visitedList = visitedBySeed[parsedSeed.numericString] ?? [];
  const visitedIds = useMemo(() => new Set(visitedList), [visitedList]);

  const handleToggleVisited = useCallback(
    (id: string) => {
      setVisitedBySeed((prev) => {
        const cur = new Set(prev[parsedSeed.numericString] ?? []);
        if (cur.has(id)) cur.delete(id);
        else cur.add(id);
        return { ...prev, [parsedSeed.numericString]: Array.from(cur) };
      });
    },
    [parsedSeed.numericString],
  );

  const handleAddWaypoint = useCallback(
    (wp: Omit<Waypoint, 'id' | 'createdAt'>) => {
      const entry: Waypoint = {
        ...wp,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        createdAt: Date.now(),
      };
      setWaypointsBySeed((prev) => ({
        ...prev,
        [parsedSeed.numericString]: [entry, ...(prev[parsedSeed.numericString] ?? [])],
      }));
      showToast(`Saved "${entry.name}"`);
    },
    [parsedSeed.numericString, showToast],
  );

  const handleDeleteWaypoint = useCallback(
    (id: string) => {
      setWaypointsBySeed((prev) => ({
        ...prev,
        [parsedSeed.numericString]: (prev[parsedSeed.numericString] ?? []).filter((w) => w.id !== id),
      }));
      if (selectedWaypoint?.id === id) setSelectedWaypoint(null);
      showToast('Waypoint removed');
    },
    [parsedSeed.numericString, selectedWaypoint, showToast],
  );

  const handleExportWaypoints = useCallback(() => {
    const data = JSON.stringify(waypoints, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sana-seed-map-waypoints-${parsedSeed.numericString}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported waypoints JSON');
  }, [waypoints, parsedSeed.numericString, showToast]);

  const handleImportWaypoints = useCallback(
    async (file: File) => {
      try {
        const parsed = JSON.parse(await file.text()) as Waypoint[];
        if (!Array.isArray(parsed)) throw new Error('Invalid JSON');
        const cleaned: Waypoint[] = parsed
          .filter((w) => typeof w.x === 'number' && typeof w.z === 'number' && typeof w.name === 'string')
          .map((w) => ({
            id: w.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: w.name,
            x: Math.round(w.x),
            z: Math.round(w.z),
            dimension: w.dimension === -1 || w.dimension === 1 ? w.dimension : 0,
            icon: w.icon || assetUrl('assets/mc/lantern.png'),
            color: w.color || WAYPOINT_COLORS[0],
            createdAt: w.createdAt || Date.now(),
          }));
        setWaypointsBySeed((prev) => ({
          ...prev,
          [parsedSeed.numericString]: [...cleaned, ...(prev[parsedSeed.numericString] ?? [])],
        }));
        showToast(`Imported ${cleaned.length} waypoints`);
      } catch {
        showToast('Invalid waypoint JSON file');
      }
    },
    [parsedSeed.numericString, showToast],
  );

  const handlePromoteToWaypoint = useCallback(
    (pt: StructurePoint) => {
      const meta = STRUCTURE_MAP[pt.key];
      handleAddWaypoint({
        name: pt.index ? `${meta.shortLabel} #${pt.index}` : meta.label,
        x: pt.x,
        z: pt.z,
        dimension: pt.dimension,
        icon: meta.icon,
        color: meta.accent || WAYPOINT_COLORS[0],
      });
    },
    [handleAddWaypoint],
  );

  const handleMapClickForPin = useCallback(
    (bx: number, bz: number) => {
      setPinMode(false);
      handleAddWaypoint({
        name: `Pin ${bx}, ${bz}`,
        x: bx,
        z: bz,
        dimension,
        icon: assetUrl('assets/mc/lantern.png'),
        color: '#d9a53b',
      });
      if (window.innerWidth > 900) {
        setSidebarOpen(true);
      }
      setSidebarTab('pins');
    },
    [dimension, handleAddWaypoint],
  );

  const handleMeasureClick = useCallback(
    (bx: number, bz: number) => {
      if (!measureA || (measureA && measureB)) {
        setMeasureA({ x: bx, z: bz });
        setMeasureB(null);
      } else {
        setMeasureB({ x: bx, z: bz });
      }
    },
    [measureA, measureB],
  );

  const handleExportPng = useCallback(() => {
    const vLabel = MC_VERSIONS.find((v) => v.id === mcVersion)?.rawName ?? '1.21.4';
    const dLabel = DIMENSIONS.find((d) => d.id === dimension)?.label ?? 'Overworld';
    canvasRef.current?.exportPng({
      seed: parsedSeed.numericString,
      version: `Java ${vLabel}`,
      dimension: dLabel,
    });
    showToast('Exported PNG');
  }, [mcVersion, dimension, parsedSeed.numericString, showToast]);

  const handleShareLink = useCallback(() => {
    handleCopyText(window.location.href, 'Copied link');
  }, [handleCopyText]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const k = e.key.toLowerCase();
      if (k === 'escape') {
        setPinMode(false);
        setMeasureMode(false);
        setMeasureA(null);
        setMeasureB(null);
        setGotoOpen(false);
        setShortcutsOpen(false);
        setCtxMenu(null);
        setSelectedStructure(null);
        setSelectedWaypoint(null);
        setExpanded(false);
      } else if (k === 'g') {
        e.preventDefault();
        setGotoX(String(Math.round(camera.x)));
        setGotoZ(String(Math.round(camera.z)));
        setGotoOpen(true);
      } else if (k === 'h') {
        if (dimension === 0) handleJumpTo(spawnPoint.x, spawnPoint.z);
        else handleJumpTo(0, 0);
      } else if (k === 'r') {
        handleRandomSeed();
      } else if (k === 'm') {
        setPinMode(false);
        setMeasureMode((v) => !v);
      } else if (k === 't') {
        setExpanded((v) => !v);
      } else if (k === 'l') {
        handleToggleOverlay('chunkGrid');
      } else if (k === 's') {
        handleToggleOverlay('slimeChunks');
      } else if (k === 'o') {
        handleDimensionChange(0, linkPortalCoords);
      } else if (k === 'n') {
        handleDimensionChange(-1, linkPortalCoords);
      } else if (k === 'e') {
        handleDimensionChange(1, linkPortalCoords);
      } else if (k === '?') {
        setShortcutsOpen((v) => !v);
      } else if (k === '=' || k === '+') {
        canvasRef.current?.zoomBy(1.3);
      } else if (k === '-') {
        canvasRef.current?.zoomBy(1 / 1.3);
      } else if (k === 'arrowleft' || k === 'a') {
        setCamera((c) => ({ ...c, x: c.x - 100 / c.zoom }));
      } else if (k === 'arrowright' || k === 'd') {
        setCamera((c) => ({ ...c, x: c.x + 100 / c.zoom }));
      } else if (k === 'arrowup' || k === 'w') {
        setCamera((c) => ({ ...c, z: c.z - 100 / c.zoom }));
      } else if (k === 'arrowdown') {
        setCamera((c) => ({ ...c, z: c.z + 100 / c.zoom }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    camera.x,
    camera.z,
    dimension,
    spawnPoint,
    linkPortalCoords,
    handleJumpTo,
    handleRandomSeed,
    handleToggleOverlay,
    handleDimensionChange,
  ]);

  const structuresArray = useMemo(() => Array.from(structuresMap.values()), [structuresMap]);
  const scaleBar = niceScaleBar(camera.zoom);
  const selectedPointId = selectedWaypoint ? `wp:${selectedWaypoint.id}` : selectedStructure?.id ?? null;

  const measureInfo = useMemo(() => {
    if (!measureA || !measureB) return null;
    const dx = measureB.x - measureA.x;
    const dz = measureB.z - measureA.z;
    const dist = Math.hypot(dx, dz);
    return {
      dist: Math.round(dist),
      manhattan: Math.abs(dx) + Math.abs(dz),
      chunks: Math.round(dist / 16),
      nether: Math.round(dist / 8),
      dir: cardinalDirection(dx, dz),
    };
  }, [measureA, measureB]);

  const handleGotoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const mult = gotoChunkMode ? 16 : 1;
    const tx = Number(gotoX) * mult;
    const tz = Number(gotoZ) * mult;
    if (!Number.isFinite(tx) || !Number.isFinite(tz)) return;
    handleJumpTo(tx, tz);
    setGotoOpen(false);
  };

  const handleInlineGoto = (e: React.FormEvent) => {
    e.preventDefault();
    const tx = Number(inlineX);
    const tz = Number(inlineZ);
    if (!Number.isFinite(tx) || !Number.isFinite(tz)) return;
    handleJumpTo(tx, tz);
  };

  return (
    <div id="top">
      <div className={`app-frame${expanded ? ' expanded' : ''}`}>
        <TopBar
          seedInput={seedInput}
          parsedSeed={parsedSeed}
          onSeedInputChange={setSeedInput}
          onRandomSeed={handleRandomSeed}
          onLoadLevelDat={handleLoadLevelDat}
          onSelectHistorySeed={(entry) => {
            setSeedInput(entry.seedInput);
            setMcVersion(entry.mcVersion);
          }}
          onClearHistory={() => setSeedHistory([])}
          seedHistory={seedHistory}
          bookmarks={bookmarks}
          onSaveBookmark={handleSaveBookmark}
          onSelectBookmark={(bm) => {
            setSeedInput(bm.seedInput);
            setMcVersion(bm.mcVersion);
          }}
          onDeleteBookmark={(id) => setBookmarks((prev) => prev.filter((b) => b.id !== id))}
          mcVersion={mcVersion}
          onMcVersionChange={setMcVersion}
          dimension={dimension}
          onDimensionChange={handleDimensionChange}
          linkPortalCoords={linkPortalCoords}
          onToggleLinkPortalCoords={() => setLinkPortalCoords((v) => !v)}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
          pinMode={pinMode}
          onTogglePinMode={() => {
            setMeasureMode(false);
            setPinMode((v) => !v);
          }}
          measureMode={measureMode}
          onToggleMeasureMode={() => {
            setPinMode(false);
            setMeasureMode((v) => {
              if (v) {
                setMeasureA(null);
                setMeasureB(null);
              }
              return !v;
            });
          }}
          expanded={expanded}
          onToggleExpanded={() => setExpanded((v) => !v)}
          onOpenGoto={() => {
            setGotoX(String(Math.round(camera.x)));
            setGotoZ(String(Math.round(camera.z)));
            setGotoOpen(true);
          }}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onShareLink={handleShareLink}
          onExportPng={handleExportPng}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onCopyText={handleCopyText}
        />

        <main className="workspace">
          <Sidebar
            open={sidebarOpen}
            onClose={() => setSidebarOpen(false)}
            tab={sidebarTab}
            onTabChange={setSidebarTab}
            mcVersion={mcVersion}
            dimension={dimension}
            blockY={blockY}
            onBlockYChange={setBlockY}
            palette={palette}
            onPaletteChange={setPalette}
            cubiomesColors={cubiomesColors}
            overlays={overlays}
            onToggleOverlay={handleToggleOverlay}
            enabledStructures={enabledStructures}
            onToggleStructure={handleToggleStructure}
            onSetStructuresBulk={handleSetStructuresBulk}
            isStructAvailable={isStructAvailable}
            highlightedBiomes={highlightedBiomes}
            onToggleHighlightBiome={handleToggleHighlightBiome}
            onClearHighlightedBiomes={() => setHighlightedBiomes(new Set())}
            biomeStats={biomeStats}
            structures={structuresArray}
            spawnPoint={spawnPoint}
            cameraCenter={{ x: camera.x, z: camera.z }}
            visitedIds={visitedIds}
            onJumpTo={handleJumpTo}
            onSelectStructure={(pt) => {
              setSelectedWaypoint(null);
              setSelectedStructure(pt);
            }}
            onCopyText={handleCopyText}
            onScanWider={(radius) => {
              fetchStructuresInBounds(
                {
                  minBlockX: camera.x - radius,
                  maxBlockX: camera.x + radius,
                  minBlockZ: camera.z - radius,
                  maxBlockZ: camera.z + radius,
                  zoom: 1,
                },
                true,
              );
            }}
            scanning={scanning}
            strongholdProgress={strongholdProgress}
            waypoints={waypoints}
            onAddWaypoint={handleAddWaypoint}
            onDeleteWaypoint={handleDeleteWaypoint}
            onExportWaypoints={handleExportWaypoints}
            onImportWaypoints={handleImportWaypoints}
            pinMode={pinMode}
            onTogglePinMode={() => {
              setMeasureMode(false);
              setPinMode((v) => !v);
            }}
          />

          <div className="map-column">
            <div style={{ position: 'relative', flex: 1, display: 'flex', minHeight: 0 }}>
              <SeedMapCanvas
                ref={canvasRef}
                engine={engine}
                seedNumeric={parsedSeed.numericString}
                seedBig={parsedSeed.numeric}
                seedLo={parsedSeed.lo}
                seedHi={parsedSeed.hi}
                mcVersion={mcVersion}
                dimension={dimension}
                blockY={blockY}
                palette={palette}
                theme={theme}
                cubiomesColors={cubiomesColors}
                overlays={overlays}
                enabledStructures={enabledStructures}
                structures={structuresArray}
                spawnPoint={spawnPoint}
                waypoints={waypoints}
                highlightedBiomes={highlightedBiomes}
                visitedIds={visitedIds}
                selectedPointId={selectedPointId}
                pinMode={pinMode}
                measureMode={measureMode}
                measureA={measureA}
                measureB={measureB}
                camera={camera}
                onCameraChange={setCamera}
                onHoverChange={setHoverInfo}
                onSelectStructure={setSelectedStructure}
                onSelectWaypoint={setSelectedWaypoint}
                onMapClickForPin={handleMapClickForPin}
                onMeasureClick={handleMeasureClick}
                onContextMenuAt={(clientX, clientY, bx, bz) => setCtxMenu({ clientX, clientY, bx, bz })}
                onViewportBoundsChange={handleViewportBoundsChange}
                onBiomeStatsChange={setBiomeStats}
                onBusyChange={setMapBusy}
              />

              <div className={`hud-tl${overlays.coordRuler ? '' : ' no-ruler'}`}>
                {mapBusy && <div className="hud-pill mono">Loading tiles...</div>}
                {pinMode && (
                  <div className="hud-pill active-pill">
                    <span>Click map to place waypoint</span>
                    <button className="seed-clear" style={{ position: 'static' }} onClick={() => setPinMode(false)}>
                      <X size={11} />
                    </button>
                  </div>
                )}
                {measureMode && (
                  <div className="hud-pill active-pill">
                    <span>
                      {measureInfo
                        ? `${measureInfo.dist.toLocaleString()} bl ${measureInfo.dir} · ${measureInfo.chunks} ch · ${measureInfo.manhattan.toLocaleString()} manh${dimension === 0 ? ` · ${measureInfo.nether.toLocaleString()} nether` : ''}`
                        : measureA
                          ? 'Click second point'
                          : 'Click start point'}
                    </span>
                    <button
                      className="link-btn"
                      onClick={() => {
                        setMeasureMode(false);
                        setMeasureA(null);
                        setMeasureB(null);
                      }}
                    >
                      Done
                    </button>
                  </div>
                )}
                {highlightedBiomes.size > 0 && (
                  <div className="hud-pill active-pill">
                    <span>
                      Highlight:{' '}
                      {Array.from(highlightedBiomes)
                        .slice(0, 3)
                        .map((id) => BIOME_MAP[id]?.label ?? `#${id}`)
                        .join(', ')}
                      {highlightedBiomes.size > 3 ? ` +${highlightedBiomes.size - 3}` : ''}
                    </span>
                    <button className="link-btn" onClick={() => setHighlightedBiomes(new Set())}>Clear</button>
                  </div>
                )}
                {dimension !== 1 && blockY < 64 && (
                  <div className="hud-pill mono">Cave slice Y={blockY}</div>
                )}
                {overlays.slimeChunks && dimension === 0 && camera.zoom < 0.28 && (
                  <div className="hud-pill">Zoom in to display Slime Chunks</div>
                )}
              </div>

              <div className={`hud-tr${overlays.coordRuler ? '' : ' no-ruler'}`}>
                <div className="zoom-box">
                  <button onClick={() => canvasRef.current?.zoomBy(1.35)} title="Zoom in (+)" aria-label="Zoom in">
                    <Plus size={14} />
                  </button>
                  <div className="zoom-val">
                    {camera.zoom >= 1 ? `${camera.zoom.toFixed(1)}x` : `1:${Math.round(1 / camera.zoom)}`}
                  </div>
                  <button onClick={() => canvasRef.current?.zoomBy(1 / 1.35)} title="Zoom out (-)" aria-label="Zoom out">
                    <Minus size={14} />
                  </button>
                  <button
                    onClick={() => (dimension === 0 ? handleJumpTo(spawnPoint.x, spawnPoint.z) : handleJumpTo(0, 0))}
                    title={dimension === 0 ? 'Center on Spawn (H)' : 'Center on (0, 0)'}
                    aria-label="Center on spawn"
                  >
                    <Home size={13} />
                  </button>
                  <button onClick={() => handleJumpTo(0, 0)} title="Center on Origin (0, 0)" aria-label="Center on origin">
                    <Crosshair size={13} />
                  </button>
                </div>
              </div>

              <InspectorCard
                structure={selectedStructure}
                waypoint={selectedWaypoint}
                spawnPoint={spawnPoint}
                visited={selectedStructure ? visitedIds.has(selectedStructure.id) : false}
                onToggleVisited={handleToggleVisited}
                onPromoteToWaypoint={handlePromoteToWaypoint}
                onDeleteWaypoint={handleDeleteWaypoint}
                onJumpLinkedPortal={handleJumpLinkedPortal}
                onCopyText={handleCopyText}
                onClose={() => {
                  setSelectedStructure(null);
                  setSelectedWaypoint(null);
                }}
              />
            </div>

            <div className="bottom-bar">
              <div className="tele-group">
                {hoverInfo ? (
                  <>
                    <span className="tele-item">
                      <span className="tele-k">X,Z</span>
                      <span className="mono">{formatCoord(hoverInfo.blockX)}, {formatCoord(hoverInfo.blockZ)}</span>
                    </span>
                    <span className="tele-item hide-narrow">
                      <span className="tele-k">Chunk</span>
                      <span className="mono">
                        {hoverInfo.chunkX}, {hoverInfo.chunkZ} ({hoverInfo.chunkOffsetX},{hoverInfo.chunkOffsetZ})
                      </span>
                    </span>
                    <span className="tele-item hide-narrow">
                      <span className="tele-k">Region</span>
                      <span className="mono">r.{hoverInfo.regionX}.{hoverInfo.regionZ}.mca</span>
                    </span>
                    {dimension !== 1 && (
                      <span className="tele-item hide-narrow">
                        <span className="tele-k">{dimension === 0 ? 'Nether' : 'Overworld'}</span>
                        <span className="mono">
                          {dimension === 0
                            ? `${Math.floor(hoverInfo.blockX / 8)}, ${Math.floor(hoverInfo.blockZ / 8)}`
                            : `${hoverInfo.blockX * 8}, ${hoverInfo.blockZ * 8}`}
                        </span>
                      </span>
                    )}
                    <span className="tele-item">
                      <span className="tele-swatch" style={{ background: hoverInfo.biomeColor }} />
                      <span className="mono">{hoverInfo.biomeLabel}</span>
                    </span>
                    {hoverInfo.isSlime && (
                      <span className="slime-tag">
                        <img src={assetUrl('assets/mc/slime_chunk.png')} alt="" className="pixel-img" width={11} height={11} />
                        SLIME
                      </span>
                    )}
                  </>
                ) : (
                  <span className="tele-item mono" style={{ color: 'var(--text-2)' }}>
                    Spawn: {formatCoord(spawnPoint.x)}, {formatCoord(spawnPoint.z)}
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <form className="inline-goto" onSubmit={handleInlineGoto}>
                  <span className="tele-k">Go</span>
                  <input
                    className="coord-input"
                    type="number"
                    placeholder="X"
                    aria-label="Go to X"
                    value={inlineX}
                    onChange={(e) => setInlineX(e.target.value)}
                  />
                  <input
                    className="coord-input"
                    type="number"
                    placeholder="Z"
                    aria-label="Go to Z"
                    value={inlineZ}
                    onChange={(e) => setInlineZ(e.target.value)}
                  />
                  <button type="submit" className="btn btn-sm">Go</button>
                </form>

                <button
                  type="button"
                  className="btn btn-sm mobile-only"
                  onClick={() => {
                    setGotoX(String(Math.round(camera.x)));
                    setGotoZ(String(Math.round(camera.z)));
                    setGotoOpen(true);
                  }}
                >
                  Go to
                </button>

                <div className="scale-bar hide-narrow">
                  <span>{scaleBar.label}</span>
                  <span className="scale-line" style={{ width: Math.max(24, Math.min(140, scaleBar.px)) }} />
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>

      <section className="docs-section" aria-label="About Sana Seed Map">
        <h1>Sana Seed Map — Minecraft Java Edition Seed Map &amp; Structure Finder</h1>
        <p>
          Free browser-based seed map, biome viewer, slime chunk finder, and structure locator for
          Minecraft Java Edition (Beta 1.7 through 1.21.4 Winter Drop, matching 1.21.5–1.21.11
          macro-terrain). Calculations run locally in WebAssembly using Cubiomes with no server
          uploads.
        </p>

        <div className="docs-grid">
          <div className="docs-card">
            <h3>Overworld Structures</h3>
            <p>
              Spawn point, all 128 Strongholds across 8 rings, Villages, Trial Chambers, Ancient
              Cities, Woodland Mansions, Ocean Monuments, Pillager Outposts, Desert and Jungle
              Temples, Witch Huts, Igloos, Trail Ruins, Ruined Portals, Shipwrecks, Ocean Ruins,
              Buried Treasure, Mineshafts, Desert Wells, and Amethyst Geodes.
            </p>
          </div>
          <div className="docs-card">
            <h3>Nether &amp; End</h3>
            <p>
              Switch dimensions with linked 1:8 portal coordinates to locate Nether Fortresses,
              Bastion Remnants, Nether Ruined Portals, End Cities, and End Gateways.
            </p>
          </div>
          <div className="docs-card">
            <h3>Cave Slices &amp; Tools</h3>
            <p>
              Inspect Y-levels from -64 to 320 for Lush Caves, Dripstone Caves, and Deep Dark.
              Includes Slime Chunks, level.dat import, coordinate ruler, distance measurement,
              Shift+Drag box zoom, biome highlight, PNG export, and waypoint JSON import/export.
            </p>
          </div>
          <div className="docs-card">
            <h3>Local &amp; Accurate</h3>
            <p>
              Reads Minecraft Java 64-bit numeric seeds and Java String.hashCode() text seeds
              identically to the game client. level.dat files are parsed strictly in your browser.
            </p>
          </div>
        </div>

        <h2>Keyboard Shortcuts</h2>
        <div className="table-scroll">
        <table className="shortcut-table">
          <thead>
            <tr>
              <th>Key</th>
              <th>Action</th>
              <th>Key</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><span className="kbd">Arrows</span> / <span className="kbd">WASD</span></td>
              <td>Pan map</td>
              <td><span className="kbd">+</span> / <span className="kbd">-</span></td>
              <td>Zoom in / out</td>
            </tr>
            <tr>
              <td><span className="kbd">G</span></td>
              <td>Open Go to Coordinates dialog</td>
              <td><span className="kbd">H</span></td>
              <td>Center on Spawn or (0, 0)</td>
            </tr>
            <tr>
              <td><span className="kbd">R</span></td>
              <td>Generate random seed</td>
              <td><span className="kbd">M</span></td>
              <td>Toggle distance ruler</td>
            </tr>
            <tr>
              <td><span className="kbd">L</span></td>
              <td>Toggle chunk grid</td>
              <td><span className="kbd">S</span></td>
              <td>Toggle slime chunks</td>
            </tr>
            <tr>
              <td><span className="kbd">O</span> / <span className="kbd">N</span> / <span className="kbd">E</span></td>
              <td>Overworld / Nether / End</td>
              <td><span className="kbd">T</span></td>
              <td>Expand fullscreen map</td>
            </tr>
            <tr>
              <td><span className="kbd">Shift + Drag</span></td>
              <td>Box zoom to region</td>
              <td><span className="kbd">Right-click</span></td>
              <td>Open coordinate context menu</td>
            </tr>
          </tbody>
        </table>
        </div>
      </section>

      <footer className="site-footer">
        <span>Built by axolotldeveloper</span>
        <span>
          Engine: Cubiomes (MIT) ·{' '}
          <a href="https://github.com/axolotlsdeveloper-hub/sana-seed-map" target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
        </span>
      </footer>

      {ctxMenu && (
        <div
          className="ctx-menu"
          style={{
            left: Math.min(ctxMenu.clientX, window.innerWidth - 210),
            top: Math.min(ctxMenu.clientY, window.innerHeight - 230),
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="mono" style={{ padding: '4px 8px', fontSize: 10.5, color: 'var(--text-3)' }}>
            X: {ctxMenu.bx}, Z: {ctxMenu.bz}
          </div>
          <div className="ctx-sep" />
          <button
            className="ctx-item"
            onClick={() => {
              handleCopyText(`${ctxMenu.bx} ${ctxMenu.bz}`, 'Copied coordinates');
              setCtxMenu(null);
            }}
          >
            <span>Copy coordinates</span>
          </button>
          <button
            className="ctx-item"
            onClick={() => {
              handleCopyText(`/tp @s ${ctxMenu.bx} ~ ${ctxMenu.bz}`, 'Copied /tp');
              setCtxMenu(null);
            }}
          >
            <span>Copy /tp command</span>
          </button>
          <button
            className="ctx-item"
            onClick={() => {
              handleAddWaypoint({
                name: `Pin ${ctxMenu.bx}, ${ctxMenu.bz}`,
                x: ctxMenu.bx,
                z: ctxMenu.bz,
                dimension,
                icon: assetUrl('assets/mc/lantern.png'),
                color: '#d9a53b',
              });
              setCtxMenu(null);
            }}
          >
            <span>Add waypoint here</span>
          </button>
          <button
            className="ctx-item"
            onClick={() => {
              setPinMode(false);
              setMeasureMode(true);
              setMeasureA({ x: ctxMenu.bx, z: ctxMenu.bz });
              setMeasureB(null);
              setCtxMenu(null);
            }}
          >
            <span>Measure from here</span>
          </button>
          {dimension !== 1 && (
            <button
              className="ctx-item"
              onClick={() => {
                if (dimension === 0) handleJumpLinkedPortal(-1, Math.floor(ctxMenu.bx / 8), Math.floor(ctxMenu.bz / 8));
                else handleJumpLinkedPortal(0, ctxMenu.bx * 8, ctxMenu.bz * 8);
                setCtxMenu(null);
              }}
            >
              <span>{dimension === 0 ? 'Open in Nether (1:8)' : 'Open in Overworld (8:1)'}</span>
            </button>
          )}
          <div className="ctx-sep" />
          <button
            className="ctx-item"
            onClick={() => {
              handleJumpTo(ctxMenu.bx, ctxMenu.bz);
              setCtxMenu(null);
            }}
          >
            <span>Center map here</span>
          </button>
        </div>
      )}

      {gotoOpen && (
        <div className="modal-bg" onMouseDown={() => setGotoOpen(false)}>
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span>Go to Coordinates</span>
              <button className="btn btn-sm btn-icon" onClick={() => setGotoOpen(false)} aria-label="Close">
                <X size={12} />
              </button>
            </div>
            <form className="modal-body" onSubmit={handleGotoSubmit}>
              <div className="grid-2">
                <button
                  type="button"
                  className={`btn btn-sm${!gotoChunkMode ? ' btn-active' : ''}`}
                  onClick={() => setGotoChunkMode(false)}
                >
                  Block Coordinates
                </button>
                <button
                  type="button"
                  className={`btn btn-sm${gotoChunkMode ? ' btn-active' : ''}`}
                  onClick={() => setGotoChunkMode(true)}
                >
                  Chunk Coordinates
                </button>
              </div>
              <div className="grid-2">
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span className="kv-k">X</span>
                  <input className="field mono" type="number" autoFocus value={gotoX} onChange={(e) => setGotoX(e.target.value)} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span className="kv-k">Z</span>
                  <input className="field mono" type="number" value={gotoZ} onChange={(e) => setGotoZ(e.target.value)} />
                </label>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                <button type="button" className="btn btn-sm" onClick={() => setGotoOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary btn-sm">Go</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {shortcutsOpen && (
        <div className="modal-bg" onMouseDown={() => setShortcutsOpen(false)}>
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span>Keyboard Shortcuts</span>
              <button className="btn btn-sm btn-icon" onClick={() => setShortcutsOpen(false)} aria-label="Close">
                <X size={12} />
              </button>
            </div>
            <div className="modal-body" style={{ fontSize: 12 }}>
              <div className="grid-2">
                <span><span className="kbd">WASD</span> / Arrows</span><span>Pan map</span>
                <span><span className="kbd">+</span> / <span className="kbd">-</span></span><span>Zoom</span>
                <span><span className="kbd">G</span></span><span>Go to coordinates</span>
                <span><span className="kbd">H</span></span><span>Center on Spawn</span>
                <span><span className="kbd">R</span></span><span>Random seed</span>
                <span><span className="kbd">M</span></span><span>Measure distance</span>
                <span><span className="kbd">L</span></span><span>Chunk grid</span>
                <span><span className="kbd">S</span></span><span>Slime chunks</span>
                <span><span className="kbd">O</span> / <span className="kbd">N</span> / <span className="kbd">E</span></span><span>Dimensions</span>
                <span><span className="kbd">T</span></span><span>Expanded view</span>
                <span><span className="kbd">Shift+Drag</span></span><span>Box zoom</span>
                <span><span className="kbd">Esc</span></span><span>Cancel / Close</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
