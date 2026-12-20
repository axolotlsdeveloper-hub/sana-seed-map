import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Dices,
  Download,
  FolderOpen,
  Keyboard,
  Link2,
  MapPin,
  Maximize2,
  Minimize2,
  Moon,
  MoreVertical,
  Navigation,
  PanelLeft,
  Ruler,
  Share2,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { DIMENSIONS, MC_VERSIONS } from '../engine/metadata';
import { assetUrl } from '../engine/paths';
import type { ParsedSeed } from '../engine/seed';
import type { DimensionId, SavedSeedEntry, SeedBookmark, ThemeId } from '../engine/types';

interface TopBarProps {
  seedInput: string;
  parsedSeed: ParsedSeed;
  onSeedInputChange: (val: string) => void;
  onRandomSeed: () => void;
  onLoadLevelDat: (file: File) => void;
  onSelectHistorySeed: (entry: SavedSeedEntry) => void;
  onClearHistory: () => void;
  seedHistory: SavedSeedEntry[];
  bookmarks: SeedBookmark[];
  onSaveBookmark: (label: string, note: string) => void;
  onSelectBookmark: (bm: SeedBookmark) => void;
  onDeleteBookmark: (id: string) => void;
  mcVersion: number;
  onMcVersionChange: (mc: number) => void;
  dimension: DimensionId;
  onDimensionChange: (dim: DimensionId, linkCoords: boolean) => void;
  linkPortalCoords: boolean;
  onToggleLinkPortalCoords: () => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  pinMode: boolean;
  onTogglePinMode: () => void;
  measureMode: boolean;
  onToggleMeasureMode: () => void;
  expanded: boolean;
  onToggleExpanded: () => void;
  onOpenGoto: () => void;
  onOpenShortcuts: () => void;
  onShareLink: () => void;
  onExportPng: () => void;
  theme: ThemeId;
  onToggleTheme: () => void;
  onCopyText: (text: string, label: string) => void;
}

const GROUPS = Array.from(new Set(MC_VERSIONS.map((v) => v.group)));

