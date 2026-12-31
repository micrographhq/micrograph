import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from '../micrograph.mjs';

const engine = await load(readFileSync('micrograph.wasm'));
const directory = mkdtempSync(join(tmpdir(), 'micrograph-'));
try {
  const inputs = ['worker/public/examples/glasses.jpg', 'test/fixtures/scans-progressive.jpg',
    'test/fixtures/interlaced.gif', 'test/fixtures/turn6.webp', 'test/fixtures/coded.jpg', ...process.argv.slice(2)];
  for (const [i, file] of inputs.entries()) {
    for (const format of ['jpeg', 'webp', 'png']) {
      const output = join(directory, i + '.' + format);
      execFileSync('out/micrograph', [file, output, '--size', '640']);
      const bytes = engine.thumbnail(readFileSync(file), { size: 640, format });
      assert.ok(readFileSync(output).equals(bytes), file + ' → ' + format);
    }
  }
  for (const size of [751, 1501, 3001]) {
    const output = join(directory, `decode-${size}.jpg`);
    execFileSync('out/micrograph', [inputs[0], output, '--size', String(size)]);
    assert.ok(readFileSync(output).equals(engine.thumbnail(readFileSync(inputs[0]), { size })));
  }
  const image = join(directory, 'image.jpg');
  copyFileSync(inputs[0], image);
  assert.match(execFileSync('out/micrograph', ['--help'], { encoding: 'utf8' }), /Usage: micrograph/);
  for (const args of [[], ['--quality', '0'], ['--quality', '101'], ['--size', '1', '--sizes', '2'], ['--sizes', '']]) {
    const output = args.length ? join(directory, 'invalid.jpg') : image;
    assert.throws(() => execFileSync('out/micrograph', [image, output, ...args], { stdio: 'pipe' }));
  }
  assert.deepEqual(readFileSync(image), readFileSync(inputs[0]));
  const sizes = [160, 400, 800, 1600];
  for (const format of ['jpeg', 'webp', 'png']) {
    const suffix = format === 'jpeg' ? 'jpg' : format;
    const args = format === 'jpeg' ? [image] : [image, join(directory, 'image.' + suffix)];
    execFileSync('out/micrograph', [...args, '--sizes', sizes.join(',')]);
    for (const size of sizes) {
      const output = readFileSync(join(directory, 'image-' + size + '.' + suffix));
      assert.ok(output.equals(engine.thumbnail(readFileSync(image), { size, format })));
    }
  }
  for (const list of ['160,400', '1,1', '20,', '0', '4097']) {
    assert.throws(() => execFileSync('out/micrograph', [image, '--sizes', list], { stdio: 'pipe' }));
  }
  console.log('Native and Wasm outputs match for', (inputs.length + sizes.length) * 3 + 3, 'conversions');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
