import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGrains, hash, STRIDE } from '../js/grains.js';

const W = 64, H = 64;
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

test('the same input gives the same grains', () => {
  assert.deepEqual(buildGrains(flat(0.5), null, W, H), buildGrains(flat(0.5), null, W, H));
});

test('cut removes what is far away', () => {
  const depth = new Float32Array(W * H).map((_, i) => (i % W < W / 2 ? 0.1 : 0.9));
  const grains = buildGrains(flat(1), depth, W, H, { cut: 0.5 });
  assert.equal(count(grains), (W * H) / 2);
});

test('hash stays in range', () => {
  for (let i = 0; i < 5000; i++) {
    const v = hash(i, i % 5);
    assert.ok(v >= 0 && v < 1);
  }
});

test('a slope toward the right faces left', () => {
  const depth = new Float32Array(W * H).map((_, i) => (i % W) / W);
  const grains = buildGrains(flat(1), depth, W, H);
  assert.ok(grains[(W * 8 + 30) * STRIDE + 5] < -0.1);
});
