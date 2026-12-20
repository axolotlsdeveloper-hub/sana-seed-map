import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  Download,
  Layers,
  Map as MapIcon,
  MapPin,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  BIOMES,
  DEPTH_PRESETS,
  getBiomeColorHex,
  MC_VERSIONS,
  STRUCTURE_MAP,
  STRUCTURES,
  WAYPOINT_COLORS,
  WAYPOINT_ICONS,
} from '../engine/metadata';
import { assetUrl } from '../engine/paths';
import { blockDistance, cardinalDirection, formatCoord } from '../engine/seed';
import type {
  BiomeStatEntry,
  DimensionId,
  MapOverlays,
  PaletteId,
  StructureKey,
  StructurePoint,
  Waypoint,
} from '../engine/types';

export type SidebarTab = 'layers' | 'biomes' | 'finder' | 'pins';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  tab: SidebarTab;
  onTabChange: (t: SidebarTab) => void;
  mcVersion: number;
  dimension: DimensionId;
  blockY: number;
  onBlockYChange: (y: number) => void;
  palette: PaletteId;
  onPaletteChange: (p: PaletteId) => void;
  cubiomesColors: Uint8Array | null;
  overlays: MapOverlays;
  onToggleOverlay: (key: keyof MapOverlays) => void;
  enabledStructures: Record<StructureKey, boolean>;
  onToggleStructure: (key: StructureKey) => void;
  onSetStructuresBulk: (mode: 'all' | 'none' | 'default') => void;
  isStructAvailable: (key: StructureKey) => boolean;
  highlightedBiomes: Set<number>;
  onToggleHighlightBiome: (id: number) => void;
  onClearHighlightedBiomes: () => void;
  biomeStats: BiomeStatEntry[];
  structures: StructurePoint[];
  spawnPoint: { x: number; z: number };
  cameraCenter: { x: number; z: number };
  visitedIds: Set<string>;
  onJumpTo: (x: number, z: number, zoom?: number) => void;
  onSelectStructure: (pt: StructurePoint) => void;
  onCopyText: (text: string, label: string) => void;
  onScanWider: (radius: number) => void;
  scanning: boolean;
  strongholdProgress: { loaded: number; done: boolean };
  waypoints: Waypoint[];
  onAddWaypoint: (wp: Omit<Waypoint, 'id' | 'createdAt'>) => void;
  onDeleteWaypoint: (id: string) => void;
  onExportWaypoints: () => void;
  onImportWaypoints: (file: File) => void;
  pinMode: boolean;
  onTogglePinMode: () => void;
}

