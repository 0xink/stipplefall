import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGrains, STRIDE } from '../js/grains.js';
import { blueNoise, TILE } from '../js/noise.js';
import { createPacer } from '../js/pacer.js';

const W = 64;
const H = 64;
const flat = (v) => new Float32Array(W * H).fill(v);
// grains showing without the extra light
const count = (grains) => grains.filter((v, i) => i % STRIDE === 4 && v < 1).length;

test('black stays empty and white is full', () => {
  assert.equal(count(buildGrains(flat(0), null, W, H)), 0);
  assert.equal(count(buildGrains(flat(1), null, W, H)), W * H);
});

test('brighter pictures get more grains', () => {
  const [dim, mid] = [0.35, 0.65].map((v) => count(buildGrains(flat(v), null, W, H)));
  assert.ok(dim > 0 && mid > dim * 2);
});

test('cut removes what is far away', () => {
  // a quarter is far, so keeping the wrong side gives a different count
  const depth = new Float32Array(W * H).map((_, i) => (i % W < W / 4 ? 0.1 : 0.9));
  const grains = buildGrains(flat(1), depth, W, H, { cut: 0.5 });
  assert.equal(count(grains), (W * H * 3) / 4);
});

test('a slope toward the right faces left', () => {
  const depth = new Float32Array(W * H).map((_, i) => (i % W) / W);
  const grains = buildGrains(flat(1), depth, W, H);
  assert.ok(grains[(W * 8 + 30) * STRIDE + 5] < -0.1);
});

test('grains of a white picture rarely share a cell', () => {
  const grains = buildGrains(flat(1), null, W, H);
  const cells = new Set();
  for (let i = 0; i < grains.length; i += STRIDE)
    cells.add(`${Math.floor(grains[i])},${Math.floor(grains[i + 1])}`);
  assert.ok(cells.size > W * H * 0.97);
});

test('the noise tile is even and does not clump', () => {
  const tile = blueNoise();
  const mean = tile.reduce((sum, v) => sum + v, 0) / tile.length;
  assert.ok(Math.abs(mean - 0.5) < 0.001);
  // neighbours differ more than in white noise, where the average gap is a third
  const gap =
    tile.reduce((sum, v, i) => sum + Math.abs(v - tile[i - (i % TILE) + ((i + 1) % TILE)]), 0) /
    tile.length;
  assert.ok(gap > 0.38, `gap ${gap}`);
});

test('the frame cap holds its rate on a fast screen', () => {
  for (const hz of [60, 144, 165]) {
    const pace = createPacer();
    let drawn = 0;
    for (let frame = 0; frame < hz * 10; frame++) if (pace((frame * 1000) / hz, 60)) drawn++;
    assert.ok(Math.abs(drawn - 600) <= 6, `${hz} Hz drew ${drawn} frames in 10 s`);
  }
});
