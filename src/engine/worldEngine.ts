import BiomeWorker from './biomeWorker?worker';
import { assetUrl } from './paths';
import type { DimensionId, StructureKey, StructurePoint } from './types';

export interface EngineMeta {
  colors: Uint8Array;
  regionSizes: Record<number, Record<number, number>>;
}

export interface TileResult {
  scale: 1 | 4 | 16 | 64 | 256;
  tileX: number;
  tileZ: number;
  size: number;
  biomes: Int32Array;
}

export interface SpawnResult {
  x: number;
  z: number;
  biomeId: number;
}

export class WorldEngine {
  private tileWorkers: Worker[] = [];
  private tileBusy: boolean[] = [];
  private structWorker: Worker;
  private strongholdWorker: Worker;
  private metaPromise: Promise<EngineMeta>;
  private resolveMeta!: (m: EngineMeta) => void;
  private meta: EngineMeta | null = null;

  private nextJobId = 1;
  private pendingTiles = new Map<number, { resolve: (t: TileResult) => void; key: string }>();
  private pendingSpawns = new Map<number, (s: SpawnResult) => void>();
  private pendingStructs = new Map<number, (pts: StructurePoint[]) => void>();
  private strongholdListener: ((pts: StructurePoint[], done: boolean) => void) | null = null;
  private activeStrongholdJob = 0;

  private queue: Array<{
    key: string;
    msg: Record<string, unknown>;
    priority: number;
    jobId: number;
  }> = [];
  private queuedKeys = new Set<string>();
  private inFlightKeys = new Set<string>();

  constructor() {
    const wasmUrl = new URL(assetUrl('wasm/seed_engine.wasm'), window.location.href).href;
    this.metaPromise = new Promise<EngineMeta>((res) => {
      this.resolveMeta = res;
    });

    const poolSize = Math.min(4, Math.max(2, (navigator.hardwareConcurrency || 4) - 1));
    for (let i = 0; i < poolSize; i++) {
      const w = new BiomeWorker();
      this.tileWorkers.push(w);
      this.tileBusy.push(false);
      w.onmessage = (ev) => this.handleTileWorkerMessage(i, ev.data);
      w.postMessage({ type: 'init', wasmUrl });
    }

    this.structWorker = new BiomeWorker();
    this.structWorker.onmessage = (ev) => this.handleStructWorkerMessage(ev.data);
    this.structWorker.postMessage({ type: 'init', wasmUrl });

    this.strongholdWorker = new BiomeWorker();
    this.strongholdWorker.onmessage = (ev) => this.handleStrongholdMessage(ev.data);
    this.strongholdWorker.postMessage({ type: 'init', wasmUrl });
  }

  getMeta(): Promise<EngineMeta> {
    return this.metaPromise;
  }

  getRegionSize(mc: number, cubiomesId: number): number {
    if (!this.meta || cubiomesId < 0) return -1;
    return this.meta.regionSizes[mc]?.[cubiomesId] ?? 0;
  }

  isStructureAvailable(mc: number, cubiomesId: number, minMc?: number): boolean {
    if (cubiomesId < 0) {
      return minMc === undefined || mc >= minMc;
    }
    if (!this.meta) return minMc === undefined || mc >= minMc;
    return (this.meta.regionSizes[mc]?.[cubiomesId] ?? 0) > 0;
  }

  private handleTileWorkerMessage(workerIdx: number, data: { type: string; [k: string]: unknown }): void {
    if (data.type === 'meta') {
      if (!this.meta) {
        this.meta = {
          colors: data.colors as Uint8Array,
          regionSizes: data.regionSizes as Record<number, Record<number, number>>,
        };
        this.resolveMeta(this.meta);
      }
      return;
    }
    if (data.type === 'tile') {
      const jobId = data.jobId as number;
      this.tileBusy[workerIdx] = false;
      const entry = this.pendingTiles.get(jobId);
      if (entry) {
        this.pendingTiles.delete(jobId);
        this.inFlightKeys.delete(entry.key);
        entry.resolve({
          scale: data.scale as 1 | 4 | 16 | 64 | 256,
          tileX: data.tileX as number,
          tileZ: data.tileZ as number,
          size: data.size as number,
          biomes: data.biomes as Int32Array,
        });
      }
      this.pumpQueue();
    }
  }

