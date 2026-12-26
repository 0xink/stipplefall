import { STRIDE } from './grains.js';

// WebGL2. Grains live on the GPU:
// transform feedback writes each step's positions into a second buffer.

const UPDATE = `#version 300 es
layout(location=0) in vec4 home;    // x, y, depth, shade
layout(location=1) in vec4 motion;  // offset.xy, velocity.xy
layout(location=2) in float loose;  // seconds of free fall left
uniform vec2 pointer, push, tilt;
uniform float radius, gravity, floorY, burst;
uniform uint seed;
out vec4 outMotion;
out float outLoose;

// integers, because sine-based noise turns into stripes across a few hundred thousand grains
float random(uint salt){
  uint h = uint(gl_VertexID) * 0x9e3779b1u ^ (seed + salt) * 0x85ebca6bu;
  h = (h ^ (h >> 16)) * 0x7feb352du;
  h = (h ^ (h >> 15)) * 0x846ca68bu;
  return float(h >> 8) / 16777216.;
}

void main(){
  vec2 off = motion.xy, vel = motion.zw;
  float free = loose;
  vec2 away = home.xy + tilt * (home.z - .5) + off - pointer;
  float d = length(away);
  if (d < radius) {
    float k = 1. - d / radius;
    vel += away / max(d, .001) * k * (.25 + .6 * random(0u)) + push * k * .12;
    free = .5 + random(1u);
  }
  if (burst > 0.) {
    vec2 r = vec2(random(2u), random(3u)) - .5;
    vel += r * burst;
    free = .4 + random(4u) * 1.4;
  }
  if (free > 0.) {
    vel = vel * .985 + vec2(0., gravity);
    free -= 1. / 60.;
  } else {
    vel = vel * .84 - off * .018;   // damped spring back into the picture
  }
  off += vel;
  // the same for a grain on every step, so the pile does not shimmer
  float ground = floorY - float(gl_VertexID % 7);
  if (home.y + off.y > ground && free > 0.) {
    off.y = ground - home.y;
    vel = vec2(vel.x * .7, -vel.y * .25);
  }
  outMotion = vec4(off, vel);
  outLoose = free;
}`;

const DRAW = `#version 300 es
layout(location=0) in vec4 home;
layout(location=1) in vec4 motion;
layout(location=3) in vec3 surface; // level, normal.xy
uniform vec2 canvas, origin, tilt, lamp, size;
uniform float cell, strength;
out float shade;
void main(){
  // Snapped to the grain grid, so flat areas do not cover each other. Each grain rounds a little
  // differently, or the gaps opened by the tilt would line up into contour lines.
  vec2 nudge = vec2(fract(home.w * 91.7), fract(home.w * 57.3)) - .5;
  vec2 p = origin + (floor(home.xy + tilt * (home.z - .5) + motion.xy + nudge) + .5) * cell;
  gl_Position = vec4(p / canvas * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  gl_PointSize = cell;
  shade = home.w;

  // one hard side light with a gloss and a rim
  vec3 n = vec3(surface.yz, sqrt(max(0., 1. - dot(surface.yz, surface.yz))));
  vec3 l = normalize(vec3(lamp * 1.6, .7));
  float key = max(dot(n, l), 0.);
  float gloss = pow(max(reflect(-l, n).z, 0.), 24.);
  float rim = pow(1. - n.z, 2.);
  vec2 spot = (lamp * vec2(.5, -.5) + .5) * size;
  float near = 1.35 - .5 * smoothstep(0., 1.1, distance(home.xy, spot) / size.y);
  float light = (.45 + .9 * key * key + gloss * .8 + rim * key) * near;
  if (surface.x >= mix(1., light, strength)) gl_Position = vec4(2., 2., 0., 1.);
}`;

const INK = `#version 300 es
precision mediump float;
in float shade;
out vec4 color;
void main(){
  color = vec4(vec3(.922, .906, .863) * shade, 1.);
}`;

const NOTHING = `#version 300 es
precision mediump float;
out vec4 color;
void main(){
  color = vec4(0.);
}`;

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
  if (!gl) return null;

  const program = (vertex, fragment, varyings) => {
    const p = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(p, shader);
    }
    if (varyings) gl.transformFeedbackVaryings(p, varyings, gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const names = new Map();
    return { p, u: (n) => names.get(n) ?? names.set(n, gl.getUniformLocation(p, n)).get(n) };
  };

  const update = program(UPDATE, NOTHING, ['outMotion', 'outLoose']);
  const paint = program(DRAW, INK);
  const home = gl.createBuffer();
  const states = [gl.createBuffer(), gl.createBuffer()];
  const arrays = [gl.createVertexArray(), gl.createVertexArray()];
  const feedback = gl.createTransformFeedback();
  let count = 0;
  let front = 0;

  arrays.forEach((array, i) => {
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, home);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, STRIDE * 4, 0);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, STRIDE * 4, 16);
    gl.bindBuffer(gl.ARRAY_BUFFER, states[i]);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, 16);
  });
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  return {
    /** New grains. With `scatter`, they start away from home and assemble. */
    load(grains, scatter) {
      count = grains.length / STRIDE;
      const state = new Float32Array(count * 5);
      if (scatter) {
        for (let i = 0; i < count; i++) {
          state[i * 5] = (Math.random() - 0.5) * scatter;
          state[i * 5 + 1] = (Math.random() - 0.5) * scatter;
        }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, home);
      gl.bufferData(gl.ARRAY_BUFFER, grains, gl.STATIC_DRAW);
      for (const buffer of states) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, state, gl.DYNAMIC_COPY);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    },

    step({ pointer, push, tilt, radius, gravity, floorY, burst, seed }) {
      if (!count) return;
      gl.useProgram(update.p);
      gl.uniform2fv(update.u('pointer'), pointer);
      gl.uniform2fv(update.u('push'), push);
      gl.uniform2fv(update.u('tilt'), tilt);
      gl.uniform1f(update.u('radius'), radius);
      gl.uniform1f(update.u('gravity'), gravity);
      gl.uniform1f(update.u('floorY'), floorY);
      gl.uniform1f(update.u('burst'), burst);
      gl.uniform1ui(update.u('seed'), seed);
      gl.bindVertexArray(arrays[front]);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, feedback);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, states[1 - front]);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.endTransformFeedback();
      gl.disable(gl.RASTERIZER_DISCARD);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
      front = 1 - front;
    },

    draw({ origin, tilt, cell, lamp, size, strength }) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!count) return;
      gl.useProgram(paint.p);
      gl.uniform2f(paint.u('canvas'), canvas.width, canvas.height);
      gl.uniform2fv(paint.u('origin'), origin);
      gl.uniform2fv(paint.u('tilt'), tilt);
      gl.uniform1f(paint.u('cell'), cell);
      gl.uniform2fv(paint.u('lamp'), lamp);
      gl.uniform2fv(paint.u('size'), size);
      gl.uniform1f(paint.u('strength'), strength);
      gl.bindVertexArray(arrays[front]);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.bindVertexArray(null);
    },
  };
}