export function Sidebar(props: SidebarProps) {
  const {
    open,
    onClose,
    tab,
    onTabChange,
    mcVersion,
    dimension,
    blockY,
    onBlockYChange,
    palette,
    onPaletteChange,
    cubiomesColors,
    overlays,
    onToggleOverlay,
    enabledStructures,
    onToggleStructure,
    onSetStructuresBulk,
    isStructAvailable,
    highlightedBiomes,
    onToggleHighlightBiome,
    onClearHighlightedBiomes,
    biomeStats,
    structures,
    spawnPoint,
    cameraCenter,
    visitedIds,
    onJumpTo,
    onSelectStructure,
    onCopyText,
    onScanWider,
    scanning,
    strongholdProgress,
    waypoints,
    onAddWaypoint,
    onDeleteWaypoint,
    onExportWaypoints,
    onImportWaypoints,
    pinMode,
    onTogglePinMode,
  } = props;

  const [biomeQuery, setBiomeQuery] = useState('');
  const [finderFilter, setFinderFilter] = useState<'all' | StructureKey>('all');
  const [finderOrigin, setFinderOrigin] = useState<'camera' | 'spawn'>('camera');
  const [wpName, setWpName] = useState('');
  const [wpX, setWpX] = useState('');
  const [wpZ, setWpZ] = useState('');
  const [wpIcon, setWpIcon] = useState(WAYPOINT_ICONS[0].icon);
  const [wpColor, setWpColor] = useState(WAYPOINT_COLORS[0]);
  const importRef = useRef<HTMLInputElement>(null);

  const versionInfo = MC_VERSIONS.find((v) => v.id === mcVersion);

  const dimStructures = useMemo(
    () => STRUCTURES.filter((s) => s.dimension === dimension),
    [dimension],
  );

  const filteredBiomes = useMemo(() => {
    const q = biomeQuery.trim().toLowerCase();
    return BIOMES.filter((b) => {
      if (dimension === -1) return b.dimension === -1;
      if (dimension === 1) return b.dimension === 1;
      return b.dimension !== -1 && b.dimension !== 1;
    }).filter((b) => {
      if (!q) return true;
      return (
        b.label.toLowerCase().includes(q) ||
        b.slug.toLowerCase().includes(q) ||
        String(b.id) === q
      );
    });
  }, [dimension, biomeQuery]);

  const finderList = useMemo(() => {
    const originX = finderOrigin === 'spawn' && dimension === 0 ? spawnPoint.x : cameraCenter.x;
    const originZ = finderOrigin === 'spawn' && dimension === 0 ? spawnPoint.z : cameraCenter.z;
    const pool: StructurePoint[] = [...structures];
    if (dimension === 0) {
      pool.push({
        id: `spawn:${spawnPoint.x}:${spawnPoint.z}`,
        key: 'spawn',
        x: spawnPoint.x,
        z: spawnPoint.z,
        dimension: 0,
        note: 'World Spawn',
      });
    }
    return pool
      .filter((p) => p.dimension === dimension)
      .filter((p) => (finderFilter === 'all' ? true : p.key === finderFilter))
      .map((p) => ({
        pt: p,
        dist: blockDistance(originX, originZ, p.x, p.z),
        dir: cardinalDirection(p.x - originX, p.z - originZ),
      }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 60);
  }, [structures, dimension, finderFilter, finderOrigin, spawnPoint, cameraCenter]);

  const dimWaypoints = useMemo(
    () => waypoints.filter((w) => w.dimension === dimension),
    [waypoints, dimension],
  );

  const handleSubmitWp = (e: React.FormEvent) => {
    e.preventDefault();
    const x = wpX.trim() === '' ? Math.round(cameraCenter.x) : Number(wpX);
    const z = wpZ.trim() === '' ? Math.round(cameraCenter.z) : Number(wpZ);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    onAddWaypoint({
      name: wpName.trim() || 'Waypoint',
      x: Math.round(x),
      z: Math.round(z),
      dimension,
      icon: wpIcon,
      color: wpColor,
    });
    setWpName('');
    setWpX('');
    setWpZ('');
  };

  return (
    <>
      {open && <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />}
      <aside className={`sidebar${open ? '' : ' collapsed'}`} aria-label="Map controls">
        <div className="sheet-header-bar">
          <span>Map Controls</span>
          <button className="btn btn-sm btn-icon" onClick={onClose} aria-label="Close controls">
            <X size={14} />
          </button>
        </div>
        <div className="sidebar-tabs" role="tablist">
        <button
          role="tab"
          aria-selected={tab === 'layers'}
          className={`sidebar-tab${tab === 'layers' ? ' active' : ''}`}
          onClick={() => onTabChange('layers')}
        >
          <Layers size={14} />
          Layers
        </button>
        <button
          role="tab"
          aria-selected={tab === 'biomes'}
          className={`sidebar-tab${tab === 'biomes' ? ' active' : ''}`}
          onClick={() => onTabChange('biomes')}
        >
          <MapIcon size={14} />
          Biomes{highlightedBiomes.size > 0 ? ` (${highlightedBiomes.size})` : ''}
        </button>
        <button
          role="tab"
          aria-selected={tab === 'finder'}
          className={`sidebar-tab${tab === 'finder' ? ' active' : ''}`}
          onClick={() => onTabChange('finder')}
        >
          <Compass size={14} />
          Finder
        </button>
        <button
          role="tab"
          aria-selected={tab === 'pins'}
          className={`sidebar-tab${tab === 'pins' ? ' active' : ''}`}
          onClick={() => onTabChange('pins')}
        >
          <MapPin size={14} />
          Pins{dimWaypoints.length > 0 ? ` (${dimWaypoints.length})` : ''}
        </button>
      </div>

      <div className="sidebar-body">
        {tab === 'layers' && (
          <>
            {versionInfo?.note && <div className="note-box">{versionInfo.note}</div>}

            {dimension !== 1 && (
              <div>
                <div className="sec-head">
                  <span className="sec-title">{dimension === 0 ? 'Y-Level Slice' : 'Nether Y-Level'}</span>
                </div>
                {dimension === 0 && (
                  <div className="depth-row">
                    {DEPTH_PRESETS.map((pr) => (
                      <button
                        key={pr.label}
                        className={`depth-btn${blockY === pr.y ? ' active' : ''}`}
                        onClick={() => onBlockYChange(pr.y)}
                        title={pr.hint}
                      >
                        <img src={pr.icon} alt="" className="pixel-img" />
                        {pr.label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="slider-row">
                  <input
                    type="range"
                    min={dimension === 0 ? -64 : 0}
                    max={dimension === 0 ? 320 : 128}
                    step={4}
                    value={blockY}
                    onChange={(e) => onBlockYChange(Number(e.target.value))}
                    aria-label="Y coordinate level"
                  />
                  <span className="y-chip">Y {blockY}</span>
                </div>
              </div>
            )}

            <div>
              <div className="sec-head">
                <span className="sec-title">Features</span>
                <div className="sec-actions">
                  <button className="link-btn" onClick={() => onSetStructuresBulk('default')}>Default</button>
                  <button className="link-btn" onClick={() => onSetStructuresBulk('all')}>All</button>
                  <button className="link-btn" onClick={() => onSetStructuresBulk('none')}>None</button>
                </div>
              </div>
              <div className="struct-grid">
                {dimStructures.map((s) => {
                  const avail = isStructAvailable(s.key);
                  const on = enabledStructures[s.key] && avail;
                  return (
                    <button
                      key={s.key}
                      disabled={!avail}
                      className={`struct-btn${on ? ' on' : ''}`}
                      style={{ '--toggle-accent': s.accent } as React.CSSProperties}
                      onClick={() => onToggleStructure(s.key)}
                      title={avail ? s.description : `Unavailable in ${versionInfo?.rawName}`}
                    >
                      <span className="icon-slot">
                        <img src={s.icon} alt="" className="pixel-img" />
                      </span>
                      <span className="struct-name">{s.shortLabel}</span>
                      <span className="struct-dot" />
                    </button>
                  );
                })}
              </div>
              {dimension === 0 && enabledStructures.stronghold && mcVersion >= 2 && (
                <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)', marginTop: 5 }}>
                  Strongholds: {strongholdProgress.loaded} / {mcVersion >= 12 ? 128 : 3}
                </div>
              )}
            </div>

            <div>
              <div className="sec-head">
                <span className="sec-title">Overlays</span>
              </div>
              <div className="overlay-list">
                <OverlaySwitch
                  label="Show Biomes"
                  icon={assetUrl('assets/mc/dim_overworld.png')}
                  on={overlays.showBiomes}
                  onClick={() => onToggleOverlay('showBiomes')}
                />
                <OverlaySwitch
                  label="Biome Borders"
                  icon={assetUrl('assets/mc/map_empty.png')}
                  on={overlays.biomeBorders}
                  onClick={() => onToggleOverlay('biomeBorders')}
                />
                <OverlaySwitch
                  label="Relief Shading"
                  icon={assetUrl('assets/mc/stone_bricks.png')}
                  on={overlays.reliefShading}
                  onClick={() => onToggleOverlay('reliefShading')}
                />
                <OverlaySwitch
                  label="Coordinate Ruler"
                  icon={assetUrl('assets/mc/oak_sign.png')}
                  on={overlays.coordRuler}
                  onClick={() => onToggleOverlay('coordRuler')}
                />
                {dimension === 0 && (
                  <OverlaySwitch
                    label="Slime Chunks"
                    icon={assetUrl('assets/mc/slime_chunk.png')}
                    on={overlays.slimeChunks}
                    onClick={() => onToggleOverlay('slimeChunks')}
                  />
                )}
                <OverlaySwitch
                  label="Chunk Grid (16x16)"
                  icon={assetUrl('assets/mc/crafting_table.png')}
                  on={overlays.chunkGrid}
                  onClick={() => onToggleOverlay('chunkGrid')}
                />
                <OverlaySwitch
                  label="Region Grid (.mca)"
                  icon={assetUrl('assets/mc/cartography.png')}
                  on={overlays.regionGrid}
                  onClick={() => onToggleOverlay('regionGrid')}
                />
                {dimension !== 1 && (
                  <OverlaySwitch
                    label={dimension === -1 ? 'Portal Grid (16)' : 'Nether Grid (128)'}
                    icon={assetUrl('assets/mc/obsidian.png')}
                    on={overlays.netherGrid}
                    onClick={() => onToggleOverlay('netherGrid')}
                  />
                )}
                {dimension === 0 && (
                  <>
                    <OverlaySwitch
                      label="Spawn Chunks"
                      icon={assetUrl('assets/mc/spawn.png')}
                      on={overlays.spawnChunks}
                      onClick={() => onToggleOverlay('spawnChunks')}
                    />
                    {mcVersion >= 12 && (
                      <OverlaySwitch
                        label="Stronghold Rings"
                        icon={assetUrl('assets/mc/stronghold.png')}
                        on={overlays.strongholdRings}
                        onClick={() => onToggleOverlay('strongholdRings')}
                      />
                    )}
                  </>
                )}
                <OverlaySwitch
                  label="Framed Icons"
                  icon={assetUrl('assets/mc/banner.png')}
                  on={overlays.framedIcons}
                  onClick={() => onToggleOverlay('framedIcons')}
                />
                <OverlaySwitch
                  label="Text Labels"
                  icon={assetUrl('assets/mc/book.png')}
                  on={overlays.showLabels}
                  onClick={() => onToggleOverlay('showLabels')}
                />
              </div>
            </div>

            <div>
              <div className="sec-head">
                <span className="sec-title">Biome Palette</span>
              </div>
              <div className="palette-row">
                {(['atlas', 'cubiomes', 'ingame'] as PaletteId[]).map((pid) => (
                  <button
                    key={pid}
                    className={`palette-btn${palette === pid ? ' active' : ''}`}
                    onClick={() => onPaletteChange(pid)}
                  >
                    {pid === 'atlas' ? 'Classic' : pid === 'cubiomes' ? 'Cubiomes' : 'In-Game'}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'biomes' && (
          <>
            {biomeStats.length > 0 && (
              <div>
                <div className="sec-head">
                  <span className="sec-title">Viewport Share</span>
                </div>
                <div className="biome-stats">
                  {biomeStats.map((st) => (
                    <div key={st.id} className="stat-row">
                      <span className="biome-swatch" style={{ background: st.color, width: 10, height: 10 }} />
                      <span style={{ width: 112, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {st.label}
                      </span>
                      <span className="stat-bar-bg">
                        <span className="stat-bar-fill" style={{ display: 'block', width: `${st.percent}%`, background: st.color }} />
                      </span>
                      <span className="mono" style={{ fontSize: 10, width: 28, textAlign: 'right', color: 'var(--text-2)' }}>
                        {st.percent}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="search-wrap">
              <Search size={13} />
              <input
                className="field search-field"
                type="text"
                placeholder="Search biomes"
                value={biomeQuery}
                onChange={(e) => setBiomeQuery(e.target.value)}
              />
              {biomeQuery && (
                <button className="seed-clear" onClick={() => setBiomeQuery('')} aria-label="Clear search">
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="sec-head" style={{ marginBottom: 0 }}>
              <span className="sec-title">
                {highlightedBiomes.size > 0 ? `${highlightedBiomes.size} Highlighted` : 'Highlight Biomes'}
              </span>
              {highlightedBiomes.size > 0 && (
                <button className="link-btn" onClick={onClearHighlightedBiomes}>Clear</button>
              )}
            </div>

            <div className="biome-list">
              {filteredBiomes.map((b) => {
                const selected = highlightedBiomes.has(b.id);
                const swatch = getBiomeColorHex(b.id, palette, cubiomesColors);
                return (
                  <button
                    key={b.id}
                    className={`biome-row${selected ? ' selected' : ''}`}
                    onClick={() => onToggleHighlightBiome(b.id)}
                  >
                    <span className="biome-swatch" style={{ background: swatch }} />
                    <span className="biome-label">{b.label}</span>
                    {b.dimension === 'underground' && (
                      <span className="mono" style={{ fontSize: 9.5, color: 'var(--gold)' }}>CAVE</span>
                    )}
                    <span className="biome-id">#{b.id}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {tab === 'finder' && (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <select
                className="field"
                value={finderFilter}
                onChange={(e) => setFinderFilter(e.target.value as 'all' | StructureKey)}
                aria-label="Filter structure type"
              >
                <option value="all">All discovered structures</option>
                {dimStructures
                  .filter((s) => isStructAvailable(s.key))
                  .map((s) => (
                    <option key={s.key} value={s.key}>{s.label}</option>
                  ))}
              </select>

              <div className="grid-2">
                <button
                  className={`btn btn-sm${finderOrigin === 'camera' ? ' btn-active' : ''}`}
                  onClick={() => setFinderOrigin('camera')}
                >
                  From Center
                </button>
                <button
                  className={`btn btn-sm${finderOrigin === 'spawn' ? ' btn-active' : ''}`}
                  disabled={dimension !== 0}
                  onClick={() => setFinderOrigin('spawn')}
                >
                  From Spawn
                </button>
              </div>

              <button
                className="btn btn-primary btn-sm"
                disabled={scanning}
                onClick={() => onScanWider(dimension === -1 ? 1500 : 4000)}
              >
                <Compass size={13} />
                {scanning ? 'Scanning...' : `Scan +/- ${dimension === -1 ? '1,500' : '4,000'} blocks`}
              </button>
            </div>

            {finderList.length === 0 ? (
              <div className="empty-box">No structures cached in this area. Pan the map or run a scan.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {finderList.map(({ pt, dist, dir }) => {
                  const meta = STRUCTURE_MAP[pt.key];
                  const isVisited = visitedIds.has(pt.id);
                  return (
                    <div key={pt.id} className={`item-card${isVisited ? ' visited' : ''}`}>
                      <span className="icon-slot">
                        <img src={meta.icon} alt="" className="pixel-img" />
                      </span>
                      <div
                        className="item-main"
                        onClick={() => {
                          onJumpTo(pt.x, pt.z, Math.max(0.25, dimension === 1 ? 0.12 : 0.25));
                          onSelectStructure(pt);
                        }}
                      >
                        <div className="item-title">
                          <span>{pt.index ? `${meta.shortLabel} #${pt.index}` : meta.label}</span>
                          {isVisited && <Check size={11} color="#3d9a3b" />}
                        </div>
                        <div className="item-sub">
                          {formatCoord(pt.x)}, {formatCoord(pt.z)}
                          {pt.ring ? ` · R${pt.ring}` : ''}
                        </div>
                      </div>
                      <div className="item-dist">
                        <div>{Math.round(dist).toLocaleString()}m</div>
                        <div className="item-dir">{dir}</div>
                      </div>
                      <button
                        className="btn btn-sm btn-icon"
                        title="Copy /tp command"
                        onClick={() => onCopyText(`/tp @s ${pt.x} ~ ${pt.z}`, 'Copied /tp')}
                      >
                        <Copy size={11} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === 'pins' && (
          <>
            <form className="wp-form" onSubmit={handleSubmitWp}>
              <div className="sec-head" style={{ marginBottom: 0 }}>
                <span className="sec-title">Add Waypoint</span>
                <button
                  type="button"
                  className={`btn btn-sm${pinMode ? ' btn-active' : ''}`}
                  onClick={onTogglePinMode}
                >
                  <MapPin size={11} />
                  {pinMode ? 'Click map' : 'Pick'}
                </button>
              </div>
              <input
                className="field"
                type="text"
                placeholder="Label"
                value={wpName}
                onChange={(e) => setWpName(e.target.value)}
              />
              <div className="grid-2">
                <input
                  className="field mono"
                  type="number"
                  placeholder={`X (${Math.round(cameraCenter.x)})`}
                  value={wpX}
                  onChange={(e) => setWpX(e.target.value)}
                />
                <input
                  className="field mono"
                  type="number"
                  placeholder={`Z (${Math.round(cameraCenter.z)})`}
                  value={wpZ}
                  onChange={(e) => setWpZ(e.target.value)}
                />
              </div>
              <div className="icon-picker">
                {WAYPOINT_ICONS.map((ic) => (
                  <button
                    key={ic.id}
                    type="button"
                    title={ic.label}
                    className={`icon-pick${wpIcon === ic.icon ? ' active' : ''}`}
                    onClick={() => setWpIcon(ic.icon)}
                  >
                    <img src={ic.icon} alt="" className="pixel-img" />
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 5 }}>
                {WAYPOINT_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    className={`color-pick${wpColor === col ? ' active' : ''}`}
                    style={{ background: col }}
                    onClick={() => setWpColor(col)}
                    aria-label={col}
                  />
                ))}
              </div>
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={12} /> Save Waypoint
              </button>
            </form>

            <div className="grid-2">
              <button className="btn btn-sm" onClick={onExportWaypoints}>
                <Download size={12} /> Export JSON
              </button>
              <button className="btn btn-sm" onClick={() => importRef.current?.click()}>
                <Upload size={12} /> Import JSON
              </button>
              <input
                ref={importRef}
                type="file"
                accept=".json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportWaypoints(f);
                  e.target.value = '';
                }}
              />
            </div>

            {dimWaypoints.length === 0 ? (
              <div className="empty-box">No waypoints in this dimension for this seed.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {dimWaypoints.map((wp) => (
                  <div key={wp.id} className="item-card">
                    <span className="icon-slot" style={{ borderColor: wp.color }}>
                      <img src={wp.icon} alt="" className="pixel-img" />
                    </span>
                    <div className="item-main" onClick={() => onJumpTo(wp.x, wp.z)}>
                      <div className="item-title" style={{ color: wp.color }}>{wp.name}</div>
                      <div className="item-sub">{formatCoord(wp.x)}, {formatCoord(wp.z)}</div>
                    </div>
                    <button
                      className="btn btn-sm btn-icon"
                      title="Copy /tp"
                      onClick={() => onCopyText(`/tp @s ${wp.x} ~ ${wp.z}`, 'Copied /tp')}
                    >
                      <Copy size={11} />
                    </button>
                    <button
                      className="btn btn-sm btn-icon btn-danger"
                      title="Delete"
                      onClick={() => onDeleteWaypoint(wp.id)}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
    </>
  );
}

function OverlaySwitch({
  label,
  icon,
  on,
  onClick,
}: {
  label: string;
  icon: string;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button className={`overlay-btn${on ? ' on' : ''}`} onClick={onClick} type="button">
      <span className="overlay-left">
        <img src={icon} alt="" className="pixel-img" />
        <span>{label}</span>
      </span>
      <span className="toggle-track" />
    </button>
  );
}
