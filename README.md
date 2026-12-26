# stipplefall

[![CI](https://github.com/0xink/stipplefall/actions/workflows/ci.yml/badge.svg)](https://github.com/0xink/stipplefall/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/0xink/stipplefall?color=555)](LICENSE)
[![Live demo](https://img.shields.io/badge/live_demo-try_it-555)](https://0xink.github.io/stipplefall/)

<p align="center"><img src="docs/demo.gif" alt="A marble bust drawn in grains, lit by a moving light, swept apart and reforming, then a moth" width="600"></p>

Photos drawn as grains of light. Move the mouse to light them, touch them and they fall, then find their way back.

**[Try it live](https://0xink.github.io/stipplefall/)**

## What it does

- Opens on an example; drop, paste or open your own image.
- Move or drag to disturb the grains, or press Scatter. With the picture focused, arrow keys work too.
- Sliders for light, relief, touch and gravity, more under Advanced, and Ctrl+K for commands.
- Estimates depth from the single photo, for relief and lighting.
- Saves a PNG, or a six-second clip at half resolution (MP4 where the browser can, otherwise WebM).
- Your image stays in the browser.

## How it works

The picture is dithered: brightness is mostly how many grains are on, with a slight variation between them. A tile of approximate blue noise decides which ones, which keeps them from clumping. [Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small) (Apache-2.0) runs once per photo through [transformers.js](https://github.com/huggingface/transformers.js). Surface direction comes from the depth, so a light can switch spare grains on and off. WebGL2 transform feedback moves the grains on the GPU in fixed time steps.

## Run and test

    npm start      # http://localhost:8000, needs python3
    npm test       # needs Node; CI uses 22

## Limits

- Needs WebGL2.
- Your own photos need the depth model and its library, downloaded from Hugging Face and jsDelivr on first use. The examples come with their depth already worked out.
- Depth from one photo is a guess: hair, glass and thin edges can go wrong.
- Works best with a dark background and one strong light.

## Credits

Example images were generated locally with Z-Image Turbo. The interface type is JetBrains Mono (SIL OFL).
