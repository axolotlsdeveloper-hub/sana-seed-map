import { Check, Copy, MapPin, Navigation, Trash2, X } from 'lucide-react';
import { STRUCTURE_MAP } from '../engine/metadata';
import { blockDistance, cardinalDirection, formatCoord } from '../engine/seed';
import type { StructurePoint, Waypoint } from '../engine/types';

interface InspectorCardProps {
  structure: StructurePoint | null;
  waypoint: Waypoint | null;
  spawnPoint: { x: number; z: number };
  visited: boolean;
  onToggleVisited: (id: string) => void;
  onPromoteToWaypoint: (pt: StructurePoint) => void;
  onDeleteWaypoint: (id: string) => void;
  onJumpLinkedPortal: (dim: 0 | -1, x: number, z: number) => void;
  onCopyText: (text: string, label: string) => void;
  onClose: () => void;
}

export function InspectorCard({
  structure,
  waypoint,
  spawnPoint,
  visited,
  onToggleVisited,
  onPromoteToWaypoint,
  onDeleteWaypoint,
  onJumpLinkedPortal,
  onCopyText,
  onClose,
}: InspectorCardProps) {
  if (!structure && !waypoint) return null;

  const isWp = !!waypoint;
  const x = isWp ? waypoint!.x : structure!.x;
  const z = isWp ? waypoint!.z : structure!.z;
  const dim = isWp ? waypoint!.dimension : structure!.dimension;
  const cx = Math.floor(x / 16);
  const cz = Math.floor(z / 16);
  const rx = Math.floor(x / 512);
  const rz = Math.floor(z / 512);
  const distSpawn = Math.round(blockDistance(spawnPoint.x, spawnPoint.z, x, z));
  const dirSpawn = cardinalDirection(x - spawnPoint.x, z - spawnPoint.z);
  const meta = structure ? STRUCTURE_MAP[structure.key] : null;
  const title = isWp
    ? waypoint!.name
    : structure!.index
      ? `${meta!.label} #${structure!.index}`
      : meta!.label;
  const subtitle = isWp ? 'Waypoint' : structure!.note || meta!.description;
  const icon = isWp ? waypoint!.icon : meta!.icon;
  const accent = isWp ? waypoint!.color : meta!.accent;

  const linkedDim = dim === 0 ? -1 : dim === -1 ? 0 : null;
  const linkedX = dim === 0 ? Math.floor(x / 8) : dim === -1 ? x * 8 : 0;
  const linkedZ = dim === 0 ? Math.floor(z / 8) : dim === -1 ? z * 8 : 0;

  return (
    <div className="inspector" role="dialog" aria-label={title}>
      <div className="inspector-head">
        <div className="inspector-icon" style={{ borderColor: accent }}>
          <img src={icon} alt="" className="pixel-img" />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 12.5, color: accent }}>{title}</div>
          <div style={{ fontSize: 10.5, color: 'var(--text-3)' }}>{subtitle}</div>
        </div>
        <button className="btn btn-sm btn-icon" onClick={onClose} aria-label="Close">
          <X size={12} />
        </button>
      </div>

      <div className="inspector-body">
        <div className="grid-2">
          <div className="kv">
            <div className="kv-k">Block (X, Z)</div>
            <div className="kv-v">{formatCoord(x)}, {formatCoord(z)}</div>
          </div>
          <div className="kv">
            <div className="kv-k">Chunk (cx, cz)</div>
            <div className="kv-v">{cx}, {cz}</div>
          </div>
          <div className="kv">
            <div className="kv-k">Region</div>
            <div className="kv-v">r.{rx}.{rz}.mca</div>
          </div>
          <div className="kv">
            <div className="kv-k">{dim === 0 ? 'From Spawn' : 'From Origin'}</div>
            <div className="kv-v">
              {dim === 0 ? `${distSpawn.toLocaleString()}m ${dirSpawn}` : `${Math.round(Math.hypot(x, z)).toLocaleString()}m`}
            </div>
          </div>
        </div>

        {linkedDim !== null && (
          <button
            className="kv"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              cursor: 'pointer',
              textAlign: 'left',
              width: '100%',
            }}
            onClick={() => onJumpLinkedPortal(linkedDim, linkedX, linkedZ)}
          >
            <span>
              <span className="kv-k" style={{ display: 'block' }}>
                {linkedDim === -1 ? 'Linked Nether (1:8)' : 'Linked Overworld (8:1)'}
              </span>
              <span className="kv-v" style={{ display: 'block' }}>
                {formatCoord(linkedX)}, {formatCoord(linkedZ)}
              </span>
            </span>
            <Navigation size={13} color="var(--text-2)" />
          </button>
        )}

        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          <button
            className="btn btn-primary btn-sm"
            style={{ flex: 1 }}
            onClick={() => onCopyText(`/tp @s ${x} ~ ${z}`, 'Copied /tp')}
          >
            <Copy size={11} /> Copy /tp
          </button>
          <button className="btn btn-sm" onClick={() => onCopyText(`${x} ${z}`, 'Copied coordinates')}>
            X Z
          </button>
          {!isWp && structure && (
            <>
              <button
                className={`btn btn-sm${visited ? ' btn-active' : ''}`}
                onClick={() => onToggleVisited(structure.id)}
              >
                <Check size={11} /> {visited ? 'Done' : 'Mark'}
              </button>
              <button
                className="btn btn-sm btn-icon"
                onClick={() => onPromoteToWaypoint(structure)}
                title="Save as waypoint"
              >
                <MapPin size={11} />
              </button>
            </>
          )}
          {isWp && waypoint && (
            <button className="btn btn-sm btn-danger" onClick={() => onDeleteWaypoint(waypoint.id)}>
              <Trash2 size={11} /> Delete
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
