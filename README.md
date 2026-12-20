# Sana Seed Map

Interactive Minecraft Java Edition seed map, biome viewer, slime chunk checker, and structure finder running client-side with Cubiomes WebAssembly.

Built by **axolotldeveloper**.

Live site: https://axolotlsdeveloper-hub.github.io/sana-seed-map/

## Features

- Java Edition versions from Beta 1.7 through 1.21.4 (Winter Drop) including Pale Garden
- Overworld, The Nether, and The End with linked 1:8 portal coordinates
- Y-level slices from -64 to 320 for Lush Caves, Dripstone Caves, and Deep Dark
- Exact Spawn Point, all 128 Strongholds across 8 rings, and 23 Cubiomes structure types
- Exact Slime Chunks overlay cached in 32x32 chunk blocks
- Client-side `level.dat` NBT seed reader
- Inline Go to Coordinates bar, chunk/region grids, coordinate ruler, and distance ruler
- Biome highlight filter with viewport percentage breakdown
- Seed bookmarks, history, visited structure tracker, and waypoint JSON import/export
- Shift+Drag box zoom, right-click context menu, fullscreen mode, PNG export, and shareable URLs

## Development

```bash
npm install
npm run dev
npm run build
```

## License

MIT. Biome and structure generation powered by Cubiomes (MIT, Cubitect) via `seedmaps-engine-wasm`.