  private handleStructWorkerMessage(data: { type: string; [k: string]: unknown }): void {
    if (data.type === 'meta') {
      if (!this.meta) {
        this.meta = {
          colors: data.colors as Uint8Array,
          regionSizes: data.regionSizes as Record<number, Record<number, number>>,
        };
        this.resolveMeta(this.meta);
      }
      return;
    }
    if (data.type === 'spawn') {
      const jobId = data.jobId as number;
      const cb = this.pendingSpawns.get(jobId);
      if (cb) {
        this.pendingSpawns.delete(jobId);
        cb({ x: data.x as number, z: data.z as number, biomeId: data.biomeId as number });
      }
      return;
    }
    if (data.type === 'structures') {
      const jobId = data.jobId as number;
      const cb = this.pendingStructs.get(jobId);
      if (cb) {
        this.pendingStructs.delete(jobId);
        cb(data.points as StructurePoint[]);
      }
    }
  }

  private handleStrongholdMessage(data: { type: string; [k: string]: unknown }): void {
    if (data.type === 'strongholds') {
      if ((data.jobId as number) !== this.activeStrongholdJob) return;
      this.strongholdListener?.(data.points as StructurePoint[], data.done as boolean);
    }
  }

  private pumpQueue(): void {
    if (this.queue.length === 0) return;
    this.queue.sort((a, b) => a.priority - b.priority);
    for (let i = 0; i < this.tileWorkers.length && this.queue.length > 0; i++) {
      if (!this.tileBusy[i]) {
        const next = this.queue.shift()!;
        this.queuedKeys.delete(next.key);
        this.inFlightKeys.add(next.key);
        this.tileBusy[i] = true;
        this.tileWorkers[i].postMessage(next.msg);
      }
    }
  }

  requestTile(
    key: string,
    params: {
      mc: number;
      dim: DimensionId;
      seedLo: number;
      seedHi: number;
      scale: 1 | 4 | 16 | 64 | 256;
      tileX: number;
      tileZ: number;
      size: number;
      blockY: number;
    },
    priority: number,
  ): Promise<TileResult> | null {
    if (this.queuedKeys.has(key) || this.inFlightKeys.has(key)) return null;
    const jobId = this.nextJobId++;
    return new Promise<TileResult>((resolve) => {
      this.pendingTiles.set(jobId, { resolve, key });
      this.queuedKeys.add(key);
      this.queue.push({
        key,
        jobId,
        priority,
        msg: { type: 'tile', jobId, ...params },
      });
      this.pumpQueue();
    });
  }

  clearQueuedTiles(): void {
    for (const item of this.queue) {
      this.pendingTiles.delete(item.jobId);
      this.queuedKeys.delete(item.key);
    }
    this.queue.length = 0;
  }

  requestSpawn(mc: number, seedLo: number, seedHi: number): Promise<SpawnResult> {
    const jobId = this.nextJobId++;
    return new Promise<SpawnResult>((resolve) => {
      this.pendingSpawns.set(jobId, resolve);
      this.structWorker.postMessage({ type: 'spawn', jobId, mc, seedLo, seedHi });
    });
  }

  requestStructures(params: {
    mc: number;
    dim: DimensionId;
    seedLo: number;
    seedHi: number;
    structKey: StructureKey;
    cubiomesId: number;
    minBlockX: number;
    maxBlockX: number;
    minBlockZ: number;
    maxBlockZ: number;
  }): Promise<StructurePoint[]> {
    const jobId = this.nextJobId++;
    return new Promise<StructurePoint[]>((resolve) => {
      this.pendingStructs.set(jobId, resolve);
      this.structWorker.postMessage({ type: 'structures', jobId, ...params });
    });
  }

  startStrongholds(
    mc: number,
    seedLo: number,
    seedHi: number,
    seedNumeric: string,
    onBatch: (pts: StructurePoint[], done: boolean) => void,
  ): void {
    const jobId = this.nextJobId++;
    this.activeStrongholdJob = jobId;
    this.strongholdListener = onBatch;
    this.strongholdWorker.postMessage({
      type: 'strongholds',
      jobId,
      mc,
      seedLo,
      seedHi,
      seedNumeric,
    });
  }

  dispose(): void {
    this.tileWorkers.forEach((w) => w.terminate());
    this.structWorker.terminate();
    this.strongholdWorker.terminate();
  }
}
