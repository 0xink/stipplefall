import { buildGrains } from './grains.js';
import { createRenderer } from './renderer.js';

const EXAMPLES = [
  { name: 'bust', title: 'Laurel' },
  { name: 'helmet', title: 'Fathom' },
  { name: 'lily', title: 'Lily' },
];
const STEP = 1000 / 60;
const $ = (s) => document.querySelector(s);
const canvas = $('#out');
const renderer = createRenderer(canvas);
const still = matchMedia('(prefers-reduced-motion: reduce)');

const settings = { light: 1, relief: 1, touch: 1, gravity: 1, grain: 1, contrast: 1.2, cut: 0, fps: 60 };
const pointer = { x: -1e6, y: -1e6, px: 0, py: 0, inside: false, down: false, last: -1e9 };
let picture;              // { bitmap, depth, title, number }
let grid = { w: 1, h: 1, cell: 2, origin: [0, 0] };
let burst = 0;
let tilt = [0, 0];
let lamp = [-0.6, 0.5];          // where the light is, -1..1, y up
let request = 0;

const say = (text) => { $('#status').textContent = text; };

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

function rebuild(scatter = 0) {
  if (!picture || !canvas.clientWidth || !canvas.clientHeight) return;
  const dpr = devicePixelRatio;
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  const cell = Math.max(1, Math.round(settings.grain * Math.max(1, dpr * 0.7)));
  const { bitmap, depth } = picture;
  const fit = Math.min((canvas.width * 0.94) / bitmap.width, (canvas.height * 0.96) / bitmap.height);
  const w = Math.max(1, Math.round((bitmap.width * fit) / cell));
  const h = Math.max(1, Math.round((bitmap.height * fit) / cell));
  grid = { w, h, cell, origin: [(canvas.width - w * cell) / 2, (canvas.height - h * cell) / 2] };
  renderer.load(
    buildGrains(sample(bitmap, w, h), depth && sample(depth, w, h), w, h, settings),
    scatter,
  );
  draw();
}

// ---- loading ----------------------------------------------------------------

let worker;
function estimateDepth(blob, id) {
  if (!worker) {
    worker = new Worker(new URL('./depth.js', import.meta.url), { type: 'module' });
    worker.onerror = () => say('Depth is unavailable: the picture stays flat.');
  }
  worker.onmessage = async ({ data }) => {
    if (data.id !== undefined && data.id !== request) return;
    if (data.status) return say(data.status);
    if (data.error) {
      console.warn(data.error);
      return say('Depth is unavailable: the picture stays flat.');
    }
    const { width, height } = data.depth;
    const image = new ImageData(width, height);
    data.depth.data.forEach((v, i) => image.data.set([v, v, v, 255], i * 4));
    picture.depth = await createImageBitmap(image);
    say('');
    rebuild();
  };
  worker.postMessage({ id, blob });
}

function show(bitmap, depth, title, number) {
  picture = { bitmap, depth, title, number };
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
  const [bitmap, depth] = await Promise.all([
    fetchBitmap(`examples/${name}.jpg`),
    fetchBitmap(`examples/${name}-depth.png`).catch(() => null),
  ]);
  if (id !== request) return;
  say('');
  show(bitmap, depth, title, i + 1);
}

let opened = EXAMPLES.length;
async function openFile(file) {
  if (!file?.type.startsWith('image/')) return say('That is not an image.');
  const id = ++request;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return say('That image could not be read.');
  }
  if (Math.max(bitmap.width, bitmap.height) > 1600) {
    const k = 1600 / Math.max(bitmap.width, bitmap.height);
    bitmap = await createImageBitmap(bitmap, { resizeWidth: Math.round(bitmap.width * k), resizeQuality: 'high' });
  }
  if (id !== request) return;
  show(bitmap, null, 'Study', ++opened);
  say('Preparing depth…');
  const copy = new OffscreenCanvas(bitmap.width, bitmap.height);
  copy.getContext('2d').drawImage(bitmap, 0, 0);
  estimateDepth(await copy.convertToBlob(), id);
}

// ---- simulation -------------------------------------------------------------

function step(now) {
  const moving = !still.matches;
  // tilt follows the pointer, and sways on its own when left alone
  const idle = now - pointer.last > 3000;
  const nx = idle ? (moving ? Math.sin(now / 1900) * 0.6 : 0) : (pointer.x / grid.w - 0.5) * 2;
  const ny = idle ? (moving ? Math.cos(now / 2700) * 0.25 : 0) : (pointer.y / grid.h - 0.5) * 2;
  const depth = settings.relief * grid.w * 0.07;
  tilt = [
    tilt[0] + (Math.max(-1, Math.min(1, nx)) * depth - tilt[0]) * 0.06,
    tilt[1] + (Math.max(-1, Math.min(1, ny)) * depth * 0.5 - tilt[1]) * 0.06,
  ];
  // the light follows the pointer, and circles slowly when left alone
  const to = !idle ? [pointer.x / grid.w * 2 - 1, 1 - pointer.y / grid.h * 2]
    : moving ? [Math.cos(now / 2600) * 0.8, 0.35 + Math.sin(now / 2600) * 0.45] : [-0.6, 0.5];
  lamp = lamp.map((v, i) => v + (Math.max(-1.2, Math.min(1.2, to[i])) - v) * 0.08);
  renderer.step({
    pointer: pointer.inside ? [pointer.x, pointer.y] : [-1e6, -1e6],
    push: pointer.inside ? [pointer.x - pointer.px, pointer.y - pointer.py] : [0, 0],
    tilt,
    radius: grid.w * 0.055 * settings.touch * (pointer.down ? 2.4 : 1),
    gravity: 0.11 * settings.gravity,
    floorY: (canvas.height - grid.origin[1]) / grid.cell - 1,
    burst,
    seed: (now % 997) / 97,
  });
  burst = 0;
  pointer.px = pointer.x;
  pointer.py = pointer.y;
}

