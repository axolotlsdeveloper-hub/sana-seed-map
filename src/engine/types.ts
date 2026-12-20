export type DimensionId = 0 | -1 | 1;

export type PaletteId = 'atlas' | 'cubiomes' | 'ingame';

export type ThemeId = 'dark' | 'light';

export type StructureKey =
  | 'spawn'
  | 'stronghold'
  | 'village'
  | 'pillager_outpost'
  | 'desert_pyramid'
  | 'jungle_pyramid'
  | 'swamp_hut'
  | 'igloo'
  | 'monument'
  | 'mansion'
  | 'ruined_portal'
  | 'ruined_portal_nether'
  | 'ancient_city'
  | 'trail_ruins'
  | 'trial_chambers'
  | 'shipwreck'
  | 'ocean_ruin'
  | 'buried_treasure'
  | 'mineshaft'
  | 'desert_well'
  | 'amethyst_geode'
  | 'fortress'
  | 'bastion_remnant'
  | 'end_city'
  | 'end_gateway';

export interface StructureMeta {
  key: StructureKey;
  cubiomesId: number;
  label: string;
  shortLabel: string;
  dimension: DimensionId;
  icon: string;
  accent: string;
  category: 'major' | 'common' | 'ocean' | 'underground' | 'nether' | 'end';
  defaultEnabled: boolean;
  minZoom: number;
  description: string;
  minMc?: number;
}

export interface StructurePoint {
  id: string;
  key: StructureKey;
  x: number;
  z: number;
  dimension: DimensionId;
  ring?: number;
  index?: number;
  note?: string;
  biomeId?: number;
}

export interface Waypoint {
  id: string;
  name: string;
  x: number;
  z: number;
  y?: number;
  dimension: DimensionId;
  icon: string;
  color: string;
  note?: string;
  createdAt: number;
}

export interface McVersionInfo {
  id: number;
  rawName: string;
  label: string;
  group: 'Modern (1.18–1.21)' | 'Aquatic–Caves (1.13–1.17)' | 'Classic (1.7–1.12)' | 'Legacy (Beta–1.6)';
  note?: string;
}

export interface MapOverlays {
  showBiomes: boolean;
  biomeBorders: boolean;
  reliefShading: boolean;
  chunkGrid: boolean;
  regionGrid: boolean;
  coordRuler: boolean;
  slimeChunks: boolean;
  spawnChunks: boolean;
  strongholdRings: boolean;
  netherGrid: boolean;
  framedIcons: boolean;
  showLabels: boolean;
}

export interface BiomeMeta {
  id: number;
  slug: string;
  label: string;
  dimension: DimensionId | 'underground';
  atlasHex: string;
  ingameHex: string;
}

export interface HoverInfo {
  blockX: number;
  blockZ: number;
  chunkX: number;
  chunkZ: number;
  chunkOffsetX: number;
  chunkOffsetZ: number;
  regionX: number;
  regionZ: number;
  biomeId: number;
  biomeLabel: string;
  biomeSlug: string;
  biomeColor: string;
  isSlime: boolean;
  distFromSpawn: number;
  distFromOrigin: number;
}

export interface SavedSeedEntry {
  seedInput: string;
  numericSeed: string;
  mcVersion: number;
  savedAt: number;
}

export interface SeedBookmark {
  id: string;
  label: string;
  seedInput: string;
  numericSeed: string;
  mcVersion: number;
  note: string;
  createdAt: number;
}

export interface MeasurePoint {
  x: number;
  z: number;
}

export interface BiomeStatEntry {
  id: number;
  label: string;
  color: string;
  percent: number;
}
