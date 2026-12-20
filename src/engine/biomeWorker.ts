import createModule from 'seedmaps-engine-wasm';
import { iterateStrongholds } from './strongholds';
import type { DimensionId, StructureKey, StructurePoint } from './types';

interface WasmModule {
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  _malloc(size: number): number;
  _free(ptr: number): void;
  _wasm_create(mc: number, dim: number, seedLo: number, seedHi: number): number;
  _wasm_destroy(handle: number): void;
  _wasm_ctx_generate_biomes(
    handle: number,
    x: number,
    z: number,
    width: number,
    height: number,
    scale: number,
    y: number,
    outPtr: number,
  ): number;
  _wasm_ctx_get_biome(handle: number, scale: number, x: number, y: number, z: number): number;
  _wasm_ctx_get_spawn(handle: number, outPtr: number): number;
  _wasm_structure_pos(
    structType: number,
    mc: number,
    seedLo: number,
    seedHi: number,
    regX: number,
    regZ: number,
    outPtr: number,
  ): number;
  _wasm_ctx_structure_viable(handle: number, structType: number, blockX: number, blockZ: number): number;
  _wasm_structure_region_size(structType: number, mc: number): number;
  _wasm_biome_colors(outPtr: number): number;
}

type IncomingMsg =
  | { type: 'init'; wasmUrl: string }
  | {
      type: 'tile';
      jobId: number;
      mc: number;
      dim: DimensionId;
      seedLo: number;
      seedHi: number;
      scale: 1 | 4 | 16 | 64 | 256;
      tileX: number;
      tileZ: number;
      size: number;
      blockY: number;
    }
  | {
      type: 'spawn';
      jobId: number;
      mc: number;
      seedLo: number;
      seedHi: number;
    }
  | {
      type: 'structures';
      jobId: number;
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
    }
  | {
      type: 'strongholds';
      jobId: number;
      mc: number;
      seedLo: number;
      seedHi: number;
      seedNumeric: string;
    };

let mod: WasmModule | null = null;
let initPromise: Promise<WasmModule> | null = null;

const ctxCache = new Map<string, number>();
let tileBufPtr = 0;
let tileBufCap = 0;
let posPtr = 0;
let strongholdJobId = 0;

function ensureMod(wasmUrl: string): Promise<WasmModule> {
  if (!initPromise) {
    initPromise = (createModule as unknown as (cfg: { locateFile: () => string }) => Promise<WasmModule>)({
      locateFile: () => wasmUrl,
    }).then((m) => {
      mod = m;
      posPtr = m._malloc(16);
      return m;
    });
  }
  return initPromise;
}

function getCtx(m: WasmModule, mc: number, dim: DimensionId, seedLo: number, seedHi: number): number {
  const key = `${mc}:${dim}:${seedLo}:${seedHi}`;
  const existing = ctxCache.get(key);
  if (existing) return existing;
  if (ctxCache.size >= 12) {
    const oldestKey = ctxCache.keys().next().value;
    if (oldestKey) {
      const old = ctxCache.get(oldestKey)!;
      m._wasm_destroy(old);
      ctxCache.delete(oldestKey);
    }
  }
  const h = m._wasm_create(mc, dim, seedLo, seedHi);
  ctxCache.set(key, h);
  return h;
}

function ensureTileBuf(m: WasmModule, count: number): number {
  if (count > tileBufCap) {
    if (tileBufPtr) m._free(tileBufPtr);
    tileBufPtr = m._malloc(count * 4);
    tileBufCap = count;
  }
  return tileBufPtr;
}

const scope = self as unknown as {
  onmessage: ((ev: MessageEvent<IncomingMsg>) => void) | null;
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
};