const draw = () => renderer.draw({
  origin: grid.origin, tilt, cell: grid.cell, lamp, size: [grid.w, grid.h], strength: settings.light,
});

let previous = performance.now();
let owed = 0;
let drawn = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (now - drawn < 1000 / settings.fps - 2) return;
  drawn = now;
  owed = Math.min(owed + now - previous, STEP * 4); // fixed steps: same speed on any screen
  previous = now;
  while (owed >= STEP) { step(now); owed -= STEP; }
  draw();
}

const scatter = () => { burst = 14; };

// ---- input ------------------------------------------------------------------

function move(e) {
  const r = canvas.getBoundingClientRect();
  const x = ((e.clientX - r.left) * devicePixelRatio - grid.origin[0]) / grid.cell;
  const y = ((e.clientY - r.top) * devicePixelRatio - grid.origin[1]) / grid.cell;
  if (!pointer.inside) { pointer.px = x; pointer.py = y; }
  Object.assign(pointer, { x, y, inside: true, last: performance.now() });
}
canvas.addEventListener('pointermove', move);
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); move(e); pointer.down = true; });
canvas.addEventListener('pointerup', (e) => { pointer.down = false; if (e.pointerType === 'touch') pointer.inside = false; });
canvas.addEventListener('pointercancel', () => { pointer.down = pointer.inside = false; });
canvas.addEventListener('pointerleave', () => { pointer.inside = false; });

addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); openFile(e.dataTransfer.files[0]); });
addEventListener('paste', (e) => { if (e.clipboardData.files[0]) openFile(e.clipboardData.files[0]); });
$('#file').addEventListener('change', (e) => { openFile(e.target.files[0]); e.target.value = ''; });
$('#open').addEventListener('click', () => $('#file').click());
$('#scatter').addEventListener('click', scatter);

let resizing;
addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(rebuild, 150); });

const REBUILD = new Set(['grain', 'contrast', 'cut']);
function set(key, value) {
  const input = $(`#${key}`);
  input.value = value;
  settings[key] = Number(input.value); // the input clamps to its own range
  if (REBUILD.has(key)) rebuild();
}
for (const key of Object.keys(settings)) {
  $(`#${key}`).addEventListener('input', (e) => set(key, e.target.value));
}

// ---- export -----------------------------------------------------------------

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const filename = (ext) => `stipplefall-${picture.title.toLowerCase()}.${ext}`;

function savePng() {
  if (!picture) return;
  draw();
  canvas.toBlob((blob) => download(blob, filename('png')));
}

let recording = false;
function saveVideo() {
  if (!picture || recording) return;
  if (!window.MediaRecorder) return say('This browser cannot record video.');
  const chunks = [];
  const recorder = new MediaRecorder(canvas.captureStream(30), { videoBitsPerSecond: 16e6 });
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
    recording = false;
    say('');
    const type = recorder.mimeType;
    download(new Blob(chunks, { type }), filename(type.includes('mp4') ? 'mp4' : 'webm'));
  };
  recording = true;
  say('Recording 6 seconds…');
  recorder.start();
  setTimeout(scatter, 800);
  setTimeout(() => recorder.stop(), 6000);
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

await customElements.whenDefined('command-palette');
const palette = $('command-palette');
palette.commands = () => [
  { group: 'picture', title: 'Open image…', run: () => $('#file').click() },
  ...EXAMPLES.map(({ title }, i) => ({ group: 'example', title, run: () => openExample(i) })),
  { group: 'play', title: 'Scatter', run: scatter },
  { group: 'export', title: 'Save PNG', run: savePng },
  { group: 'export', title: 'Record video', run: saveVideo },
  ...Object.keys(settings).map((key) => ({
    group: 'set', title: key, number: true,
    run: (n) => (n === undefined ? $(`#${key}`).focus() : set(key, n)),
  })),
];
$('#commands').addEventListener('click', () => palette.open());

function rain() {
  const art = $('#rain');
  const g = art.getContext('2d');
  const drops = Array.from({ length: 2600 }, () => [Math.random() * art.width, Math.random() * art.height, 0.4 + Math.random()]);
  g.fillStyle = '#ebe7dc';
  const fall = () => {
    if (!$('splash-screen')) return;
    requestAnimationFrame(fall);
    g.clearRect(0, 0, art.width, art.height);
    for (const d of drops) {
      if (!still.matches) d[1] = (d[1] + d[2] * 0.6) % art.height;
      g.fillRect(d[0], d[1], 1.5, 1.5);
    }
  };
  fall();
}

if (renderer) {
  rain();
  await openExample(0);
  requestAnimationFrame(frame);
  // splash leaving: let the picture assemble again where it can be seen
  addEventListener('enter', () => { if (!still.matches) rebuild(500); });
} else {
  say('This page needs WebGL2.');
  $('splash-screen')?.remove();
}
