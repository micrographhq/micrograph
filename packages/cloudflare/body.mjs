/**
 * Reads a body of at most `limit` bytes, or returns null and cancels it when it is longer.
 * With the right `expected` length the bytes are held once, not twice.
 */
export async function readBody(body, limit, expected = 0) {
  if (!body) return new Uint8Array();
  if (!Number.isInteger(expected) || expected < 0 || expected > limit) expected = 0;
  const reader = body.getReader();
  let input = new Uint8Array(expected);
  let length = 0;
  const extra = []; // whatever arrives past `expected`
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const at = length;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        return null;
      }
      if (extra.length === 0 && length <= expected) input.set(value, at);
      else extra.push([at, value]);
    }
  } finally {
    reader.releaseLock();
  }
  if (extra.length === 0) return input.subarray(0, length);
  const whole = new Uint8Array(length);
  whole.set(input.subarray(0, extra[0][0]));
  for (const [at, value] of extra) whole.set(value, at);
  return whole;
}
