// Test images made once in out/bench/ with sharp, from the bundled examples.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const SOURCE = 'worker/public/examples/lookout.jpg';
const kinds = {
  'baseline.jpg': image => image.jpeg({ quality: 85 }),
  'progressive.jpg': image => image.jpeg({ quality: 85, progressive: true }),
  'lossy.webp': image => image.webp({ quality: 80 }),
  'image.png': image => image.png({ compressionLevel: 6 }),
};

/** The 12 MP example image in every kind of file the engine reads, as [name, bytes]. */
export async function inputs(names = Object.keys(kinds)) {
  mkdirSync('out/bench', { recursive: true });
  return Promise.all(names.map(async name => {
    if (!Object.hasOwn(kinds, name)) throw new Error(`Inputs are ${Object.keys(kinds).join(', ')}`);
    const path = 'out/bench/' + name;
    if (!existsSync(path)) writeFileSync(path, await kinds[name](sharp(SOURCE).autoOrient()).toBuffer());
    return [name, readFileSync(path)];
  }));
}

// The sizes common cameras save. The examples have no more than 4000 pixels across, so four of them side by side
// stand in for a 48 MP image, with real detail at every pixel. The others are cut from its middle.
const CAMERAS = { '12 MP': [4000, 3000], '24 MP': [6000, 4000], '48 MP': [8000, 6000] };
const CORNERS = { lookout: 0, glasses: 1200, pachinko: 1000, redlight: 900 }; // how far down each part starts
const cameraKinds = {
  baseline: { quality: 85 },
  progressive: { quality: 78, progressive: true }, // where the engine leaves out the most refinement scans
};

/** `{ camera, kind, width, path }` of a JPEG for each camera size, baseline and progressive. */
export async function cameras() {
  mkdirSync('out/bench', { recursive: true });
  const files = Object.entries(CAMERAS).flatMap(([camera, [width, height]]) => Object.keys(cameraKinds).map(kind =>
    ({ camera, kind, width, height, path: `out/bench/${camera.replace(' ', '')}-${kind}.jpg` })));
  const missing = files.filter(({ path }) => !existsSync(path));
  if (missing.length) {
    const corners = await Promise.all(Object.entries(CORNERS).map(([name, top]) => sharp(`worker/public/examples/${name}.jpg`).autoOrient()
      .extract({ left: 0, top, width: 4000, height: 3000 }).removeAlpha().toColourspace('srgb').raw().toBuffer()));
    const joined = Buffer.alloc(8000 * 6000 * 3), row = 4000 * 3;
    for (const [i, corner] of corners.entries()) {
      for (let y = 0; y < 3000; y++) corner.copy(joined, (((i >> 1) * 3000 + y) * 2 + i % 2) * row, y * row, (y + 1) * row);
    }
    await Promise.all(missing.map(async ({ kind, width, height, path }) => writeFileSync(path,
      await sharp(joined, { raw: { width: 8000, height: 6000, channels: 3 } })
        .extract({ left: (8000 - width) / 2, top: (6000 - height) / 2, width, height }).jpeg(cameraKinds[kind]).toBuffer())));
  }
  return files;
}