scope.onmessage = async (ev: MessageEvent<IncomingMsg>) => {
  const msg = ev.data;
  if (msg.type === 'init') {
    const m = await ensureMod(msg.wasmUrl);
    const colPtr = m._malloc(256 * 3);
    m._wasm_biome_colors(colPtr);
    const colors = new Uint8Array(m.HEAPU8.slice(colPtr, colPtr + 256 * 3));
    m._free(colPtr);

    const regionSizes: Record<number, Record<number, number>> = {};
    for (let mc = 1; mc <= 28; mc++) {
      const byStruct: Record<number, number> = {};
      for (let s = 1; s < 25; s++) {
        byStruct[s] = m._wasm_structure_region_size(s, mc);
      }
      regionSizes[mc] = byStruct;
    }

    scope.postMessage({ type: 'meta', colors, regionSizes }, [colors.buffer]);
    return;
  }

  if (!mod) {
    if (initPromise) await initPromise;
    if (!mod) return;
  }
  const m = mod;

  if (msg.type === 'tile') {
    const ctx = getCtx(m, msg.mc, msg.dim, msg.seedLo, msg.seedHi);
    const count = msg.size * msg.size;
    const ptr = ensureTileBuf(m, count);
    const yArg = msg.scale === 1 ? Math.floor(msg.blockY) : Math.floor(msg.blockY / 4);
    const startX = msg.tileX * msg.size;
    const startZ = msg.tileZ * msg.size;
    const status = m._wasm_ctx_generate_biomes(ctx, startX, startZ, msg.size, msg.size, msg.scale, yArg, ptr);
    const biomes = new Int32Array(count);
    if (status === 0) {
      biomes.set(m.HEAP32.subarray(ptr >> 2, (ptr >> 2) + count));
    }
    scope.postMessage(
      {
        type: 'tile',
        jobId: msg.jobId,
        scale: msg.scale,
        tileX: msg.tileX,
        tileZ: msg.tileZ,
        size: msg.size,
        biomes,
      },
      [biomes.buffer],
    );
    return;
  }

  if (msg.type === 'spawn') {
    const ctx = getCtx(m, msg.mc, 0, msg.seedLo, msg.seedHi);
    const ok = m._wasm_ctx_get_spawn(ctx, posPtr);
    const x = ok ? m.HEAP32[posPtr >> 2] : 0;
    const z = ok ? m.HEAP32[(posPtr >> 2) + 1] : 0;
    const biomeId = m._wasm_ctx_get_biome(ctx, 4, x >> 2, 80, z >> 2);
    scope.postMessage({ type: 'spawn', jobId: msg.jobId, x, z, biomeId });
    return;
  }

  if (msg.type === 'structures') {
    const regionChunks = m._wasm_structure_region_size(msg.cubiomesId, msg.mc);
    if (regionChunks <= 0) {
      scope.postMessage({ type: 'structures', jobId: msg.jobId, structKey: msg.structKey, points: [] });
      return;
    }

    const regionBlocks = regionChunks * 16;
    const minRx = Math.floor(msg.minBlockX / regionBlocks);
    const maxRx = Math.floor(msg.maxBlockX / regionBlocks);
    const minRz = Math.floor(msg.minBlockZ / regionBlocks);
    const maxRz = Math.floor(msg.maxBlockZ / regionBlocks);

    const totalRegions = (maxRx - minRx + 1) * (maxRz - minRz + 1);
    if (totalRegions > 32000) {
      scope.postMessage({ type: 'structures', jobId: msg.jobId, structKey: msg.structKey, points: [] });
      return;
    }

    const ctx = getCtx(m, msg.mc, msg.dim, msg.seedLo, msg.seedHi);
    const points: StructurePoint[] = [];

    for (let rx = minRx; rx <= maxRx; rx++) {
      for (let rz = minRz; rz <= maxRz; rz++) {
        if (!m._wasm_structure_pos(msg.cubiomesId, msg.mc, msg.seedLo, msg.seedHi, rx, rz, posPtr)) {
          continue;
        }
        const px = m.HEAP32[posPtr >> 2];
        const pz = m.HEAP32[(posPtr >> 2) + 1];
        if (px < msg.minBlockX || px > msg.maxBlockX || pz < msg.minBlockZ || pz > msg.maxBlockZ) {
          continue;
        }
        if (m._wasm_ctx_structure_viable(ctx, msg.cubiomesId, px, pz)) {
          points.push({
            id: `${msg.structKey}:${px}:${pz}`,
            key: msg.structKey,
            x: px,
            z: pz,
            dimension: msg.dim,
          });
        }
      }
    }

    scope.postMessage({ type: 'structures', jobId: msg.jobId, structKey: msg.structKey, points });
    return;
  }

  if (msg.type === 'strongholds') {
    strongholdJobId = msg.jobId;
    const ctx = getCtx(m, msg.mc, 0, msg.seedLo, msg.seedHi);
    const sampler = {
      sampleScale4Y0(bx: number, bz: number, width: number, height: number): Int32Array {
        const count = width * height;
        const ptr = ensureTileBuf(m, count);
        const status = m._wasm_ctx_generate_biomes(ctx, bx, bz, width, height, 4, 0, ptr);
        const out = new Int32Array(count);
        if (status === 0) out.set(m.HEAP32.subarray(ptr >> 2, (ptr >> 2) + count));
        return out;
      },
    };

    const seedBig = BigInt(msg.seedNumeric);
    const batch: StructurePoint[] = [];
    let count = 0;

    for (const sh of iterateStrongholds(msg.mc, seedBig, sampler)) {
      if (strongholdJobId !== msg.jobId) return;
      batch.push(sh);
      count++;
      if (count === 3 || count === 9 || batch.length >= 12) {
        scope.postMessage({ type: 'strongholds', jobId: msg.jobId, points: batch.slice(), done: false });
        batch.length = 0;
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (strongholdJobId !== msg.jobId) return;
    scope.postMessage({ type: 'strongholds', jobId: msg.jobId, points: batch, done: true });
  }
};
