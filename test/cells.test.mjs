import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const CELL = 12, COUNT = 40;

async function load() {
  const { instance } = await WebAssembly.instantiate(await readFile(new URL('../worker/public/cells.wasm', import.meta.url)), {});
  const e = instance.exports;
  e.__wasm_call_ctors?.();
  const allocate = (length, Type) => {
    const at = e.blood_alloc(length * Type.BYTES_PER_ELEMENT, 16) >>> 0;
    new Type(e.memory.buffer, at, length).fill(0);
    return { at, length, get view() { return new Type(e.memory.buffer, at, length); } };
  };
  return { e, allocate, cells: allocate(COUNT * CELL, Float32Array), membrane: allocate(480, Float32Array), world: allocate(20, Float32Array) };
}

test('cells stay finite, near the view and out of the middle while the pointer stirs them', async () => {
  const { e, cells, membrane, world } = await load();
  const w = 1440, h = 900, box = [500, 180, 940, 720];
  world.view.set([w, h, ...box, 0, 0, 0, 0, 0, 0, 76, -1, -1, 0, 0, 700, 90, 0]);
  e.cells_seed(cells.at, cells.length, world.at, world.length, 7);
  for (let i = 0; i < 900; i++) {
    const t = i / 30;
    world.view.set([700 + 300 * Math.cos(t * 3), 450 + 300 * Math.sin(t * 3), -900 * Math.sin(t * 3), 900 * Math.cos(t * 3), i > 200 && i < 700 ? 1 : 0, t, 76, i > 400 && i < 500 ? 12 : -1, -1, 0, 0, 700, 90, t % 3], 6);
    e.cells_step(cells.at, cells.length, membrane.at, membrane.length, world.at, world.length, 1 / 30);
  }
  const now = cells.view;
  assert.ok(now.every(Number.isFinite));
  for (let i = 0; i < now.length; i += CELL) {
    const [x, y, , , r] = now.slice(i);
    assert.ok(x > -200 && x < w + 200 && y > -200 && y < h + 200, `cell at ${x}, ${y}`);
    // The membrane is |x/a|^3 + |y/b|^3 = 1. A cell's middle never gets inside it.
    const [a, b] = [(box[2] - box[0]) / 2, (box[3] - box[1]) / 2];
    assert.ok(Math.abs((x - box[0] - a) / a) ** 3 + Math.abs((y - box[1] - b) / b) ** 3 > 1, `cell of ${r} inside at ${x}, ${y}`);
  }
});

test('a cell dents the membrane, which springs back', async () => {
  const { e, cells, membrane, world } = await load();
  world.view.set([1440, 900, 500, 180, 940, 720, 955, 450, 0, 0, 1, 0, 60, 0, 0, 0, 0, 0, 0, 1e9]);
  cells.view.set([1100, 450, 0, 0, 40, 0, 0, 1, 0, 0, 0, 0]);
  const step = () => e.cells_step(cells.at, CELL, membrane.at, membrane.length, world.at, world.length, 1 / 30);
  for (let i = 0; i < 60; i++) step();
  assert.ok(membrane.view[0] < -4, `dent of ${membrane.view[0]}`);
  assert.ok(membrane.view[320] > .3, 'it glows');
  world.view[6] = 1300;
  for (let i = 0; i < 240; i++) step();
  assert.ok(Math.abs(membrane.view[0]) < 1);
  assert.ok(membrane.view[320] < .05);
});

test('a held cell follows the pointer, and glides on when let go', async () => {
  const { e, cells, membrane, world } = await load();
  world.view.set([1440, 900, 500, 180, 940, 720, 200, 300, 0, 0, 1, 0, 60, 5, 5, 0, 0, 0, 0, 1e9]);
  e.cells_seed(cells.at, cells.length, world.at, world.length, 7);
  const step = () => e.cells_step(cells.at, cells.length, membrane.at, membrane.length, world.at, world.length, 1 / 30);
  for (let i = 0; i < 40; i++) step();
  assert.ok(Math.hypot(cells.view[5 * CELL] - 200, cells.view[5 * CELL + 1] - 300) < 5);
  assert.ok(e.cells_pick(cells.at, cells.length, 200, 300) >= 5);
  for (let i = 0; i < 5; i++) { world.view[7] += 40; step(); }
  world.view[13] = -1;
  const before = cells.view[5 * CELL + 1];
  for (let i = 0; i < 5; i++) step();
  assert.ok(cells.view[5 * CELL + 1] > before + 30);
});

test('a cell glows at its rim, from every side, and leaves the plasma dark', async () => {
  const { e, allocate, cells, membrane, world } = await load();
  const size = 96, picture = allocate(size * size * 4, Uint8Array);
  world.view.set([size, size, 900, 900, 1000, 1000, 0, 0, 0, 0, 0, 0, 28, -1, -1, 0, 0, 0, 0, 1e9]);
  const lit = (from, to, over = 9) => {
    let n = 0;
    for (let i = 0; i < size * size; i++) {
      const d = Math.hypot(i % size + .5 - 48, Math.floor(i / size) + .5 - 48);
      if (d >= from && d < to && picture.view[i * 4] > over) n++;
    }
    return n / (Math.PI * (to * to - from * from));
  };
  for (let tilt = 0; tilt < 6.3; tilt += .3) {
    cells.view.set([48, 48, 0, 0, 28, tilt, 1, 1, 0, 0, 0, 0]);
    e.cells_draw(picture.at, picture.length, cells.at, CELL, membrane.at, membrane.length, 16, 0, world.at, world.length, size, size, 1);
    assert.ok(lit(0, 30) > .1, `too dark at tilt ${tilt}`);
    assert.equal(lit(46, 68), 0);
    if (!tilt) assert.ok(lit(22, 28, 122) > lit(0, 8, 122) + .1);
  }
});

