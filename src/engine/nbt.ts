export interface LevelDatInfo {
  seed: string;
  levelName?: string;
  versionName?: string;
  spawnX?: number;
  spawnZ?: number;
}

class NbtReader {
  private view: DataView;
  private bytes: Uint8Array;
  private offset = 0;
  private decoder = new TextDecoder('utf-8');

  constructor(buffer: ArrayBuffer) {
    this.view = new DataView(buffer);
    this.bytes = new Uint8Array(buffer);
  }

  readByte(): number {
    const v = this.view.getInt8(this.offset);
    this.offset += 1;
    return v;
  }

  readUByte(): number {
    const v = this.view.getUint8(this.offset);
    this.offset += 1;
    return v;
  }

  readShort(): number {
    const v = this.view.getInt16(this.offset, false);
    this.offset += 2;
    return v;
  }

  readUShort(): number {
    const v = this.view.getUint16(this.offset, false);
    this.offset += 2;
    return v;
  }

  readInt(): number {
    const v = this.view.getInt32(this.offset, false);
    this.offset += 4;
    return v;
  }

  readLong(): bigint {
    const v = this.view.getBigInt64(this.offset, false);
    this.offset += 8;
    return v;
  }

  readString(): string {
    const len = this.readUShort();
    const slice = this.bytes.subarray(this.offset, this.offset + len);
    this.offset += len;
    return this.decoder.decode(slice);
  }

  skip(n: number): void {
    this.offset += n;
  }

  skipPayload(tagType: number): void {
    switch (tagType) {
      case 0:
        return;
      case 1:
        this.skip(1);
        return;
      case 2:
        this.skip(2);
        return;
      case 3:
      case 5:
        this.skip(4);
        return;
      case 4:
      case 6:
        this.skip(8);
        return;
      case 7: {
        const len = this.readInt();
        this.skip(len);
        return;
      }
      case 8: {
        const len = this.readUShort();
        this.skip(len);
        return;
      }
      case 9: {
        const elemType = this.readUByte();
        const len = this.readInt();
        for (let i = 0; i < len; i++) {
          this.skipPayload(elemType);
        }
        return;
      }
      case 10: {
        while (true) {
          const t = this.readUByte();
          if (t === 0) break;
          this.readString();
          this.skipPayload(t);
        }
        return;
      }
      case 11: {
        const len = this.readInt();
        this.skip(len * 4);
        return;
      }
      case 12: {
        const len = this.readInt();
        this.skip(len * 8);
        return;
      }
      default:
        throw new Error(`Unsupported NBT tag type: ${tagType}`);
    }
  }

  readIntArray(): number[] {
    const len = this.readInt();
    const arr: number[] = [];
    for (let i = 0; i < len; i++) arr.push(this.readInt());
    return arr;
  }
}

async function decompressIfGzip(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Browser does not support gzip decompression');
    }
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([buffer]).stream().pipeThrough(ds);
    return new Response(stream).arrayBuffer();
  }
  return buffer;
}

export async function parseLevelDat(file: File): Promise<LevelDatInfo> {
  const rawBuf = await file.arrayBuffer();
  const buf = await decompressIfGzip(rawBuf);
  const reader = new NbtReader(buf);

  const rootType = reader.readUByte();
  if (rootType !== 10) {
    throw new Error('Invalid level.dat: root tag is not a compound');
  }
  reader.readString();

  let modernSeed: bigint | undefined;
  let legacySeed: bigint | undefined;
  let levelName: string | undefined;
  let versionName: string | undefined;
  let spawnX: number | undefined;
  let spawnZ: number | undefined;

  const readCompound = (path: string) => {
    while (true) {
      const t = reader.readUByte();
      if (t === 0) break;
      const name = reader.readString();
      const fullPath = path ? `${path}.${name}` : name;

      if (t === 10) {
        if (fullPath === 'Data' || fullPath === 'Data.WorldGenSettings' || fullPath === 'Data.Version' || fullPath === 'Data.spawn') {
          readCompound(fullPath);
        } else {
          reader.skipPayload(10);
        }
      } else if (fullPath === 'Data.WorldGenSettings.seed' && t === 4) {
        modernSeed = reader.readLong();
      } else if (fullPath === 'Data.RandomSeed' && t === 4) {
        legacySeed = reader.readLong();
      } else if (fullPath === 'Data.LevelName' && t === 8) {
        levelName = reader.readString();
      } else if (fullPath === 'Data.Version.Name' && t === 8) {
        versionName = reader.readString();
      } else if (fullPath === 'Data.SpawnX' && t === 3) {
        spawnX = reader.readInt();
      } else if (fullPath === 'Data.SpawnZ' && t === 3) {
        spawnZ = reader.readInt();
      } else if (fullPath === 'Data.spawn.pos' && t === 11) {
        const pos = reader.readIntArray();
        if (pos.length >= 3) {
          spawnX = pos[0];
          spawnZ = pos[2];
        }
      } else {
        reader.skipPayload(t);
      }
    }
  };

  readCompound('');

  const finalSeed = modernSeed !== undefined ? modernSeed : legacySeed;
  if (finalSeed === undefined) {
    throw new Error('Could not find world seed inside level.dat');
  }

  return {
    seed: finalSeed.toString(),
    levelName,
    versionName,
    spawnX,
    spawnZ,
  };
}
