/** Reads a PNG as the engine writes them: 8-bit RGB or RGBA, not interlaced. */
export async function readPng(png) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const channels = png[25] === 6 ? 4 : 3;
  const parts = [];
  let profile;
  for (let at = 8; at < png.length;) {
    const length = view.getUint32(at);
    const name = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const body = png.subarray(at + 8, at + 8 + length);
    if (name === 'IDAT') parts.push(body);
    // A name that ends in a zero and the way it is packed come before the profile.
    if (name === 'iCCP') profile = await inflate([body.subarray(body.indexOf(0) + 2)]);
    at += length + 12;
  }
  return { width, height, profile, data: unfilter(await inflate(parts), width * channels, height, channels) };
}

async function inflate(parts) {
  const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Undoes PNG's filters in place, and closes up the rows. */
function unfilter(rows, stride, height, channels) {
  for (let y = 0; y < height; y++) {
    const from = y * (stride + 1) + 1;
    const to = y * stride;
    const filter = rows[from - 1];
    for (let x = 0; x < stride; x++) {
      const left = x < channels ? 0 : rows[to + x - channels];
      const up = y ? rows[to + x - stride] : 0;
      const corner = y && x >= channels ? rows[to + x - stride - channels] : 0;
      rows[to + x] = rows[from + x] + (filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1
        : filter === 4 ? paeth(left, up, corner) : 0);
    }
  }
  return rows.subarray(0, stride * height);
}

function paeth(left, up, corner) {
  const a = Math.abs(up - corner);
  const b = Math.abs(left - corner);
  const c = Math.abs(left + up - 2 * corner);
  return a <= b && a <= c ? left : b <= c ? up : corner;
}
