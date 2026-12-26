/** Stable pseudo-random number in [0, 1) for an index and a salt. */
export function hash(i, salt = 0) {
  let h = i ^ Math.imul(salt + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const TILE = 128;
const KERNEL = [1, 4, 6, 4, 1];

/**
 * A repeating tile of thresholds with no clumps (approximately blue noise): start from white noise,
 * then keep removing the slow variation and spreading the values evenly over [0, 1) again.
 */
export function blueNoise(rounds = 6) {
  const values = Float32Array.from({ length: TILE * TILE }, (_, i) => hash(i, 9));
  const order = Array.from(values.keys());
  for (let round = 0; round < rounds; round++) {
    const detail = values.map((value, i) => {
      const x = i % TILE;
      const y = (i - x) / TILE;
      let blur = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const row = ((y + dy + TILE) % TILE) * TILE;
        for (let dx = -2; dx <= 2; dx++)
          blur += values[row + ((x + dx + TILE) % TILE)] * KERNEL[dx + 2] * KERNEL[dy + 2];
      }
      return value - blur / 256;
    });
    order.sort((a, b) => detail[a] - detail[b]);
    order.forEach((i, rank) => {
      values[i] = (rank + 0.5) / values.length;
    });
  }
  return values;
}
