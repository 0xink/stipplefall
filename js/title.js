// The splash title, drawn the same way as the pictures:
// lit grains, a moving light, a few that fall.
import { blueNoise, TILE } from './noise.js';

const thresholds = blueNoise();

/** A replacement `paint(canvas)` for <splash-screen>. */
export function createTitle(splash, still) {
  let size;
  let grains;
  let drops;
  let cell;

  function build(canvas, width, height) {
    canvas.width = width;
    canvas.height = height;
    cell = Math.max(1, Math.round(devicePixelRatio * 1.4));
    const mask = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    const text = splash.getAttribute('heading');
    const font = (px) => `800 ${px}px ${getComputedStyle(splash).fontFamily}`;
    mask.font = font(100);
    mask.font = font(Math.min((100 * width * 0.96) / mask.measureText(text).width, height * 0.62));
    mask.textAlign = 'center';
    mask.textBaseline = 'middle';
    mask.fillText(text, width / 2, height * 0.42);
    const { data } = mask.getImageData(0, 0, width, height);
    grains = [];
    for (let y = 0; y < height; y += cell) {
      for (let x = 0; x < width; x += cell) {
        if (data[(y * width + x) * 4 + 3] > 127) {
          grains.push([x, y, thresholds[((y / cell) % TILE) * TILE + ((x / cell) % TILE)]]);
        }
      }
    }
    drops = Array.from({ length: 320 }, () => fresh(Math.random() * height));
  }

  const fresh = (fallen = 0) => {
    const [x, y] = grains[Math.floor(Math.random() * grains.length)];
    return { x, y: y + fallen, speed: (0.4 + Math.random()) * cell };
  };

  return (canvas) => {
    const width = Math.round(canvas.clientWidth * devicePixelRatio);
    const height = Math.round(canvas.clientHeight * devicePixelRatio);
    if (!width || !height) return;
    const key = `${width}x${height} ${document.fonts.status}`;
    if (key !== size) {
      size = key;
      build(canvas, width, height);
    }
    const g = canvas.getContext('2d');
    const sweep = still.matches ? 0.3 : 0.5 + 0.55 * Math.sin(performance.now() / 1400);
    g.clearRect(0, 0, width, height);
    g.fillStyle = '#ebe7dc';
    for (const [x, y, threshold] of grains) {
      const beam = 1 - Math.abs(x + (y - height * 0.4) * 0.6 - width * sweep) / (width * 0.35);
      if (threshold < 0.35 + 0.65 * Math.max(0, beam)) g.fillRect(x, y, cell, cell);
    }
    if (still.matches) return;
    drops.forEach((drop, i) => {
      drop.y += drop.speed;
      g.fillRect(drop.x, drop.y, cell, cell);
      if (drop.y > height) drops[i] = fresh();
    });
  };
}