test('a part of the form floats near its home, gives way to a dent and has a closed outline', async () => {
  const { e, allocate, membrane, world } = await load();
  world.view.set([1440, 900, 500, 180, 940, 720, 0, 0, 0, 0, 0, 0, 60, -1, -1, 0, 0, 0, 0, 1e9]);
  const part = allocate(14, Float32Array), line = allocate(96, Float32Array);
  part.view.set([0, 0, 0, 0, 0, 0, 880, 450, 30, 30, 0, 1, 1, 2]);
  const run = () => { for (let i = 0; i < 90; i++) { world.view[11] = i / 30; e.cells_float(part.at, 14, membrane.at, membrane.length, world.at, world.length, 1 / 30); } };
  run();
  const [x, y, , , rx] = part.view;
  assert.ok(Math.hypot(x - 880, y - 450) < 8, `floated to ${x}, ${y}`);
  assert.ok(Math.abs(rx - 30) < 1, 'it has grown');
  e.cells_outline(line.at, line.length, part.at, 14, world.at, world.length, 0);
  for (let i = 0; i < 96; i += 2) {
    const r = Math.hypot(line.view[i], line.view[i + 1]);
    assert.ok(r > 23 && r < 37, `edge at ${r}`);
  }
  membrane.view.fill(-20, 0, 160);
  run();
  assert.ok(part.view[0] < x - 4, 'pushed inwards');
});

test('light near the pointer spreads into a smooth halo, with no more dots, and stays as it was further off', async () => {
  const { e, allocate, cells, membrane, world } = await load();
  const size = 200, draw = (present) => {
    const out = allocate(size * size * 4, Uint8Array);
    world.view.set([600, 600, 1e5, 1e5, 1e5 + 100, 1e5 + 100, 150, 150, 0, 0, present, 1, 60, -1, -1, 300, 300, 0, 0, 1e9]);
    cells.view.set([150, 150, 0, 0, 60, 0, 0, 1, 0, 0, 0, 0, 500, 500, 0, 0, 60, 0, 0, 1, 0, 0, 0, 0]);
    e.cells_draw(out.at, out.length, cells.at, CELL * 2, membrane.at, membrane.length, 16, 0, world.at, world.length, size, size, 3);
    const lit = (from, over = 9) => { let n = 0; for (let y = from; y < from + 100; y++) for (let x = from; x < from + 100; x++) n += out.view[(y * size + x) * 4] > over; return n; };
    return [lit(0), lit(100), lit(0, 118)];
  };
  const before = draw(0), after = draw(1);
  assert.ok(after[0] > before[0] * 1.15, `${before[0]} to ${after[0]} lit pixels`);
  assert.equal(after[1], before[1]);
  assert.equal(after[2], before[2]);
});

test('the arrow reaches its target and no further, and is see-through elsewhere', async () => {
  const { e, allocate } = await load();
  const cols = 60, rows = 60, pixel = 3, picture = allocate(cols * rows * 4, Uint8Array);
  const reach = (grown) => {
    e.cells_arrow(picture.at, picture.length, cols, rows, pixel, 30, 150, 120, 60, 9, grown, 1);
    // How far along the way from (30, 150) to (120, 60) each painted pixel is.
    const far = [];
    for (let i = 0; i < cols * rows; i++) if (picture.view[i * 4 + 3]) far.push(((i % cols + .5) * pixel - 30 + 150 - (Math.floor(i / cols) + .5) * pixel) / Math.SQRT2);
    return far;
  };
  assert.equal(reach(0).length, 0);
  const whole = reach(1), half = reach(.5), length = 90 * Math.SQRT2;
  assert.ok(Math.max(...whole) > length - 3 && Math.max(...whole) < length + 8);
  assert.ok(Math.max(...half) < length / 2 + 8);
  assert.ok(Math.min(...whole) > -10);
  assert.ok(whole.length < cols * rows / 4);
});

test('cells go dark gradually towards the menu', async () => {
  const { e, allocate, cells, membrane, world } = await load();
  const size = 200, picture = allocate(size * size * 4, Uint8Array);
  world.view.set([600, 600, 1e5, 1e5, 1e5 + 100, 1e5 + 100, 0, 0, 0, 0, 0, 0, 60, -1, -1, 300, 300, 0, 0, 1e9]);
  for (let i = 0; i < 4; i++) cells.view.set([300, 60 + i * 80, 0, 0, 60, .4, 0, 1, 0, 0, 0, 0], i * CELL);
  // How much red there is in each band of 60 CSS pixels, going down from the menu.
  const bands = (half) => {
    e.cells_draw(picture.at, picture.length, cells.at, CELL * 4, membrane.at, membrane.length, 16, 0, world.at, world.length, size, size, 3, 300, 30, half, 10);
    return [0, 1, 2, 3, 4].map((band) => {
      let red = 0;
      for (let i = band * 20 * size; i < (band + 1) * 20 * size; i++) red += picture.view[i * 4] - 9;
      return red;
    });
  };
  const dark = bands(250), lit = bands(0), left = dark.map((red, i) => red / lit[i]);
  assert.ok(left[0] < .15 && left[0] < left[1] && left[1] < left[2] && left[2] <= 1, left.join());
  assert.deepEqual(dark.slice(3), lit.slice(3));
});
