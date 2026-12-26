import { download, record } from './export.js';
import { buildGrains } from './grains.js';
import { createPacer } from './pacer.js';
import { createRenderer } from './renderer.js';
import { createTitle } from './title.js';
import { needsWebGL2 } from '../ui/needs-webgl2.js';

const EXAMPLES = [
  { name: 'bust', title: 'Laurel' },
  { name: 'helmet', title: 'Fathom' },
  { name: 'lily', title: 'Lily' },
  { name: 'hand', title: 'Reach' },
  { name: 'moth', title: 'Moth' },
];
const STEP = 1000 / 60;
const FLAT = 'Depth is unavailable: the picture stays flat.';
// how the picture answers the pointer and the light
const PARALLAX = 0.07; // tilt at full relief, as a share of the picture's width
const TOUCH_RADIUS = 0.055; // of the grid width
const PRESS_BOOST = 2.4;
const GRAVITY = 0.11;
const TILT_EASE = 0.06; // share of the remaining distance covered each step
const LAMP_EASE = 0.08;
const IDLE_AFTER = 3000; // ms without the pointer before the picture moves by itself
const REST = [-0.6, 0.5]; // light position when nothing should move
// settings that only take effect once the grains are built again
const REBUILD = new Set(['grain', 'contrast', 'cut']);

const $ = (s) => document.querySelector(s);
const canvas = $('#out');
const still = matchMedia('(prefers-reduced-motion: reduce)');
let renderer = createRenderer(canvas);

const settings = {
  light: 1,
  relief: 1,
  touch: 1,
  gravity: 1,
  grain: 1,
  contrast: 1.2,
  cut: 0,
  fps: 60,
};
const pointer = { x: 0, y: 0, px: 0, py: 0, inside: false, down: false, last: -Infinity };
let picture; // { bitmap, depth, title }
let grid = { w: 1, h: 1, cell: 1, origin: [0, 0] };
let shown = ''; // canvas size the grains were built for
let resolution = 1; // lowered while recording, so clips stay small and sharp
let burst = 0;
let tilt = [0, 0];
let lamp = [...REST];
let request = 0; // counts pictures asked for, so late arrivals can be dropped
let awaiting = 0; // the request whose depth is still being worked out
let woke = 0; // last change made some other way than with the pointer

const say = (text) => {
  $('#status').textContent = text;
};

// ---- picture → grains -------------------------------------------------------

function sample(source, w, h) {
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, 0, 0, w, h);
  const { data } = g.getImageData(0, 0, w, h);
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) {
    out[i] = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) / 255;
  }
  return out;
}

const canvasSize = () => `${canvas.clientWidth}x${canvas.clientHeight}@${devicePixelRatio}`;

function rebuild(scatter = 0) {
  if (!renderer || !picture || !canvas.clientWidth || !canvas.clientHeight) return;
  shown = canvasSize();
  const dpr = devicePixelRatio * resolution;
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  const cell = Math.max(1, Math.round(settings.grain * Math.max(1, dpr * 0.7)));
  const { bitmap, depth } = picture;
  const fit = Math.min(
    (canvas.width * 0.94) / bitmap.width,
    (canvas.height * 0.96) / bitmap.height,
  );
  const w = Math.max(1, Math.round((bitmap.width * fit) / cell));
  const h = Math.max(1, Math.round((bitmap.height * fit) / cell));
  // whole pixels, or the grain grid would straddle them
  const origin = [
    Math.floor((canvas.width - w * cell) / 2),
    Math.floor((canvas.height - h * cell) / 2),
  ];
  grid = { w, h, cell, origin };
  renderer.load(
    buildGrains(sample(bitmap, w, h), depth && sample(depth, w, h), w, h, settings),
    scatter,
  );
  woke = performance.now();
  draw();
}

let pending;
function rebuildSoon() {
  clearTimeout(pending);
  pending = setTimeout(rebuild, 120);
}

// ---- loading ----------------------------------------------------------------

let worker;
function estimateDepth(blob, id) {
  if (!worker) {
    worker = new Worker(new URL('./depth.js', import.meta.url), { type: 'module' });
    worker.onerror = () => say(FLAT);
    worker.onmessage = async ({ data }) => {
      // progress belongs to whichever picture is waiting; say nothing if that one has been replaced
      if (data.status) {
        if (awaiting === request) say(data.status);
        return;
      }
      if (data.id !== request) return;
      if (data.error) {
        console.warn(data.error);
        return say(FLAT);
      }
      const { width, height } = data.depth;
      const image = new ImageData(width, height);
      data.depth.data.forEach((v, i) => image.data.set([v, v, v, 255], i * 4));
      const depth = await createImageBitmap(image);
      if (data.id !== request) return;
      picture.depth = depth;
      say('');
      rebuild();
    };
  }
  awaiting = id;
  worker.postMessage({ id, blob });
}

function show(bitmap, depth, title, number) {
  picture = { bitmap, depth, title };
  $('#title').textContent = title;
  $('#number').textContent = `Nº ${String(number).padStart(2, '0')}`;
  rebuild(still.matches ? 0 : 500);
}

