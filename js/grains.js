// Turns brightness and depth into grains. Pure functions, so they can be tested without a browser.

/** Stable pseudo-random number in [0, 1) for a grain index and a salt. */
export function hash(i, salt = 0) {
  let h = i ^ Math.imul(salt + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const STRIDE = 7;
const HEADROOM = 1.8; // spare grains for the light to switch on

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Box blur, rows then columns. Depth arrives in 256 steps, which would light up as stripes. */
function soften(values, width, height, radius) {
  const pass = (from, lines, length, stride, step) => {
    const to = new Float32Array(from.length);
    for (let line = 0; line < lines; line++) {
      const at = (i) => from[line * stride + Math.min(length - 1, Math.max(0, i)) * step];
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += at(i);
      for (let i = 0; i < length; i++) {
        to[line * stride + i * step] = sum / (radius * 2 + 1);
        sum += at(i + radius + 1) - at(i - radius);
      }
    }
    return to;
  };
  return pass(pass(values, height, width, width, 1), width, height, 1, width);
}

/**
 * lum and depth are width*height arrays in [0, 1]; larger depth is nearer.
 * Returns STRIDE floats per grain: x, y, depth, shade, level, nx, ny. x and y are in grain units.
 * A grain shows while `level` is below the light falling on it, so level < 1 is the unlit picture.
 */
export function buildGrains(lum, depth, width, height, { contrast = 1.2, cut = 0 } = {}) {
  const out = new Float32Array(width * height * STRIDE);
  let n = 0;
  const at = (x, y) => lum[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];
  // surface direction from the depth a few grains either side
  const reach = Math.max(2, Math.round(width / 160));
  const smooth = depth && soften(soften(depth, width, height, reach * 2), width, height, reach * 2);
  const far = (x, y) => smooth[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];
  const steep = (width * 0.35) / (reach * 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (depth && depth[i] < cut) continue;
      // sharpen, so detail survives the grain
      const blur = (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) / 4;
      const sharp = Math.min(1, Math.max(0, lum[i] + (lum[i] - blur) * 1.5));
      // the lower edge is high enough to leave a dark backdrop completely empty
      const v = smoothstep(0.14, 0.88, sharp) ** contrast;
      if (hash(i) >= v * HEADROOM) continue;
      let nx = 0, ny = 0;
      if (depth) {
        nx = (far(x - reach, y) - far(x + reach, y)) * steep;
        ny = (far(x, y + reach) - far(x, y - reach)) * steep; // y points up
        const length = Math.hypot(nx, ny, 1);
        nx /= length;
        ny /= length;
      }
      const spread = hash(i, 3) > 0.985 ? 7 : 0.9; // a few grains wander: ragged edges
      out[n++] = x + (hash(i, 1) - 0.5) * spread;
      out[n++] = y + (hash(i, 2) - 0.5) * spread;
      out[n++] = depth ? depth[i] : 0.5;
      out[n++] = 0.78 + 0.22 * hash(i, 4);
      out[n++] = hash(i) / v;
      out[n++] = nx;
      out[n++] = ny;
    }
  }
  return out.slice(0, n);
}
