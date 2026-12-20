import { OCEAN_BIOME_IDS } from './metadata';
import type { StructurePoint } from './types';

const MC_B1_8 = 2;
const MC_1_6 = 9;
const MC_1_7 = 10;
const MC_1_9 = 12;
const MC_1_13 = 16;
const MC_1_15 = 18;
const MC_1_17 = 21;
const MC_1_18 = 22;
const MC_1_19_2 = 23;

const MASK48 = (1n << 48n) - 1n;
const MUL = 0x5deece66dn;
const ADD = 0xbn;
const TWO_PI = Math.PI * 2.0;

class JavaRandom {
  state: bigint;
  constructor(seed: bigint) {
    this.state = (seed ^ MUL) & MASK48;
  }
  next(bits: number): number {
    this.state = (this.state * MUL + ADD) & MASK48;
    return Number(this.state >> BigInt(48 - bits));
  }
  nextInt(bound: number): number {
    if ((bound & -bound) === bound) {
      return Number((BigInt(bound) * BigInt(this.next(31))) >> 31n);
    }
    while (true) {
      const bits = this.next(31);
      const val = bits % bound;
      if (((bits - val + (bound - 1)) | 0) >= 0) {
        return val;
      }
    }
  }
  nextLong(): bigint {
    const hi = BigInt.asIntN(32, BigInt(this.next(32)));
    const lo = BigInt.asIntN(32, BigInt(this.next(32)));
    return BigInt.asIntN(64, (hi << 32n) + lo);
  }
  nextDouble(): number {
    const hi = BigInt(this.next(26)) << 27n;
    const lo = BigInt(this.next(27));
    return Number(hi + lo) / 9007199254740992;
  }
}

function cRound(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}

function isOverworldBiome(mc: number, id: number): boolean {
  if (id >= 40 && id <= 43) return false;
  if (id >= 170 && id <= 173) return false;
  if (id === 8 || id === 9 || id === 47 || id === 127) return false;
  if (id === 10) return mc <= MC_1_6 || mc >= MC_1_13;
  if (id === 20) return mc <= MC_1_6;
  if (id === 155) return mc <= 11 || mc >= 14;
  if (id === 174 || id === 175) return mc >= MC_1_18;
  return true;
}

export function isStrongholdBiome(mc: number, id: number): boolean {
  if (!isOverworldBiome(mc, id)) return false;
  if (OCEAN_BIOME_IDS.has(id)) return false;
  switch (id) {
    case 1:
    case 14:
    case 19:
      return mc >= MC_1_7;
    case 6:
      return mc <= MC_1_6;
    case 7:
    case 11:
    case 16:
    case 26:
    case 134:
      return false;
    case 15:
      return mc >= MC_1_13;
    case 25:
      return mc <= MC_1_17;
    case 168:
    case 169:
      return mc <= MC_1_15 || mc >= MC_1_18;
    case 184:
    case 183:
      return false;
    default:
      return true;
  }
}

export interface BiomeGridSampler {
  sampleScale4Y0(bx: number, bz: number, width: number, height: number): Int32Array;
}

export function* iterateStrongholds(
  mc: number,
  seed64: bigint,
  sampler: BiomeGridSampler,
): Generator<StructurePoint> {
  if (mc < MC_B1_8) return;

  const totalMax = mc >= MC_1_9 ? 128 : 3;
  const rng = new JavaRandom(seed64);

  let angle = TWO_PI * rng.nextDouble();
  let dist =
    mc >= MC_1_9
      ? 4.0 * 32.0 + (rng.nextDouble() - 0.5) * 32.0 * 2.5
      : (1.25 + rng.nextDouble()) * 32.0;

  let nextApproxX = (cRound(Math.cos(angle) * dist) * 16 + 8) | 0;
  let nextApproxZ = (cRound(Math.sin(angle) * dist) * 16 + 8) | 0;

  let index = 0;
  let ringnum = 0;
  let ringmax = 3;
  let ringidx = 0;

  const valid = new Uint8Array(256);
  for (let i = 0; i < 64; i++) {
    if (isStrongholdBiome(mc, i)) valid[i] = 1;
    if (isStrongholdBiome(mc, i + 128)) valid[i + 128] = 1;
  }

  for (let step = 0; step < totalMax; step++) {
    const cx = nextApproxX >> 2;
    const cz = nextApproxZ >> 2;
    const r = 112 >> 2;
    const size = r * 2 + 1;
    const grid = sampler.sampleScale4Y0(cx - r, cz - r, size, size);

    let outX = nextApproxX;
    let outZ = nextApproxZ;
    let found = 0;

    if (mc > MC_1_19_2) {
      const lbr = new JavaRandom(rng.nextLong());
      for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
          const id = grid[j * size + i];
          if (id < 0 || id >= 256 || !valid[id]) continue;
          if (found === 0 || lbr.nextInt(found + 1) === 0) {
            outX = (cx - r + i) * 4;
            outZ = (cz - r + j) * 4;
          }
          found++;
        }
      }
    } else if (mc >= MC_1_13) {
      let jCount = 2;
      for (let idx = 0; idx < size * size; idx++) {
        const id = grid[idx];
        if (id < 0 || id >= 256 || !valid[id]) continue;
        if (found === 0 || rng.nextInt(jCount++) === 0) {
          outX = (cx - r + (idx % size)) * 4;
          outZ = (cz - r + Math.floor(idx / size)) * 4;
          found = 1;
        }
      }
    } else {
      for (let idx = 0; idx < size * size; idx++) {
        const id = grid[idx];
        if (id < 0 || id >= 256 || !valid[id]) continue;
        if (found === 0 || rng.nextInt(found + 1) === 0) {
          outX = (cx - r + (idx % size)) * 4;
          outZ = (cz - r + Math.floor(idx / size)) * 4;
        }
        found++;
      }
    }

    const px = (outX & ~15) + 4;
    const pz = (outZ & ~15) + 4;
    const currentRing = ringnum + 1;
    const currentIndex = index + 1;

    yield {
      id: `stronghold:${px}:${pz}`,
      key: 'stronghold',
      x: px,
      z: pz,
      dimension: 0,
      ring: currentRing,
      index: currentIndex,
      note: `Ring ${currentRing} · #${currentIndex}`,
    };

    ringidx++;
    angle += TWO_PI / ringmax;
    if (ringidx === ringmax) {
      ringnum++;
      ringidx = 0;
      ringmax = ringmax + Math.floor((2 * ringmax) / (ringnum + 1));
      if (ringmax > 128 - index) {
        ringmax = 128 - index;
      }
      angle += rng.nextDouble() * TWO_PI;
    }

    dist =
      mc >= MC_1_9
        ? 4.0 * 32.0 + 6.0 * ringnum * 32.0 + (rng.nextDouble() - 0.5) * 32.0 * 2.5
        : (1.25 + rng.nextDouble()) * 32.0;

    nextApproxX = (cRound(Math.cos(angle) * dist) * 16 + 8) | 0;
    nextApproxZ = (cRound(Math.sin(angle) * dist) * 16 + 8) | 0;
    index++;
  }
}