export function TopBar(props: TopBarProps) {
  const {
    seedInput,
    parsedSeed,
    onSeedInputChange,
    onRandomSeed,
    onLoadLevelDat,
    onSelectHistorySeed,
    onClearHistory,
    seedHistory,
    bookmarks,
    onSaveBookmark,
    onSelectBookmark,
    onDeleteBookmark,
    mcVersion,
    onMcVersionChange,
    dimension,
    onDimensionChange,
    linkPortalCoords,
    onToggleLinkPortalCoords,
    sidebarOpen,
    onToggleSidebar,
    pinMode,
    onTogglePinMode,
    measureMode,
    onToggleMeasureMode,
    expanded,
    onToggleExpanded,
    onOpenGoto,
    onOpenShortcuts,
    onShareLink,
    onExportPng,
    theme,
    onToggleTheme,
    onCopyText,
  } = props;

  const [draft, setDraft] = useState(seedInput);
  const [seedsOpen, setSeedsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [seedsTab, setSeedsTab] = useState<'saved' | 'recent'>('saved');
  const [bmLabel, setBmLabel] = useState('');
  const [bmNote, setBmNote] = useState('');
  const [copied, setCopied] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(seedInput);
  }, [seedInput]);

  useEffect(() => {
    if (!seedsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setSeedsOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [seedsOpen]);

  const commitDraft = () => {
    const trimmed = draft.trim();
    if (trimmed !== seedInput) {
      onSeedInputChange(trimmed || '0');
    }
  };

  const handleCopySeed = () => {
    onCopyText(parsedSeed.numericString, 'Seed copied');
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const handleSaveBm = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveBookmark(bmLabel.trim() || `Seed ${parsedSeed.numericString.slice(0, 8)}`, bmNote.trim());
    setBmLabel('');
    setBmNote('');
  };

  return (
    <>
      <header className="topbar">
        <div className="topbar-row-1">
          <button
            className={`btn btn-icon${sidebarOpen ? ' btn-active' : ''}`}
            onClick={onToggleSidebar}
            title="Toggle controls"
            aria-label="Toggle controls"
          >
            <PanelLeft size={16} />
          </button>

          <a className="brand" href="#top" onClick={(e) => e.preventDefault()}>
            <span className="brand-box">
              <img src={assetUrl('assets/mc/dim_overworld.png')} alt="Sana Seed Map" className="pixel-img" />
            </span>
            <span className="brand-text">
              <span className="brand-title" style={{ display: 'block' }}>Sana Seed Map</span>
              <span className="brand-sub" style={{ display: 'block' }}>Java Edition</span>
            </span>
          </a>

          <span className="vsep" />

          <div className="seed-group">
            <div className="seed-wrap">
              <span className="seed-prefix">Seed</span>
              <input
                className="seed-input"
                type="text"
                inputMode="text"
                value={draft}
                placeholder="Number or text"
                aria-label="World seed"
                spellCheck={false}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commitDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitDraft();
                    (e.target as HTMLInputElement).blur();
                  } else if (e.key === 'Escape') {
                    setDraft(seedInput);
                    (e.target as HTMLInputElement).blur();
                  }
                }}
              />
              {draft && (
                <button className="seed-clear" title="Clear seed" aria-label="Clear seed" onClick={() => setDraft('')}>
                  <X size={12} />
                </button>
              )}
            </div>

            {parsedSeed.isText && (
              <span className="hash-chip mono desktop-only" title={`Java hashCode: ${parsedSeed.numericString}`}>
                ={parsedSeed.numericString}
              </span>
            )}

            <input
              ref={fileRef}
              type="file"
              accept=".dat"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onLoadLevelDat(f);
                e.target.value = '';
              }}
            />

            <button
              className="btn btn-icon desktop-only"
              onClick={() => fileRef.current?.click()}
              title="Load seed from level.dat"
              aria-label="Load level.dat"
            >
              <FolderOpen size={14} />
            </button>

            <button
              className="btn btn-icon desktop-only"
              onClick={handleCopySeed}
              title="Copy numeric seed"
              aria-label="Copy seed"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
            </button>

            <button className="btn btn-primary" onClick={onRandomSeed} title="Random seed (R)" aria-label="Random seed">
              <Dices size={15} />
              <span className="hide-mid hide-narrow">Random</span>
            </button>

            <div style={{ position: 'relative' }} className="desktop-only" ref={popRef}>
              <button
                className={`btn btn-icon${seedsOpen ? ' btn-active' : ''}`}
                onClick={() => setSeedsOpen((v) => !v)}
                title="Saved seeds and history"
                aria-label="Seeds manager"
              >
                <Bookmark size={14} />
              </button>
              {seedsOpen && (
                <div className="popover">
                  <div className="grid-2">
                    <button
                      className={`btn btn-sm${seedsTab === 'saved' ? ' btn-active' : ''}`}
                      onClick={() => setSeedsTab('saved')}
                    >
                      Saved ({bookmarks.length})
                    </button>
                    <button
                      className={`btn btn-sm${seedsTab === 'recent' ? ' btn-active' : ''}`}
                      onClick={() => setSeedsTab('recent')}
                    >
                      Recent ({seedHistory.length})
                    </button>
                  </div>

                  {seedsTab === 'saved' ? (
                    <>
                      <form onSubmit={handleSaveBm} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <input
                          className="field"
                          type="text"
                          placeholder="Bookmark name"
                          value={bmLabel}
                          onChange={(e) => setBmLabel(e.target.value)}
                        />
                        <input
                          className="field"
                          type="text"
                          placeholder="Optional note"
                          value={bmNote}
                          onChange={(e) => setBmNote(e.target.value)}
                        />
                        <button type="submit" className="btn btn-primary btn-sm">
                          Save Current Seed
                        </button>
                      </form>
                      {bookmarks.length === 0 ? (
                        <div className="empty-box">No bookmarked seeds yet.</div>
                      ) : (
                        bookmarks.map((bm) => {
                          const vLabel = MC_VERSIONS.find((v) => v.id === bm.mcVersion)?.rawName ?? '1.21.4';
                          return (
                            <div key={bm.id} className="item-card">
                              <div
                                className="item-main"
                                onClick={() => {
                                  onSelectBookmark(bm);
                                  setSeedsOpen(false);
                                }}
                              >
                                <div className="item-title">{bm.label}</div>
                                <div className="item-sub">
                                  {bm.numericSeed} · {vLabel}
                                </div>
                              </div>
                              <button
                                className="btn btn-sm btn-icon btn-danger"
                                onClick={() => onDeleteBookmark(bm.id)}
                                aria-label="Delete bookmark"
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </>
                  ) : (
                    <>
                      {seedHistory.length > 0 && (
                        <button
                          className="link-btn"
                          style={{ alignSelf: 'flex-end' }}
                          onClick={() => {
                            onClearHistory();
                            setSeedsOpen(false);
                          }}
                        >
                          Clear history
                        </button>
                      )}
                      {seedHistory.length === 0 ? (
                        <div className="empty-box">No recent seeds yet.</div>
                      ) : (
                        seedHistory.map((h) => {
                          const vLabel = MC_VERSIONS.find((v) => v.id === h.mcVersion)?.rawName ?? '1.21.4';
                          return (
                            <button
                              key={`${h.numericSeed}:${h.mcVersion}`}
                              className="history-btn"
                              onClick={() => {
                                onSelectHistorySeed(h);
                                setSeedsOpen(false);
                              }}
                            >
                              <span className="mono" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {h.seedInput}
                              </span>
                              <span className="mono" style={{ fontSize: 10, color: 'var(--text-3)' }}>
                                {vLabel}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            <button
              className="btn btn-icon mobile-only"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            <button
              className="btn btn-icon mobile-only"
              onClick={() => setMoreOpen(true)}
              aria-label="More actions"
            >
              <MoreVertical size={15} />
            </button>
          </div>
        </div>

        <span className="vsep" />

        <div className="topbar-row-2">
          <select
            className="version-select"
            value={mcVersion}
            onChange={(e) => onMcVersionChange(Number(e.target.value))}
            aria-label="Minecraft Java Edition version"
          >
            {GROUPS.map((grp) => (
              <optgroup key={grp} label={grp}>
                {MC_VERSIONS.filter((v) => v.group === grp).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <div className="dim-group" role="group" aria-label="Dimension">
            {DIMENSIONS.map((d) => (
              <button
                key={d.id}
                className={`dim-btn${dimension === d.id ? ' active' : ''}`}
                onClick={() => onDimensionChange(d.id, linkPortalCoords)}
                title={`${d.label}${d.id === 0 ? ' (O)' : d.id === -1 ? ' (N)' : ' (E)'}`}
                aria-label={d.label}
              >
                <img src={d.icon} alt="" className="pixel-img" />
                <span className="hide-narrow">{d.short}</span>
              </button>
            ))}
          </div>

          <button
            className={`btn btn-icon desktop-only${linkPortalCoords ? ' btn-active' : ''}`}
            onClick={onToggleLinkPortalCoords}
            title="Link 1:8 coordinates between Overworld and Nether"
            aria-label="Link portal coordinates"
          >
            <Link2 size={14} />
          </button>

          <span className="spacer desktop-only" />

          <button
            className={`btn btn-icon desktop-only${measureMode ? ' btn-active' : ''}`}
            onClick={onToggleMeasureMode}
            title="Measure distance ruler (M)"
            aria-label="Measure distance"
          >
            <Ruler size={14} />
          </button>

          <button
            className={`btn btn-icon desktop-only${pinMode ? ' btn-active' : ''}`}
            onClick={onTogglePinMode}
            title="Drop custom waypoint on map"
            aria-label="Add waypoint"
          >
            <MapPin size={14} />
          </button>

          <button className="btn btn-icon desktop-only" onClick={onShareLink} title="Copy shareable URL" aria-label="Share link">
            <Share2 size={14} />
          </button>

          <button className="btn btn-icon desktop-only" onClick={onExportPng} title="Export map as PNG" aria-label="Export PNG">
            <Download size={14} />
          </button>

          <button
            className="btn btn-icon desktop-only"
            onClick={onToggleExpanded}
            title={expanded ? 'Exit expanded view (T)' : 'Expand map fullscreen (T)'}
            aria-label="Toggle expanded view"
          >
            {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>

          <button className="btn btn-icon desktop-only" onClick={onOpenShortcuts} title="Keyboard shortcuts (?)" aria-label="Shortcuts">
            <Keyboard size={14} />
          </button>

          <button
            className="btn btn-icon desktop-only"
            onClick={onToggleTheme}
            title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </header>

      {moreOpen && (
        <div className="modal-bg" onMouseDown={() => setMoreOpen(false)}>
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span>Tools &amp; Seeds</span>
              <button className="btn btn-sm btn-icon" onClick={() => setMoreOpen(false)} aria-label="Close">
                <X size={14} />
              </button>
            </div>
            <div className="modal-body">
              <div className="mobile-menu-grid">
                <button
                  className="btn"
                  onClick={() => {
                    setMoreOpen(false);
                    fileRef.current?.click();
                  }}
                >
                  <FolderOpen size={15} /> Load level.dat
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    handleCopySeed();
                    setMoreOpen(false);
                  }}
                >
                  <Copy size={15} /> Copy Seed
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenGoto();
                  }}
                >
                  <Navigation size={15} /> Go to X, Z
                </button>
                <button
                  className={`btn${linkPortalCoords ? ' btn-active' : ''}`}
                  onClick={() => {
                    onToggleLinkPortalCoords();
                    setMoreOpen(false);
                  }}
                >
                  <Link2 size={15} /> 1:8 Portal Link
                </button>
                <button
                  className={`btn${measureMode ? ' btn-active' : ''}`}
                  onClick={() => {
                    onToggleMeasureMode();
                    setMoreOpen(false);
                  }}
                >
                  <Ruler size={15} /> Measure Dist
                </button>
                <button
                  className={`btn${pinMode ? ' btn-active' : ''}`}
                  onClick={() => {
                    onTogglePinMode();
                    setMoreOpen(false);
                  }}
                >
                  <MapPin size={15} /> Drop Pin
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    onShareLink();
                    setMoreOpen(false);
                  }}
                >
                  <Share2 size={15} /> Share URL
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    onExportPng();
                    setMoreOpen(false);
                  }}
                >
                  <Download size={15} /> Export PNG
                </button>
                <button
                  className={`btn${expanded ? ' btn-active' : ''}`}
                  onClick={() => {
                    onToggleExpanded();
                    setMoreOpen(false);
                  }}
                >
                  {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />} Fullscreen
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenShortcuts();
                  }}
                >
                  <Keyboard size={15} /> Shortcuts
                </button>
              </div>

              <div className="ctx-sep" />

              <div className="sec-head" style={{ marginBottom: 0 }}>
                <span className="sec-title">Save / Load Seed</span>
              </div>
              <form
                onSubmit={(e) => {
                  handleSaveBm(e);
                }}
                style={{ display: 'flex', gap: 6 }}
              >
                <input
                  className="field"
                  type="text"
                  placeholder="Bookmark name"
                  value={bmLabel}
                  onChange={(e) => setBmLabel(e.target.value)}
                />
                <button type="submit" className="btn btn-primary">Save</button>
              </form>

              {bookmarks.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {bookmarks.map((bm) => (
                    <div key={bm.id} className="item-card">
                      <div
                        className="item-main"
                        onClick={() => {
                          onSelectBookmark(bm);
                          setMoreOpen(false);
                        }}
                      >
                        <div className="item-title">{bm.label}</div>
                        <div className="item-sub">{bm.numericSeed}</div>
                      </div>
                      <button
                        className="btn btn-sm btn-icon btn-danger"
                        onClick={() => onDeleteBookmark(bm.id)}
                        aria-label="Delete bookmark"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {seedHistory.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div className="sec-head" style={{ marginBottom: 0 }}>
                    <span className="sec-title">Recent</span>
                    <button className="link-btn" onClick={onClearHistory}>Clear</button>
                  </div>
                  {seedHistory.slice(0, 6).map((h) => (
                    <button
                      key={`${h.numericSeed}:${h.mcVersion}`}
                      className="history-btn"
                      onClick={() => {
                        onSelectHistorySeed(h);
                        setMoreOpen(false);
                      }}
                    >
                      <span className="mono" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {h.seedInput}
                      </span>
                      <span className="mono" style={{ fontSize: 10, color: 'var(--text-3)' }}>
                        {MC_VERSIONS.find((v) => v.id === h.mcVersion)?.rawName ?? '1.21.4'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
