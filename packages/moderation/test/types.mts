import { load } from '@micrograph/core';
import { loadModerator, type Verdict } from '@micrograph/moderation';

declare const bytes: Uint8Array<ArrayBuffer>;
const engine = await load(bytes);
const moderator = await loadModerator({ engine, wasm: bytes, model: bytes });
const { score, verdict }: { score: number; verdict: Verdict } = moderator.check(bytes, { clear: 0.1, explicit: 0.9 });
moderator.memoryBytes.toFixed(score);
// @ts-expect-error a verdict is one of three words
verdict === 'safe';
// @ts-expect-error the model file is needed
loadModerator({ engine, wasm: bytes });
