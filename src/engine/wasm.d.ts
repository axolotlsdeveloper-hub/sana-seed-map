declare module 'seedmaps-engine-wasm' {
  const createModule: (moduleArg?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  export default createModule;
}
