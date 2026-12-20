const INT64_MIN = -(1n << 63n);
const INT64_MAX = (1n << 63n) - 1n;
const MASK32 = 0xffffffffn;
const MASK48 = (1n << 48n) - 1n;
const JAVA_LCG_MUL = 0x5deece66dn;
const JAVA_LCG_ADD = 0xbn;

export interface ParsedSeed {
  raw: string;
  numeric: bigint;
  numericString: string;
  isText: boolean;
  lo: number;
  hi: number;
}

export function javaStringHashCode(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return h;
}

export function splitSeed64(seed: bigint): { lo: number; hi: number } {
  const u = BigInt.asUintN(64, seed);
  return {
    lo: Number(u & MASK32),
    hi: Number((u >> 32n) & MASK32),
  };
}

export function parseSeedInput(input: string): ParsedSeed {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return parseSeedInput('0');
  }
  if (/^[+-]?\d+$/.test(trimmed)) {
    try {
      const val = BigInt(trimmed);
      if (val >= INT64_MIN && val <= INT64_MAX) {
        const { lo, hi } = splitSeed64(val);
        return {
          raw: trimmed,
          numeric: val,
          numericString: val.toString(),
          isText: false,
          lo,
          hi,
        };
      }
    } catch {
      return parseHashSeed(trimmed);
    }
  }
  return parseHashSeed(trimmed);
}

function parseHashSeed(trimmed: string): ParsedSeed {
  const hashed = BigInt(javaStringHashCode(trimmed));
  const { lo, hi } = splitSeed64(hashed);
  return {
    raw: trimmed,
    numeric: hashed,
    numericString: hashed.toString(),
    isText: true,
    lo,
    hi,
  };
}

export function randomSeed64(): string {
  const buf = new Uint32Array(2);
  crypto.getRandomValues(buf);
  const u = (BigInt(buf[1]) << 32n) | BigInt(buf[0]);
  return BigInt.asIntN(64, u).toString();
}

export function isSlimeChunk(seed: bigint, chunkX: number, chunkZ: number): boolean {
  const x = BigInt(chunkX | 0);
  const z = BigInt(chunkZ | 0);
  const t1 = BigInt.asIntN(32, BigInt.asIntN(32, x * x) * 0x4c1906n);
  const t2 = BigInt.asIntN(32, x * 0x5ac0dbn);
  const t3 = BigInt.asIntN(32, z * z) * 0x4307a7n;
  const t4 = BigInt.asIntN(32, z * 0x5f24fn);
  const mixed = BigInt.asIntN(64, seed + t1 + t2 + t3 + t4) ^ 0x3ad8025fn;

  let r = (mixed ^ JAVA_LCG_MUL) & MASK48;
  while (true) {
    r = (r * JAVA_LCG_MUL + JAVA_LCG_ADD) & MASK48;
    const bits = Number(r >> 17n);
    const val = bits % 10;
    if (((bits - val + 9) | 0) >= 0) {
      return val === 0;
    }
  }
}

export function formatCoord(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function cardinalDirection(dx: number, dz: number): string {
  if (dx === 0 && dz === 0) return 'HERE';
  const angle = Math.atan2(dz, dx) * (180 / Math.PI);
  const dirs = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
  const idx = Math.round(((angle + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export function blockDistance(x1: number, z1: number, x2: number, z2: number): number {
  return Math.hypot(x2 - x1, z2 - z1);
}

export function matchVersionName(versionName: string): number | null {
  const v = versionName.toLowerCase();
  if (v.startsWith('1.21.4') || v.startsWith('1.21.5') || v.startsWith('1.21.6') || v.startsWith('1.21.7') || v.startsWith('1.21.8') || v.startsWith('1.21.9') || v.startsWith('1.21.10') || v.startsWith('1.21.11')) return 28;
  if (v.startsWith('1.21.2') || v.startsWith('1.21.3')) return 27;
  if (v.startsWith('1.21')) return 26;
  if (v.startsWith('1.20')) return 25;
  if (v.startsWith('1.19.3') || v.startsWith('1.19.4')) return 24;
  if (v.startsWith('1.19')) return 23;
  if (v.startsWith('1.18')) return 22;
  if (v.startsWith('1.17')) return 21;
  if (v.startsWith('1.16.1') || v === '1.16') return 19;
  if (v.startsWith('1.16')) return 20;
  if (v.startsWith('1.15')) return 18;
  if (v.startsWith('1.14')) return 17;
  if (v.startsWith('1.13')) return 16;
  if (v.startsWith('1.12')) return 15;
  if (v.startsWith('1.11')) return 14;
  if (v.startsWith('1.10')) return 13;
  if (v.startsWith('1.9')) return 12;
  if (v.startsWith('1.8')) return 11;
  if (v.startsWith('1.7')) return 10;
  if (v.startsWith('1.6')) return 9;
  if (v.startsWith('1.5')) return 8;
  if (v.startsWith('1.4')) return 7;
  if (v.startsWith('1.3')) return 6;
  if (v.startsWith('1.2')) return 5;
  if (v.startsWith('1.1')) return 4;
  if (v.startsWith('1.0')) return 3;
  if (v.startsWith('b1.8')) return 2;
  if (v.startsWith('b1.7')) return 1;
  return null;
}