async function fetchBitmap(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return createImageBitmap(await response.blob());
}

async function openExample(i) {
  const id = ++request;
  const { name, title } = EXAMPLES[i];
  try {
    const [bitmap, depth] = await Promise.all([
      fetchBitmap(`examples/${name}.jpg`),
      fetchBitmap(`examples/${name}-depth.png`).catch(() => null),
    ]);
    if (id !== request) return;
    say('');
    show(bitmap, depth, title, i + 1);
  } catch (error) {
    console.warn(error);
    if (id === request) say('That example could not be loaded.');
  }
}

let opened = EXAMPLES.length;
async function openFile(file) {
  if (!file?.type.startsWith('image/')) return say('That is not an image.');
  const id = ++request;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const k = 1600 / Math.max(bitmap.width, bitmap.height);
    if (k < 1) {
      bitmap = await createImageBitmap(bitmap, {
        resizeWidth: Math.round(bitmap.width * k),
        resizeQuality: 'high',
      });
    }
  } catch {
    return say('That image could not be read.');
  }
  if (id !== request) return;
  show(bitmap, null, 'Study', ++opened);
  say('Preparing depth…');
  const copy = new OffscreenCanvas(bitmap.width, bitmap.height);
  copy.getContext('2d').drawImage(bitmap, 0, 0);
  const blob = await copy.convertToBlob();
  if (id === request) estimateDepth(blob, id); // a newer picture may have arrived meanwhile
}

// ---- simulation -------------------------------------------------------------

/** Where the view should tilt (-1..1) and the light should sit (-1..1, y up). */
function aim(now) {
  if (now - pointer.last < IDLE_AFTER) {
    const x = (pointer.x / grid.w) * 2 - 1;
    const y = (pointer.y / grid.h) * 2 - 1;
    return { view: [x, y], light: [x, -y] };
  }
  if (still.matches) return { view: [0, 0], light: REST };
  // left alone: a slow sway, and the light circling
  return {
    view: [Math.sin(now / 1900) * 0.6, Math.cos(now / 2700) * 0.25],
    light: [Math.cos(now / 2600) * 0.8, 0.35 + Math.sin(now / 2600) * 0.45],
  };
}

const clamp = (v, limit) => Math.max(-limit, Math.min(limit, v));

function step(now) {
  const { view, light } = aim(now);
  const reach = settings.relief * grid.w * PARALLAX;
  tilt = tilt.map((t, i) => t + (clamp(view[i], 1) * reach * (i ? 0.5 : 1) - t) * TILT_EASE);
  lamp = lamp.map((v, i) => v + (clamp(light[i], 1.2) - v) * LAMP_EASE);
  renderer.step({
    pointer: pointer.inside ? [pointer.x, pointer.y] : [-1e6, -1e6],
    push: pointer.inside ? [pointer.x - pointer.px, pointer.y - pointer.py] : [0, 0],
    tilt,
    radius: grid.w * TOUCH_RADIUS * settings.touch * (pointer.down ? PRESS_BOOST : 1),
    gravity: GRAVITY * settings.gravity,
    floorY: (canvas.height - grid.origin[1]) / grid.cell - 1,
    burst,
    seed: Math.floor(now),
  });
  burst = 0;
  pointer.px = pointer.x;
  pointer.py = pointer.y;
}

const draw = () =>
  renderer.draw({
    origin: grid.origin,
    tilt,
    cell: grid.cell,
    lamp,
    size: [grid.w, grid.h],
    strength: settings.light,
  });

const pace = createPacer();
let previous = 0;
let owed = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const splash = $('splash-screen');
  const covered = splash && !splash.leaving;
  const resting = still.matches && now - Math.max(pointer.last, woke) > 5000;
  if (((covered || resting) && !recording) || !pace(now, settings.fps)) return;
  owed = Math.min(owed + now - previous, STEP * 4); // fixed steps: same speed on any screen
  previous = now;
  // the slack stops timer jitter from alternating between no step and two
  while (owed >= STEP - 2) {
    step(now);
    owed -= STEP;
  }
  draw();
}

function scatter() {
  burst = 14;
  woke = performance.now();
}

// ---- input ------------------------------------------------------------------

function point(x, y) {
  if (!pointer.inside) {
    pointer.px = x;
    pointer.py = y;
  }
  Object.assign(pointer, { x, y, inside: true, last: performance.now() });
}

function move(e) {
  if (!e.isPrimary) return; // a second finger would otherwise fling grains between the two
  const r = canvas.getBoundingClientRect();
  const scale = canvas.width / r.width;
  point(
    ((e.clientX - r.left) * scale - grid.origin[0]) / grid.cell,
    ((e.clientY - r.top) * scale - grid.origin[1]) / grid.cell,
  );
}

