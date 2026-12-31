export type Verdict = 'clear' | 'unsure' | 'explicit';
export interface CheckOptions {
  /** Scores under this are `clear`. 0.2 by default. */
  clear?: number;
  /** Scores over this are `explicit`. 0.8 by default. */
  explicit?: number;
  /** Pairs merged per intermediate block, 0 to 44. Defaults to 44. */
  merges?: number;
  /** Recheck uncertain still images without merging. Defaults to false. */
  retry?: boolean;
}
export interface CheckResult {
  /** How likely the model finds it that the image is explicit, from 0 to 1. */
  score: number;
  verdict: Verdict;
}
export interface Moderator {
  /** Checks a JPEG, PNG, WebP or GIF. It blocks the thread for about 200 ms. */
  check(input: Uint8Array, options?: CheckOptions): CheckResult;
  /** What the model's memory takes now, in bytes, besides the engine's. */
  readonly memoryBytes: number;
}
export interface ModeratorOptions {
  /** An engine from `load` in `@micrograph/core`, which reads the images. */
  engine: { thumbnail(input: Uint8Array, options?: { size?: number; format?: 'png' }): Uint8Array };
  /** This package's `moderation.wasm`. */
  wasm: BufferSource | WebAssembly.Module;
  /** This package's `model.bin`. */
  model: BufferSource;
}
/** Unpacks the model, which takes about a quarter of a second. Keep the result and use it again. */
export function loadModerator(options: ModeratorOptions): Promise<Moderator>;
