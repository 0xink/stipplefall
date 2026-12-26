// Depth estimation in a worker, so the page stays responsive.
// The model is fetched on first use only.
const LIBRARY = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
const MODEL = 'onnx-community/depth-anything-v2-small';

let estimator;
let latest;
let queue = Promise.resolve();

function load() {
  estimator ??= import(LIBRARY).then(async ({ pipeline, RawImage }) => {
    const run = await pipeline('depth-estimation', MODEL, {
      device: 'wasm',
      dtype: 'q8',
      progress_callback: (p) => {
        if (p.status === 'progress' && p.file.endsWith('.onnx')) {
          postMessage({ status: `Downloading depth model ${Math.round(p.progress)}%` });
        }
      },
    });
    return { run, RawImage };
  });
  return estimator;
}

async function estimate({ id, blob }) {
  if (id !== latest) return; // a newer picture is already waiting
  try {
    const { run, RawImage } = await load();
    postMessage({ status: 'Reading depth…' });
    const { depth } = await run(await RawImage.fromBlob(blob));
    postMessage({ id, depth: { data: depth.data, width: depth.width, height: depth.height } });
  } catch (error) {
    estimator = undefined; // so the next picture tries the download again
    postMessage({ id, error: String(error?.message ?? error) });
  }
}

// one at a time: the model cannot run two pictures at once
onmessage = ({ data }) => {
  latest = data.id;
  queue = queue.then(() => estimate(data));
};
