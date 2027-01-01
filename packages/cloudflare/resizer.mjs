/** Shares one engine between requests, and replaces it after a crash or an unusually large image. `load` is @micrograph/core's own. */
export function createResizer(load, wasm, {
  maxRetainedBytes = 64 * 2 ** 20, maxEstimatedBytes = Infinity,
} = {}) {
  let engine;
  // Only the demo opts in. A foreground call sets engine before its first
  // await, so a late preview cannot start another instance or an extra resize.
  resize.prime = async input => {
    if (!engine) await resize(input, { size: 160, quality: 85, format: 'jpeg' });
  };
  return resize;

  async function resize(input, options, operation = 'thumbnail') {
    // The runtime hands over a compiled module, so a cold start only instantiates it.
    const reused = !!engine;
    const pending = engine ??= load(wasm, { maxEstimatedBytes });
    let instance;
    try {
      instance = await pending;
      if (operation === 'sample') {
        const output = instance[Symbol.for('micrograph.internal')].sample(input, options);
        return { ...output, reused, memory: instance.memoryBytes / 2 ** 20 };
      }
      const result = instance[operation](input, options);
      return { result, reused, memory: instance.memoryBytes / 2 ** 20 };
    } catch (e) {
      if (pending === engine && (!instance || e instanceof WebAssembly.RuntimeError)) engine = undefined;
      throw e;
    } finally {
      // Avoid retaining a large high-water mark across unrelated requests.
      if (pending === engine && instance?.memoryBytes > maxRetainedBytes) engine = undefined;
    }
  }
}