const release = () => {
  pointer.inside = pointer.down = false;
};
canvas.addEventListener('pointermove', move);
canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary) return;
  canvas.setPointerCapture(e.pointerId);
  move(e);
  pointer.down = true;
});
canvas.addEventListener('pointerup', (e) => {
  if (!e.isPrimary) return;
  pointer.down = false;
  if (e.pointerType === 'touch') pointer.inside = false;
});
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', release);
canvas.addEventListener('blur', release);
canvas.addEventListener('keydown', (e) => {
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
    e.key
  ];
  if (!way) return;
  e.preventDefault();
  const from = pointer.inside ? pointer : { x: grid.w / 2, y: grid.h / 2 };
  point(from.x + way[0] * grid.w * 0.04, from.y + way[1] * grid.w * 0.04);
});

// restored contexts come back empty
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => {
  renderer = createRenderer(canvas);
  rebuild();
});

addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  openFile(e.dataTransfer.files[0]);
});
addEventListener('paste', (e) => {
  if (e.clipboardData.files[0]) openFile(e.clipboardData.files[0]);
});
$('#file').addEventListener('change', (e) => {
  openFile(e.target.files[0]);
  e.target.value = '';
});
$('#open').addEventListener('click', () => $('#file').click());
$('#scatter').addEventListener('click', scatter);

const refit = () => {
  if (canvasSize() !== shown) rebuildSoon();
};
new ResizeObserver(refit).observe(canvas);
addEventListener('resize', refit); // a screen with another pixel density leaves the CSS size alone

function set(key, value) {
  const input = $(`#${key}`);
  input.value = value; // ranges clamp to their limits
  if (input.value === '') {
    // a list refuses anything it does not offer
    input.value = settings[key];
    const refusal = `${input.labels[0].firstChild.textContent.trim()} does not offer ${value}.`;
    say(refusal);
    setTimeout(() => {
      if ($('#status').textContent === refusal) say('');
    }, 4000);
    return;
  }
  settings[key] = Number(input.value);
  woke = performance.now();
  if (REBUILD.has(key)) rebuildSoon();
}
for (const key of Object.keys(settings)) {
  $(`#${key}`).addEventListener('input', (e) => set(key, e.target.value));
}

// ---- export -----------------------------------------------------------------

const filename = (extension) => `stipplefall-${picture.title.toLowerCase()}.${extension}`;

function savePng() {
  if (!picture) return;
  draw();
  canvas.toBlob((blob) => download(blob, filename('png')));
}

let recording = false;
async function saveVideo() {
  if (!picture || recording) return;
  if (!window.MediaRecorder) return say('This browser cannot record video.');
  recording = true;
  resolution = 0.5;
  rebuild();
  say('Recording 6 seconds…');
  const burstLater = setTimeout(scatter, 800);
  try {
    const clip = await record(canvas, 6000);
    download(clip, filename(clip.type.includes('mp4') ? 'mp4' : 'webm'));
    say('');
  } catch (error) {
    console.warn(error);
    say('The video could not be recorded.');
  } finally {
    clearTimeout(burstLater);
    recording = false;
    resolution = 1;
    rebuild();
  }
}
$('#png').addEventListener('click', savePng);
$('#video').addEventListener('click', saveVideo);

// ---- menus and commands -----------------------------------------------------

await customElements.whenDefined('ui-menu');
EXAMPLES.forEach(({ title }, i) => {
  const button = document.createElement('button');
  button.className = 'btn';
  button.textContent = title;
  button.addEventListener('click', () => openExample(i));
  $('#examples .ui-pop').append(button);
});

function focusSetting(key) {
  const input = $(`#${key}`);
  input.closest('details')?.setAttribute('open', '');
  input.focus();
}

await customElements.whenDefined('command-palette');
const palette = $('command-palette');
palette.commands = () => [
  { group: 'picture', title: 'Open image…', run: () => $('#file').click() },
  ...EXAMPLES.map(({ title }, i) => ({ group: 'example', title, run: () => openExample(i) })),
  { group: 'play', title: 'Scatter', run: scatter },
  { group: 'export', title: 'Save PNG', run: savePng },
  { group: 'export', title: 'Record video', run: saveVideo },
  ...Object.keys(settings).map((key) => ({
    group: 'set',
    title: $(`#${key}`).labels[0].firstChild.textContent.trim() + (key === 'fps' ? ' (fps)' : ''),
    number: true,
    run: (n) => (n === undefined ? focusSetting(key) : set(key, n)),
  })),
];
$('#commands').addEventListener('click', () => palette.open());

// ---- start ------------------------------------------------------------------

const splash = $('splash-screen');
if (renderer) {
  const behind = document.querySelectorAll('header, main, footer');
  behind.forEach((el) => {
    el.inert = true;
  });
  splash.paint = createTitle(splash, still);
  addEventListener('enter', () => {
    behind.forEach((el) => {
      el.inert = false;
    });
    if (!still.matches) rebuild(500); // assemble again where it can be seen
  });
  await openExample(0);
  requestAnimationFrame(frame);
} else {
  needsWebGL2();
}
