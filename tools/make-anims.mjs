// Draws the app's animations frame by frame and writes them to src/animations/.
//
//   node tools/make-anims.mjs [preview-dir]
//
// With a preview directory, also writes a PNG contact sheet of every animation there.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Frame, encodeAnim, previewPng } from "./anim.mjs";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "animations");
const PREVIEW = process.argv[2];
const FPS = 25;

/** Seeded random numbers, so every run draws the same frames. */
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// ---- Fire -------------------------------------------------------------------------------------------------------
//
// The classic "Doom fire": a grid of heat, fed along its bottom row. Every step, each cell's heat rises one row,
// drifts a pixel left or right and cools a little at random, so flames lick up and flicker. The grid is the screen
// plus a few rows below it, so the feed row itself is never seen.

/** The box's width: the whole screen, 72 px, or a narrower box over just the digits that change. */
let W = 72;
const H = 16;
const BELOW = 3;
const MAX_HEAT = 36;

/** Heat to colour: black, deep red, orange, yellow, near white; cool heat is translucent so flame tips are soft. */
const STOPS = [
  [0, rgb("#000000")],
  [4, rgb("#5A0A04")],
  [10, rgb("#B3200B")],
  [17, rgb("#E8550F")],
  [24, rgb("#FF9A1F")],
  [30, rgb("#FFD24A")],
  [36, rgb("#FFF6C8")],
];
function heatColor(h) {
  for (let i = 1; i < STOPS.length; i++) {
    const [h1, c1] = STOPS[i];
    const [h0, c0] = STOPS[i - 1];
    if (h <= h1) return mix(c0, c1, (h - h0) / (h1 - h0));
  }
  return STOPS[STOPS.length - 1][1];
}
const heatAlpha = (h) => (h <= 0 ? 0 : h >= 4 ? 255 : 70 + (h - 1) * 60);

class Fire {
  constructor(rand) {
    this.rand = rand;
    this.heat = Array.from({ length: H + BELOW }, () => new Float32Array(W));
  }

  /** Sets the feed row: `feed(x)` gives the heat fed in at column x. */
  feed(fn) {
    for (let x = 0; x < W; x++) this.heat[H + BELOW - 1][x] = fn(x);
  }

  /**
   * One step, in place as in the original: going up each column, every cell's heat moves to the row above, shifted
   * by up to a pixel sideways and cooled by 0 to `cooling`. Writing in place keeps the flames whole; the columns are
   * walked left to right and right to left in turn, so the flames do not lean one way. `drift` is the chance that
   * heat moves sideways at all: low for a small, steady flame, 1 for a wild fire.
   */
  step(cooling = 1, drift = 1) {
    this.flip = !this.flip;
    for (let i = 0; i < W; i++) {
      const x = this.flip ? i : W - 1 - i;
      for (let y = 1; y < H + BELOW; y++) {
        const h = this.heat[y][x];
        const r = this.rand() < drift ? Math.floor(this.rand() * 3) : 1;
        const nx = Math.min(W - 1, Math.max(0, x - r + 1));
        this.heat[y - 1][nx] = h <= 0 ? 0 : Math.max(0, h - Math.floor(this.rand() * (cooling + 1)));
      }
    }
  }

  draw(frame) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const h = this.heat[y][x];
        if (h > 0) frame.set(x, y, heatColor(h), heatAlpha(h));
      }
    }
  }

  hotCells(min) {
    const out = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (this.heat[y][x] >= min) out.push([x, y]);
    return out;
  }
}

/** An ember: rises, drifts with the heat, cools from yellow through red to grey ash, and fades out. */
const EMBER = [rgb("#FFE082"), rgb("#FF9800"), rgb("#E64A19"), rgb("#6D6D6D")];
class Ember {
  constructor(x, y, vx, vy, life) {
    Object.assign(this, { x, y, vx, vy, life, age: 0 });
  }
  step() {
    this.x += this.vx;
    this.y += this.vy;
    this.age++;
  }
  draw(frame) {
    const t = this.age / this.life;
    if (t >= 1) return;
    const k = t * (EMBER.length - 1);
    const i = Math.min(EMBER.length - 2, Math.floor(k));
    frame.set(this.x, this.y, mix(EMBER[i], EMBER[i + 1], k - i), t < 0.6 ? 255 : 255 * (1 - (t - 0.6) / 0.4));
  }
  get alive() {
    return this.age < this.life && this.y > -1;
  }
}


// ---- The timeline every effect shares ---------------------------------------------------------------------------
//
// Idle: 50 frames (2 s), looped, in the 10 px on the left of today's screen. Sweep: 96 frames (3.84 s), played once.
// From COVER_FROM to COVER_TO nothing behind shows through: the app swaps today's number for the numbers then. A
// backdrop fades in before that window and out after it, so the screen dissolves rather than switches.

const IDLE_FRAMES = 50;
const SWEEP_FRAMES = 96;
const COVER_FROM = 30;
const COVER_TO = 48;
const RAMP = 7;

/** Backdrop opacity at sweep frame f: 0, ramping to 255 over the frames before the cover, and back after it. */
function coverAlpha(f) {
  if (f < COVER_FROM - RAMP || f > COVER_TO + RAMP) return 0;
  if (f < COVER_FROM) return (255 * (f - (COVER_FROM - RAMP))) / RAMP;
  if (f > COVER_TO) return (255 * (COVER_TO + RAMP - f)) / RAMP;
  return 255;
}

function backdrop(frame, f, color) {
  const a = coverAlpha(f);
  if (a > 0) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) frame.set(x, y, color, a);
}

/** Centre of the idle area on the left. */
const IDLE_CX = 4.5;
const IDLE_CY = 7.5;

const TAU = Math.PI * 2;
const easeOut = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 2;
const easeIn = (t) => Math.min(1, Math.max(0, t)) ** 2;

// ---- The box ----------------------------------------------------------------------------------------------------
//
// Every effect happens inside the screen, taken as a closed box 72 × 16 px: its edges are walls. Things that reach
// them stop, bounce, splash or pile up against them.
//
// Fire, wind and water are moved by Lorenz's convection (1963). Lorenz modelled a fluid layer in a box heated from
// below: a row of convection rolls, warm fluid rising on one side of each roll and cool fluid sinking on the other,
// reduced to three numbers that change in time:
//
//   dX/dt = σ (Y − X),   dY/dt = X (r − Z) − Y,   dZ/dt = X Y − β Z,     σ = 10, β = 8/3.
//
// X is how fast the rolls turn (its sign: which way), Y and Z the warm and cool pattern. The fluid moves by his stream
// function ψ = A · X · sin(k x) · sin(m y), with u = ∂ψ/∂y and v = −∂ψ/∂x, so no fluid crosses the walls. Here the box
// is the screen: k = 3π / 72 puts three rolls across it (k / m = 0.67, near the 0.71 at which rolls first form), and
// m = π / 16 one roll from floor to ceiling. r is how hard the box is heated: below 24.74 the rolls turn steadily;
// above it they surge, slacken and reverse without warning, harder the higher r goes.

const SIGMA = 10;
const BETA = 8 / 3;
/** Lorenz time per frame: a reversal of the rolls every second or so. */
const LORENZ_DT = 0.03;

class Box {
  /**
   * `rolls` across a box `width` wide; `speed` is how fast the fluid moves, in px a frame, when X is 15 (X runs up to
   * about ±20 at r = 28 and ±27 at r = 48).
   */
  constructor({ rolls = Math.max(1, Math.round(W / 24)), width = W, speed = 1, r = 28, state = [1, 1, 20], dt = LORENZ_DT }) {
    this.dt = dt;
    this.k = (rolls * Math.PI) / width;
    this.m = Math.PI / H;
    this.A = speed / (15 * this.m);
    this.r = r;
    this.s = state.slice();
  }
  d([x, y, z]) {
    return [SIGMA * (y - x), x * (this.r - z) - y, x * y - BETA * z];
  }
  /** One frame of Lorenz time, in fourth-order Runge–Kutta steps. */
  step(sub = 6) {
    const h = this.dt / sub;
    for (let i = 0; i < sub; i++) {
      const s = this.s;
      const a = this.d(s);
      const b = this.d(s.map((v, j) => v + (a[j] * h) / 2));
      const c = this.d(s.map((v, j) => v + (b[j] * h) / 2));
      const e = this.d(s.map((v, j) => v + c[j] * h));
      this.s = s.map((v, j) => v + ((a[j] + 2 * b[j] + 2 * c[j] + e[j]) * h) / 6);
    }
  }
  get X() {
    return this.s[0];
  }
  /** Fluid velocity at a pixel, in px a frame; the walls run along the screen's edges, half a pixel out. */
  velocity(x, y) {
    const xx = x + 0.5;
    const yy = y + 0.5;
    const X = this.s[0];
    return [this.A * X * Math.sin(this.k * xx) * this.m * Math.cos(this.m * yy), -this.A * X * this.k * Math.cos(this.k * xx) * Math.sin(this.m * yy)];
  }
  /** How warm the fluid is at a pixel, against the average: positive rising, negative sinking. */
  temperature(x, y) {
    const xx = x + 0.5;
    const yy = y + 0.5;
    const [, Y, Z] = this.s;
    return Y * Math.cos(this.k * xx) * Math.sin(this.m * yy) - ((Z - (this.r - 1)) * Math.sin(2 * this.m * yy)) / 2;
  }
}

/** A field over the screen, sampled between pixels; outside the box, its edge value (the walls). */
function sample(field, x, y) {
  const cx = Math.min(W - 1.001, Math.max(0, x));
  const cy = Math.min(H - 1.001, Math.max(0, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const fx = cx - x0;
  const fy = cy - y0;
  const i = y0 * W + x0;
  return field[i] * (1 - fx) * (1 - fy) + field[i + 1] * fx * (1 - fy) + field[i + W] * (1 - fx) * fy + field[i + W + 1] * fx * fy;
}

/** Carries a field along a flow for `dt` frames: each pixel takes its value from where its fluid came from. */
function advect(field, velocity, dt = 1) {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [u, v] = velocity(x, y);
      out[y * W + x] = sample(field, x - u * dt, y - v * dt);
    }
  }
  return out;
}

/**
 * The screen shaking: impacts add to it, it dies away within a few frames. The picture moves by a pixel, the gap
 * filled from its edge, so nothing behind it shows.
 */
class Shake {
  constructor(rand) {
    this.rand = rand;
    this.energy = 0;
  }
  hit(amount) {
    this.energy = Math.min(2.5, this.energy + amount);
  }
  apply(frame) {
    const e = this.energy;
    this.energy *= 0.7;
    this.dx = 0;
    this.dy = 0;
    if (e < 0.35) return frame;
    // A pixel for a knock, two for the hardest blows.
    const reach = e > 1.6 ? 2 : 1;
    const dx = Math.round((this.rand() * 2 - 1) * Math.min(reach, e));
    const dy = this.rand() < 0.5 ? 0 : Math.round((this.rand() * 2 - 1) * Math.min(reach, e * 0.6));
    this.dx = dx;
    this.dy = dy;
    return this.shift(frame);
  }
  /** Moves a frame by the same offset as the last one shaken (for a layer drawn over it). */
  shift(frame) {
    const { dx = 0, dy = 0 } = this;
    if (dx === 0 && dy === 0) return frame;
    const out = new Frame(W, H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const sx = Math.min(W - 1, Math.max(0, x - dx));
        const sy = Math.min(H - 1, Math.max(0, y - dy));
        out.data.set(frame.data.subarray((sy * W + sx) * 4, (sy * W + sx) * 4 + 4), (y * W + x) * 4);
      }
    }
    return out;
  }
}

/** Fades everything out over the last frames of a sweep, so it ends on a clear screen. */
const endFade = (f) => Math.min(1, (SWEEP_FRAMES - 1 - f) / 14);

// ---- Fire -------------------------------------------------------------------------------------------------------
//
// A room fire. The floor burns and the heat rises: buoyancy lifts hot gas, Lorenz's rolls (the room's convection)
// swirl it. At the ceiling it can go no higher, so it spreads along it ("rollover"); the hot ceiling layer heats the
// whole room until everything in it ignites at once, as a room fire does ("flashover"). Then the fuel is spent: the
// flames die, the smoke they leave thins, embers drift. Idle: a small flame (the classic heat-grid fire).

/** The small flame: columns 2–7, hot in the middle, about 11 px tall. */
const FLAME_FEED = (x) => (x >= 2 && x <= 7 ? [22, 32, 36, 36, 32, 22][x - 2] : 0);
const IDLE_COOLING = 4;
const IDLE_DRIFT = 0.35;

function fireIdle() {
  const fire = new Fire(random(1));
  fire.feed(FLAME_FEED);
  for (let i = 0; i < 40; i++) fire.step(IDLE_COOLING, IDLE_DRIFT);
  const frames = [];
  for (let f = 0; f < IDLE_FRAMES; f++) {
    fire.step(IDLE_COOLING, IDLE_DRIFT);
    const frame = new Frame(W, H);
    fire.draw(frame);
    frames.push(frame);
  }
  return frames;
}

const SMOKE = rgb("#2A2422");

// ---- Sand -------------------------------------------------------------------------------------------------------
//
// An avalanche. Sand comes in as a torrent from the left with real momentum: each grain flies, falls, strikes the
// floor, the pile or the far wall, bounces or comes to rest; resting grains settle as falling sand does, sliding off
// the ones below into slopes. More pours in from above until the box is buried; then a hole opens in the floor and it
// all funnels out, as in an hourglass.

// Deep ochres, darker than the white digits by far, so the digits stand out in the sand.
const SAND = [rgb("#C98B3C"), rgb("#B67A30"), rgb("#9E6827"), rgb("#86561F"), rgb("#6C4419")];
const SAND_DUST = rgb("#C9A06A");

class Sand {
  constructor(rand) {
    this.rand = rand;
    this.grid = Array.from({ length: H }, () => new Int8Array(W).fill(-1));
    this.hole = [0, 0]; // columns [from, to) of the floor that are open: grains there fall out of the screen
  }
  add(x, y = 0) {
    if (this.grid[y][x] < 0) this.grid[y][x] = Math.floor(this.rand() * SAND.length);
  }
  taken(x, y) {
    return y >= H || x < 0 || x >= W || (y >= 0 && this.grid[y][x] >= 0);
  }
  step() {
    for (let y = H - 1; y >= 0; y--) {
      const ltr = this.rand() < 0.5;
      for (let i = 0; i < W; i++) {
        const x = ltr ? i : W - 1 - i;
        const g = this.grid[y][x];
        if (g < 0) continue;
        if (y === H - 1) {
          if (x >= this.hole[0] && x < this.hole[1]) this.grid[y][x] = -1;
          continue;
        }
        const below = this.grid[y + 1];
        let nx = -1;
        if (below[x] < 0) nx = x;
        else {
          const dirs = this.rand() < 0.5 ? [-1, 1] : [1, -1];
          for (const d of dirs) if (x + d >= 0 && x + d < W && below[x + d] < 0) { nx = x + d; break; }
        }
        if (nx >= 0) {
          below[nx] = g;
          this.grid[y][x] = -1;
        }
      }
    }
  }
  draw(frame) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (this.grid[y][x] >= 0) frame.set(x, y, SAND[this.grid[y][x]]);
  }
}

/** The little pile under the trickle, rows 12–15: the same every frame, so the idle loop is seamless. */
const PILE = ["...##....", "..####...", ".######..", "########."];

function sandIdle() {
  const frames = [];
  for (let f = 0; f < IDLE_FRAMES; f++) {
    const frame = new Frame(W, H);
    PILE.forEach((row, r) => [...row].forEach((c, x) => c === "#" && frame.set(x, 12 + r, SAND[(x * 7 + r * 3) % SAND.length])));
    for (let k = 0; k < 7; k++) {
      const age = (f - 2 * k + IDLE_FRAMES) % IDLE_FRAMES;
      const y = age * 1.5;
      if (y > 12) continue;
      const n = (f - age + IDLE_FRAMES) % IDLE_FRAMES;
      frame.set(4 + ((n * 3) % 5 === 0 ? -1 : (n * 3) % 5 === 1 ? 1 : 0) * (y > 6 ? 1 : 0), y, SAND[n % SAND.length]);
    }
    frames.push(frame);
  }
  return frames;
}

function sandSweep(seed, debris) {
  const rand = random(5 + seed * 101);
  const sand = new Sand(rand);
  const shake = new Shake(rand);
  PILE.forEach((row, r) => [...row].forEach((c, x) => c === "#" && (sand.grid[12 + r][x] = (x * 7 + r * 3) % SAND.length)));
  const flying = [];
  const dust = [];
  const frames = [];
  const GRAVITY = 0.28;

  for (let f = 0; f < SWEEP_FRAMES; f++) {
    // The torrent: grains blasted in from the left, low and fast, then from higher up as the pile grows.
    if (f >= 1 && f < 34) {
      const n = Math.max(2, Math.round(((f < 4 ? 8 : 26) * W) / 72));
      for (let i = 0; i < n; i++) {
        flying.push({ x: -rand() * 3, y: 2 + rand() * 9 - Math.min(6, f / 4), vx: 2.6 + rand() * 2.4, vy: -0.6 + rand() * 1.2, c: Math.floor(rand() * SAND.length) });
      }
    }
    // And from above, once the torrent has hit the far wall: the box fills to the top.
    // The rain from above follows once the torrent has hit the far wall (and anything in its way).
    const pouring = f >= 20 && f < COVER_TO;
    if (f >= COVER_TO) {
      const half = 4 + (W / 2 - 4) * easeIn((f - COVER_TO) / (SWEEP_FRAMES - 10 - COVER_TO));
      sand.hole = [Math.floor(W / 2 - half), Math.ceil(W / 2 + half)];
    }

    for (const g of flying) {
      g.vy += GRAVITY;
      let nx = g.x + g.vx;
      let ny = g.y + g.vy;
      // The far wall: the grain hits it and falls back.
      if (nx > W - 1) {
        if (g.vx > 2) shake.hit(0.035 * g.vx);
        if (rand() < 0.3) dust.push({ x: W - 1, y: ny, vx: -0.4 - rand() * 0.6, vy: -0.3 - rand() * 0.5, life: 10 + rand() * 10, age: 0 });
        nx = W - 1;
        g.vx = -g.vx * 0.3;
      }
      // The floor or the pile: hard and fast, it bounces and throws up dust; otherwise it comes to rest.
      const cx = Math.round(nx);
      const cy = Math.round(ny);
      if (cy >= 0 && sand.taken(cx, cy)) {
        const speed = Math.hypot(g.vx, g.vy);
        if (speed > 3.2 && rand() < 0.5) {
          g.vy = -Math.abs(g.vy) * 0.35;
          g.vx *= 0.6;
          if (rand() < 0.4) dust.push({ x: nx, y: ny - 1, vx: g.vx * 0.3, vy: -0.4 - rand() * 0.5, life: 8 + rand() * 10, age: 0 });
          if (speed > 4) shake.hit(0.02);
          continue;
        }
        // Rest in the first free cell above where it struck.
        let ry = cy;
        while (ry >= 0 && sand.taken(cx, ry)) ry--;
        if (ry >= 0) sand.grid[ry][Math.min(W - 1, Math.max(0, cx))] = g.c;
        g.done = true;
        continue;
      }
      g.x = nx;
      g.y = ny;
      if (g.y > H + 2) g.done = true;
    }
    for (let i = flying.length - 1; i >= 0; i--) if (flying[i].done) flying.splice(i, 1);

    for (let s = 0; s < 2; s++) {
      if (pouring) for (let x = 0; x < W; x++) if (rand() < 0.55) sand.add(x);
      sand.step();
    }

    const fade = endFade(f);
    debris?.step({ taken: (x, y) => sand.taken(x, y), grains: flying, hole: sand.hole });
    const frame = new Frame(W, H);
    backdrop(frame, f, rgb("#8A5E26"));
    sand.draw(frame);
    for (const g of flying) frame.set(g.x, g.y, SAND[g.c]);
    for (const d of dust) {
      d.x += d.vx;
      d.y += d.vy;
      d.vy += 0.02;
      d.age++;
      frame.set(d.x, d.y, SAND_DUST, 180 * (1 - d.age / d.life) * fade);
    }
    for (let i = dust.length - 1; i >= 0; i--) if (dust[i].age >= dust[i].life) dust.splice(i, 1);
    // The picture is not shaken: knocked by a pixel as things hit, it read on the LEDs as jitter. The shake still
    // draws its random numbers, so everything moves as it always has.
    shake.apply(frame);
    frames.push(frame);
    // The changing digits do not shake with the picture: they stay as steady as the digits around them.
    debris?.capture(fade);
  }
  return frames;
}

// ---- Wind -------------------------------------------------------------------------------------------------------
//
// The wind's sweep is a wind tunnel (see windSweep, after the Navier–Stokes solver). Idle: one steady roll in the 10 px
// on the left (Lorenz below the onset of chaos), leaves and dust riding it round. The leaves are the season's: each
// month has its own mix of colours, from spring's fresh green and blossom to autumn's rust and winter's snow.

/** Leaf colours, a light and a dark half each; "snow" is a snowflake, not a leaf. */
const LEAF = {
  bud: [rgb("#DCEDC8"), rgb("#9CCC65")],
  fresh: [rgb("#C5E1A5"), rgb("#7CB342")],
  green: [rgb("#9CCC65"), rgb("#33691E")],
  deep: [rgb("#7CB342"), rgb("#1B5E20")],
  blossom: [rgb("#FCE4EC"), rgb("#F48FB1")],
  yellow: [rgb("#FFE082"), rgb("#F9A825")],
  orange: [rgb("#FFB74D"), rgb("#E65100")],
  red: [rgb("#EF5350"), rgb("#B71C1C")],
  rust: [rgb("#D7895A"), rgb("#8D3F18")],
  brown: [rgb("#BCAAA4"), rgb("#6D4C41")],
  snow: "snow",
};
/** Each month's leaves (northern hemisphere), as [kind, weight]: mostly green from April to August. */
const MONTH_LEAVES = [
  /* Jan */ [["snow", 6], ["brown", 3], ["rust", 1]],
  /* Feb */ [["snow", 5], ["brown", 3], ["bud", 1]],
  /* Mar */ [["bud", 4], ["fresh", 3], ["brown", 2], ["blossom", 1]],
  /* Apr */ [["fresh", 5], ["blossom", 3], ["bud", 2]],
  /* May */ [["green", 5], ["fresh", 3], ["blossom", 2]],
  /* Jun */ [["green", 6], ["deep", 4]],
  /* Jul */ [["deep", 6], ["green", 4]],
  /* Aug */ [["deep", 5], ["green", 4], ["yellow", 1]],
  /* Sep */ [["green", 4], ["yellow", 4], ["orange", 2]],
  /* Oct */ [["yellow", 3], ["orange", 4], ["red", 2], ["green", 1]],
  /* Nov */ [["rust", 4], ["red", 2], ["brown", 3], ["orange", 1]],
  /* Dec */ [["brown", 4], ["snow", 4], ["rust", 2]],
];
/** Picks a leaf colour (or "snow") for a month, weighted. */
function pickLeaf(month, r) {
  const mixList = MONTH_LEAVES[month - 1];
  let t = r * mixList.reduce((a, [, w]) => a + w, 0);
  for (const [kind, w] of mixList) {
    t -= w;
    if (t <= 0) return LEAF[kind];
  }
  return LEAF[mixList[0][0]];
}
const SNOW = rgb("#F4FAFF");
const TWIG = [rgb("#A1887F"), rgb("#5D4037")];
const PEBBLE = rgb("#9E9E9E");
const DUST_DARK = rgb("#3E3328");
const DUST_LIGHT = rgb("#D2BE9C");
const DUST_WARM = rgb("#E2B07A");
const WIRE = rgb("#F4EEE2");

/** A leaf or twig: `phi` its heading, `flip` its roll about its length (edge-on, a single dark pixel). */
function drawPiece(frame, p, alpha) {
  if (p.colors === "snow" || p.kind === "snow") {
    frame.set(p.x, p.y, SNOW, alpha * 0.9);
    return;
  }
  if (p.kind === "pebble") {
    frame.set(p.x, p.y, PEBBLE, alpha);
    return;
  }
  const colors = p.kind === "twig" ? TWIG : p.colors;
  const flat = p.kind === "twig" ? 1 : Math.abs(Math.cos(p.flip));
  if (flat < 0.3) {
    frame.set(p.x, p.y, colors[1], alpha);
    return;
  }
  const dx = Math.cos(p.phi) * flat;
  const dy = Math.sin(p.phi) * flat;
  frame.set(p.x - dx * 0.7, p.y - dy * 0.7, colors[1], alpha);
  frame.set(p.x + dx * 0.7, p.y + dy * 0.7, colors[0], alpha);
  if (p.size > 1 || p.kind === "twig") frame.set(p.x + dx * 1.7, p.y + dy * 1.7, colors[p.kind === "twig" ? 1 : 0], alpha);
}

/** The idle eddy: one steady roll filling the 10 px on the left (Lorenz's steady state at r = 12). */
const IDLE_BOX = new Box({ rolls: 1, width: 10, speed: 0.55, r: 12 });
IDLE_BOX.s = [Math.sqrt(BETA * 11), Math.sqrt(BETA * 11), 11];

/** A closed path round the steady roll, sampled at equal time steps. */
function closedPath(x0, y0) {
  const pts = [];
  let x = x0;
  let y = y0;
  let turned = 0;
  let last = Math.atan2(y - 7.5, x - 4.5);
  const dt = 0.05;
  for (let i = 0; i < 200000; i++) {
    pts.push([x, y]);
    const [u1, v1] = IDLE_BOX.velocity(x, y);
    const [u2, v2] = IDLE_BOX.velocity(x + u1 * dt * 0.5, y + v1 * dt * 0.5);
    x += u2 * dt;
    y += v2 * dt;
    const a = Math.atan2(y - 7.5, x - 4.5);
    let da = a - last;
    if (da > Math.PI) da -= TAU;
    if (da < -Math.PI) da += TAU;
    turned += da;
    last = a;
    if (Math.abs(turned) >= TAU) break;
  }
  return pts;
}

const IDLE_RIDERS = [
  { start: [2.2, 7.5], laps: 1, kind: "leaf", pick: 0.15, size: 2, flips: 2 },
  { start: [3.6, 9.5], laps: 2, kind: "leaf", pick: 0.65, size: 1, flips: 3 },
  { start: [1.2, 6.0], laps: 1, kind: "dust" },
  { start: [3.0, 3.5], laps: 1, kind: "dust" },
  { start: [2.6, 12.0], laps: 1, kind: "dust" },
].map((r) => ({ ...r, path: closedPath(r.start[0], r.start[1]) }));

function idleRider(r, f) {
  // Each rider goes round its own path a whole number of times in the loop, so the loop is seamless.
  const phase = ((f * r.laps) / IDLE_FRAMES) % 1;
  const i = Math.floor(phase * r.path.length);
  const p = r.path[i];
  const q = r.path[(i + 3) % r.path.length];
  return { x: p[0], y: p[1], dx: q[0] - p[0], dy: q[1] - p[1], phase };
}

function windIdle(month) {
  const frames = [];
  for (let f = 0; f < IDLE_FRAMES; f++) {
    const frame = new Frame(W, H);
    for (const r of IDLE_RIDERS) {
      const { x, y, dx, dy, phase } = idleRider(r, f);
      if (r.kind === "dust") {
        for (let t = 0; t < 4; t++) frame.set(x - dx * t * 0.6, y - dy * t * 0.6, DUST_LIGHT, 150 * (1 - t / 4));
      } else drawPiece(frame, { kind: "leaf", x, y, phi: Math.atan2(dy, dx), flip: TAU * r.flips * phase, colors: pickLeaf(month, r.pick), size: r.size }, 255);
    }
    frames.push(frame);
  }
  return frames;
}

// ---- Water ------------------------------------------------------------------------------------------------------
//
// A dam break. The little tank's wall gives way and its water, and a flood behind it, burst into the box. The water's
// surface follows the shallow-water equations, solved across the 72 columns with a wall at each end: a wall of water
// races right, slams into the far wall and throws spray up, reflects and sloshes back, until the box is full. Inside,
// the water is churned by Lorenz's rolls, the layers of deep and lighter water torn into each other, bubbles
// everywhere from the impacts. Then the drain in the middle of the floor opens: the water rushes to it, the surface
// funnels down over it and the box empties. Idle: the little tank, its surface rocking, bubbles rising.

const WATER_SHADES = [rgb("#021B33"), rgb("#05335E"), rgb("#0A4C86"), rgb("#1867AA"), rgb("#3A8ED2")];
const STREAK = rgb("#78C2F0");
const FOAM = rgb("#E2F5FF");
const BUBBLE = rgb("#CDEFFF");
const SPRAY = rgb("#F2FBFF");

function drawBubble(frame, x, y, size, alpha = 1) {
  if (size === 1) frame.set(x, y, BUBBLE, 225 * alpha);
  else {
    const bx = Math.round(x);
    const by = Math.round(y);
    frame.set(bx, by, BUBBLE, 170 * alpha);
    frame.set(bx + 1, by, rgb("#FFFFFF"), 235 * alpha);
    frame.set(bx, by + 1, BUBBLE, 150 * alpha);
    frame.set(bx + 1, by + 1, BUBBLE, 170 * alpha);
  }
}

/** Water below `surface(x)` (rows): `shade(x, y)` 0 dark to 1 light, a streak where the layers are torn, foam on top. */
function drawWater(frame, surface, shade, alpha = 1) {
  for (let x = 0; x < W; x++) {
    const s = surface(x);
    for (let y = 0; y < H; y++) {
      if (y + 0.5 < s) continue;
      const d = Math.min(0.999, Math.max(0, shade(x, y)));
      const t = d * (WATER_SHADES.length - 1);
      let c = mix(WATER_SHADES[Math.floor(t)], WATER_SHADES[Math.floor(t) + 1], t % 1);
      const grad = Math.abs(shade(x + 1, y) - shade(x - 1, y)) + Math.abs(shade(x, y + 1) - shade(x, y - 1));
      if (grad > 0.3) c = mix(c, STREAK, Math.min(0.5, (grad - 0.3) * 1.4));
      if (y - 0.5 < s) c = mix(c, FOAM, 0.8);
      frame.set(x, y, c, 255 * alpha);
    }
  }
}

/** The idle tank: water up to row 6 in the 10 px on the left. */
const TANK_W = 10;
const IDLE_LEVEL = 6;
const IDLE_BUBBLES = [
  { x: 2, offset: 0, speed: 0.24, size: 1 },
  { x: 6, offset: 13, speed: 0.3, size: 2 },
  { x: 4, offset: 27, speed: 0.22, size: 1 },
  { x: 7.5, offset: 39, speed: 0.27, size: 1 },
];
const idleSurface = (f) => (x) =>
  x > TANK_W - 0.5 ? 99 : IDLE_LEVEL + 0.55 * Math.sin(0.75 * x - (TAU * f) / IDLE_FRAMES) + 0.25 * Math.sin(1.6 * x + (TAU * 2 * f) / IDLE_FRAMES);

function waterIdle() {
  const frames = [];
  for (let f = 0; f < IDLE_FRAMES; f++) {
    const frame = new Frame(W, H);
    const surface = idleSurface(f);
    drawWater(frame, surface, (x, y) => 1 - (y - IDLE_LEVEL) / 11 + 0.07 * Math.sin(0.8 * x + 0.6 * y + (TAU * f) / IDLE_FRAMES));
    for (const b of IDLE_BUBBLES) {
      const age = (f - b.offset + IDLE_FRAMES) % IDLE_FRAMES;
      const y = 15 - age * b.speed;
      const x = b.x + 0.6 * Math.sin(age * 0.35 + b.offset);
      if (y < surface(x) + 0.4) {
        if (y > surface(x) - 0.6) frame.set(x, surface(x), rgb("#FFFFFF"), 230);
        continue;
      }
      drawBubble(frame, x, y, b.size);
    }
    frames.push(frame);
  }
  return frames;
}

// ---- Navier–Stokes ----------------------------------------------------------------------------------------------
//
// Fire, wind and water are solved with the incompressible Navier–Stokes equations on the screen's own grid, 72 × 16
// cells, one per pixel, the screen's edges the walls of the box:
//
//   ∂u/∂t + (u·∇)u = −∇p + ν ∇²u + f,     ∇·u = 0.
//
// Stam's "stable fluids" scheme: each step adds the forces f, diffuses by the viscosity ν, projects the velocity onto
// its divergence-free part (a Poisson solve for the pressure p, so no fluid is created, lost, or let through a wall),
// carries the velocity along itself (the nonlinear term), and projects again. On a grid this coarse, small swirls
// would be smeared out, so vorticity confinement (Fedkiw, Stam and Jensen) puts their spin back. The walls are slip
// walls, as in Lorenz's model: nothing crosses them, fluid may slide along them.
//
// Lorenz space: Lorenz's three equations are this same system (Navier–Stokes with buoyancy, the Boussinesq
// approximation, in a box heated from below) cut down to its three largest modes. The Lorenz state (X, Y, Z), integrated
// alongside, is the forcing: its temperature pattern T_L = Y·cos(kx)·sin(my) − Z'·sin(2my)/2 pushes the fluid up where
// warm and down where cool (f = −β·T_L, up), and X sets the gusts and the rocking. Navier–Stokes then does the rest:
// the rolls Lorenz describes, and everything his three numbers leave out.

class Fluid {
  /**
   * `tunnel`: the left and right edges are open, a wind tunnel: air comes in on the left at `inflow` (per row; and
   * `inflowV` across), and leaves freely on the right (no pressure there, the flow carrying on as it is).
   */
  constructor({ viscosity = 0.01, confinement = 0.25, iterations = 30, maxSpeed = 7, tunnel = false } = {}) {
    this.tunnel = tunnel;
    this.inflow = new Float32Array(H);
    this.inflowV = new Float32Array(H);
    this.n = (W + 2) * (H + 2);
    this.u = new Float32Array(this.n);
    this.v = new Float32Array(this.n);
    this.viscosity = viscosity;
    this.confinement = confinement;
    this.iterations = iterations;
    this.maxSpeed = maxSpeed;
  }
  ix(i, j) {
    return i + (W + 2) * j;
  }
  /**
   * Edges: b = 1 for x-velocity (reversed at the side walls), 2 for y-velocity (at floor and ceiling), 3 for pressure,
   * 0 for anything else. In a tunnel the sides are an inlet (velocity given) and an outlet (zero pressure, the flow
   * unchanged across it).
   */
  bound(b, x) {
    for (let j = 1; j <= H; j++) {
      if (this.tunnel) {
        x[this.ix(0, j)] = b === 1 ? this.inflow[j - 1] : b === 2 ? this.inflowV[j - 1] : x[this.ix(1, j)];
        x[this.ix(W + 1, j)] = b === 3 ? -x[this.ix(W, j)] : x[this.ix(W, j)];
        continue;
      }
      x[this.ix(0, j)] = b === 1 ? -x[this.ix(1, j)] : x[this.ix(1, j)];
      x[this.ix(W + 1, j)] = b === 1 ? -x[this.ix(W, j)] : x[this.ix(W, j)];
    }
    for (let i = 1; i <= W; i++) {
      x[this.ix(i, 0)] = b === 2 ? -x[this.ix(i, 1)] : x[this.ix(i, 1)];
      x[this.ix(i, H + 1)] = b === 2 ? -x[this.ix(i, H)] : x[this.ix(i, H)];
    }
    x[this.ix(0, 0)] = 0.5 * (x[this.ix(1, 0)] + x[this.ix(0, 1)]);
    x[this.ix(0, H + 1)] = 0.5 * (x[this.ix(1, H + 1)] + x[this.ix(0, H)]);
    x[this.ix(W + 1, 0)] = 0.5 * (x[this.ix(W, 0)] + x[this.ix(W + 1, 1)]);
    x[this.ix(W + 1, H + 1)] = 0.5 * (x[this.ix(W, H + 1)] + x[this.ix(W + 1, H)]);
  }
  /** Viscous diffusion, implicit: (1 − ν dt ∇²) x = x0, by Gauss–Seidel. */
  diffuse(b, x, dt) {
    const a = dt * this.viscosity;
    if (a <= 0) return;
    const x0 = x.slice();
    for (let k = 0; k < 12; k++) {
      for (let j = 1; j <= H; j++) {
        for (let i = 1; i <= W; i++) {
          const c = this.ix(i, j);
          x[c] = (x0[c] + a * (x[c - 1] + x[c + 1] + x[c - W - 2] + x[c + W + 2])) / (1 + 4 * a);
        }
      }
      this.bound(b, x);
    }
  }
  /** Semi-Lagrangian transport: each cell takes the value from where its fluid was dt ago. */
  transport(b, d, d0, dt) {
    for (let j = 1; j <= H; j++) {
      for (let i = 1; i <= W; i++) {
        const c = this.ix(i, j);
        const x = Math.min(W + 0.5, Math.max(0.5, i - dt * this.u[c]));
        const y = Math.min(H + 0.5, Math.max(0.5, j - dt * this.v[c]));
        const i0 = Math.floor(x);
        const j0 = Math.floor(y);
        const s = x - i0;
        const t = y - j0;
        d[c] =
          (1 - s) * ((1 - t) * d0[this.ix(i0, j0)] + t * d0[this.ix(i0, j0 + 1)]) +
          s * ((1 - t) * d0[this.ix(i0 + 1, j0)] + t * d0[this.ix(i0 + 1, j0 + 1)]);
      }
    }
    this.bound(b, d);
  }
  /** Pressure projection: solve ∇²p = ∇·u, subtract ∇p, leaving ∇·u = 0. */
  project() {
    const div = new Float32Array(this.n);
    const p = new Float32Array(this.n);
    for (let j = 1; j <= H; j++) {
      for (let i = 1; i <= W; i++) {
        const c = this.ix(i, j);
        div[c] = -0.5 * (this.u[c + 1] - this.u[c - 1] + this.v[c + W + 2] - this.v[c - W - 2]);
      }
    }
    this.bound(0, div);
    for (let k = 0; k < this.iterations; k++) {
      for (let j = 1; j <= H; j++) {
        for (let i = 1; i <= W; i++) {
          const c = this.ix(i, j);
          p[c] = (div[c] + p[c - 1] + p[c + 1] + p[c - W - 2] + p[c + W + 2]) / 4;
        }
      }
      this.bound(3, p);
    }
    for (let j = 1; j <= H; j++) {
      for (let i = 1; i <= W; i++) {
        const c = this.ix(i, j);
        this.u[c] -= 0.5 * (p[c + 1] - p[c - 1]);
        this.v[c] -= 0.5 * (p[c + W + 2] - p[c - W - 2]);
      }
    }
    this.bound(1, this.u);
    this.bound(2, this.v);
  }
  curl(c) {
    return 0.5 * (this.v[c + 1] - this.v[c - 1] - (this.u[c + W + 2] - this.u[c - W - 2]));
  }
  /** Vorticity confinement: a force along N × ω, N pointing up the gradient of |ω|, that keeps swirls turning. */
  confine(dt) {
    if (!this.confinement) return;
    const w = new Float32Array(this.n);
    for (let j = 1; j <= H; j++) for (let i = 1; i <= W; i++) w[this.ix(i, j)] = this.curl(this.ix(i, j));
    for (let j = 2; j < H; j++) {
      for (let i = 2; i < W; i++) {
        const c = this.ix(i, j);
        const nx = 0.5 * (Math.abs(w[c + 1]) - Math.abs(w[c - 1]));
        const ny = 0.5 * (Math.abs(w[c + W + 2]) - Math.abs(w[c - W - 2]));
        const len = Math.hypot(nx, ny) + 1e-5;
        this.u[c] += dt * this.confinement * (ny / len) * w[c];
        this.v[c] -= dt * this.confinement * (nx / len) * w[c];
      }
    }
  }
  /** One step of dt frames; `force(x, y)` gives [fx, fy] in px/frame² at a pixel (y grows downwards). */
  step(dt, force) {
    for (let j = 1; j <= H; j++) {
      for (let i = 1; i <= W; i++) {
        const c = this.ix(i, j);
        const [fx, fy] = force(i - 1, j - 1);
        this.u[c] += dt * fx;
        this.v[c] += dt * fy;
      }
    }
    this.confine(dt);
    this.diffuse(1, this.u, dt);
    this.diffuse(2, this.v, dt);
    this.project();
    const u0 = this.u.slice();
    const v0 = this.v.slice();
    this.transport(1, this.u, u0, dt);
    this.transport(2, this.v, v0, dt);
    this.project();
    // A ceiling on speed, so one wild cell cannot outrun the grid.
    for (let c = 0; c < this.n; c++) {
      const s = Math.hypot(this.u[c], this.v[c]);
      if (s > this.maxSpeed) {
        this.u[c] *= this.maxSpeed / s;
        this.v[c] *= this.maxSpeed / s;
      }
    }
  }
  /** Velocity at a pixel position (fractional), in px/frame. */
  velocity(x, y) {
    const fx = Math.min(W + 0.5, Math.max(0.5, x + 1));
    const fy = Math.min(H + 0.5, Math.max(0.5, y + 1));
    const i0 = Math.floor(fx);
    const j0 = Math.floor(fy);
    const s = fx - i0;
    const t = fy - j0;
    const at = (a) =>
      (1 - s) * ((1 - t) * a[this.ix(i0, j0)] + t * a[this.ix(i0, j0 + 1)]) + s * ((1 - t) * a[this.ix(i0 + 1, j0)] + t * a[this.ix(i0 + 1, j0 + 1)]);
    return [at(this.u), at(this.v)];
  }
  /** Spin of the fluid at a pixel (vorticity, rad/frame). */
  spin(x, y) {
    const i = Math.min(W, Math.max(1, Math.round(x) + 1));
    const j = Math.min(H, Math.max(1, Math.round(y) + 1));
    return this.curl(this.ix(i, j));
  }
  /** Sets the velocity in a pixel (an inlet, a drain). */
  set(x, y, u, v) {
    const c = this.ix(x + 1, y + 1);
    this.u[c] = u;
    this.v[c] = v;
  }
  /** Carries a pixel field (W × H) along the flow for dt frames. */
  carry(field, dt = 1, extra) {
    return advect(field, extra ? (x, y) => { const [u, v] = this.velocity(x, y); const [a, b] = extra(x, y); return [u + a, v + b]; } : (x, y) => this.velocity(x, y), dt);
  }
}

// ---- Euler–Lagrange ---------------------------------------------------------------------------------------------
//
// Leaves, twigs, pebbles, bubbles, droplets and embers are bodies with coordinates q = (x, y, θ) and the Lagrangian
//
//   L = ½ (m + m_a) (ẋ² + ẏ²) + ½ I θ̇² − (m − m_f) g h,
//
// m their mass, m_a the added mass of fluid they drag along (half the displaced mass, for a bubble), m_f the mass of
// fluid displaced (buoyancy), h their height. The fluid acts through Rayleigh's dissipation function
//
//   D = ½ c |q̇_xy − u|² + ½ c_θ (θ̇ − ω/2)²,
//
// u the fluid's velocity and ω its vorticity where the body is, and, on a leaf, a lift force across the relative wind.
// The Euler–Lagrange equations d/dt ∂L/∂q̇ − ∂L/∂q = −∂D/∂q̇ + Q give, with y downwards,
//
//   (m + m_a) ẍ = −c (ẋ − u) + Q_x,   (m + m_a) ÿ = −c (ẏ − v) + (m − m_f) g + Q_y,   I θ̈ = −c_θ (θ̇ − ω/2),
//
// integrated with semi-implicit Euler steps. Walls stop bodies with a coefficient of restitution.

const GRAVITY = 0.06; // px/frame²

class Body {
  constructor(o) {
    Object.assign(this, { vx: 0, vy: 0, theta: 0, omega: 0, m: 1, ma: 0, mf: 0, c: 0.3, I: 0.2, cTheta: 0.1, lift: 0, e: 0.4, age: 0 }, o);
  }
  /** One frame through `fluid`; returns the speed of any impact with a wall (0 if none). */
  step(fluid) {
    const [u, v] = fluid.velocity(this.x, this.y);
    const w = fluid.spin(this.x, this.y);
    const M = this.m + this.ma;
    let qx = 0;
    let qy = 0;
    if (this.lift) {
      // Lift on a flat plate: across the relative wind, strongest at 45° of attack: it flutters and tumbles.
      const rx = u - this.vx;
      const ry = v - this.vy;
      const rs = Math.hypot(rx, ry);
      if (rs > 1e-3) {
        const attack = Math.atan2(ry, rx) - this.theta;
        const k = this.lift * rs * Math.sin(2 * attack);
        qx = -ry * k;
        qy = rx * k;
      }
    }
    this.vx += (-this.c * (this.vx - u) + qx) / M;
    this.vy += (-this.c * (this.vy - v) + (this.m - this.mf) * GRAVITY + qy) / M;
    this.omega += (-this.cTheta * (this.omega - w / 2)) / this.I;
    this.x += this.vx;
    this.y += this.vy;
    this.theta += this.omega;
    this.age++;
    let impact = 0;
    if (!this.open && (this.x < 0 || this.x > W - 1)) {
      impact = Math.max(impact, Math.abs(this.vx));
      this.x = Math.min(W - 1, Math.max(0, this.x));
      this.vx = -this.vx * this.e;
    }
    if (this.y < 0 || this.y > H - 1) {
      impact = Math.max(impact, Math.abs(this.vy));
      this.y = Math.min(H - 1, Math.max(0, this.y));
      this.vy = -this.vy * this.e;
    }
    return impact;
  }
}

/** The Lorenz forcing on a fluid at a pixel: buoyancy from Lorenz's temperature, scaled by `beta`, as [fx, fy]. */
const lorenzBuoyancy = (box, beta) => (x, y) => -beta * box.temperature(x, y);

/** A variant's Lorenz starting point: the base state nudged by its seed, so each variant follows its own trajectory. */
function nudged(state, seed) {
  const r = random(seed * 7919 + 13);
  return state.map((v) => v + (r() - 0.5) * 3);
}

/** `debris`: the changing digits, carried along by the fire (see Debris). */
function fireSweep(seed, debris) {
  const rand = random(9749 + seed);
  const fluid = new Fluid({ viscosity: 0.002, confinement: 0.55, maxSpeed: 5 });
  const box = new Box({ speed: 1, r: 28, state: nudged([3, 4, 18], seed), dt: 0.035 });
  const shake = new Shake(rand);
  const idle = new Fire(random(1));
  idle.feed(FLAME_FEED);
  for (let i = 0; i < 40; i++) idle.step(IDLE_COOLING, IDLE_DRIFT);
  let heat = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) heat[y * W + x] = idle.heat[y][x] / 30;
  let smoke = new Float32Array(W * H);
  const embers = [];
  const frames = [];
  const SPENT = 46;
  const BUOYANCY = 0.85; // px/frame² of lift per unit of heat
  // Fuel burns in patches that flicker: an even line of heat would be held down by its own pressure, uneven heat rises.
  const patch = Array.from({ length: W }, () => rand());
  const lorenz = lorenzBuoyancy(box, 0.006);

  for (let f = 0; f < SWEEP_FRAMES; f++) {
    box.r = 28 + 14 * easeOut(f / 20);
    box.step();
    const front = f < 3 ? 8 : Math.min(W, 8 + (W - 8) * easeOut((f - 3) / 14));
    const fuel = f < SPENT ? 1 : Math.max(0, 1 - (f - SPENT) / 16);
    // Flashover: once the hot layer under the ceiling has built up, the gas in the whole room ignites.
    const flash = f < 20 ? 0 : f < 27 ? (f - 20) / 7 : f < SPENT ? 1 : Math.max(0, 1 - (f - SPENT) / 6);
    if (f === 25) shake.hit(2.5);
    if (flash > 0.6) shake.hit(0.25 * flash);

    // Hot gas is lighter: buoyancy lifts it; Lorenz's room convection swirls it.
    fluid.step(1, (x, y) => [0, -BUOYANCY * Math.min(1.3, heat[y * W + x]) + lorenz(x, y)]);
    heat = fluid.carry(heat);
    smoke = fluid.carry(smoke);
    for (let i = 0; i < W * H; i++) {
      const cool = Math.min(heat[i], rand() * 0.06 + 0.012);
      heat[i] -= cool;
      smoke[i] = Math.min(1, smoke[i] * 0.96 + cool * 0.4 * (1 - flash));
      // Flashover: the hot gas filling the room ignites where it is, hardest under the ceiling.
      if (flash > 0 && heat[i] > 0.12) heat[i] = Math.min(1.4, heat[i] + flash * 0.22 * rand() * (1.2 - 0.5 * ((i / W) | 0) / H));
    }
    for (let x = 0; x < W; x++) patch[x] = Math.min(1, Math.max(0, patch[x] + (rand() - 0.5) * 0.35));
    for (let x = 0; x < front; x++) {
      const burn = fuel * (0.35 + 0.9 * patch[x]);
      heat[(H - 1) * W + x] = Math.max(heat[(H - 1) * W + x], burn * (0.85 + 0.3 * rand()));
      heat[(H - 2) * W + x] = Math.max(heat[(H - 2) * W + x], burn * 0.8 * rand());
      if (flash > 0) heat[(H - 3) * W + x] = Math.max(heat[(H - 3) * W + x], flash * burn * rand());
    }

    // Embers: light, hot, buoyant bodies, thrown up from the hottest gas.
    for (let i = 0; i < (f < SPENT ? 3 : 2); i++) {
      const x = Math.floor(rand() * W);
      const y = Math.floor(rand() * H);
      if (heat[y * W + x] > 0.75) embers.push(new Body({ x, y, m: 0.15, mf: 0.25, c: 0.25, I: 0.05, life: 16 + rand() * 18, e: 0.2 }));
    }

    const fade = endFade(f);
    debris?.step({ heat: (x, y) => sample(heat, x, y), velocity: (x, y) => fluid.velocity(x, y) });
    const frame = new Frame(W, H);
    backdrop(frame, f, rgb("#1C0502"));
    for (let i = 0; i < W * H; i++) {
      const x = i % W;
      const y = (i / W) | 0;
      if (smoke[i] > 0.02) frame.set(x, y, SMOKE, Math.min(170, smoke[i] * 220) * fade);
      const h = Math.min(36, heat[i] * 30);
      if (h > 0.5) frame.set(x, y, heatColor(h), heatAlpha(h) * fade);
    }
    for (const e of embers) {
      e.step(fluid);
      const t = e.age / e.life;
      if (t < 1) {
        const k = t * (EMBER.length - 1);
        const i = Math.min(EMBER.length - 2, Math.floor(k));
        frame.set(e.x, e.y, mix(EMBER[i], EMBER[i + 1], k - i), (t < 0.6 ? 255 : 255 * (1 - (t - 0.6) / 0.4)) * fade);
      }
    }
    for (let i = embers.length - 1; i >= 0; i--) if (embers[i].age >= embers[i].life) embers.splice(i, 1);
    // The picture is not shaken: knocked by a pixel as things hit, it read on the LEDs as jitter. The shake still
    // draws its random numbers, so everything moves as it always has.
    shake.apply(frame);
    frames.push(frame);
    // The changing digits do not shake with the picture: they stay as steady as the digits around them.
    debris?.capture(fade);
  }
  return frames;
}

/**
 * Wind: a wind tunnel. The floor and ceiling are walls, the sides are open: wind blows in on the left and out on the
 * right. It comes in as wind over ground does, fast aloft and slow near the floor; between the two the air shears, and
 * a shear layer is unstable (Kelvin–Helmholtz): it rolls up into a train of vortices, the billows seen in clouds and
 * in dust storms, carried downstream. Lorenz drives it: the wind's speed follows his X (gusts), and his Y shakes the
 * shear layer, which sets the billows off unpredictably. Dust is lifted from the floor into the slow layer and wound
 * up in the billows; leaves, twigs and pebbles ride through and out.
 */
function windSweep(seed, month, debris) {
  const rand = random(1963 + seed);
  const fluid = new Fluid({ viscosity: 0.002, confinement: 0.45, maxSpeed: 7, tunnel: true });
  const box = new Box({ speed: 1, r: 12, state: nudged([Math.sqrt(BETA * 11), Math.sqrt(BETA * 11), 11], seed), dt: 0.045 });
  const shake = new Shake(rand);
  let dust = new Float32Array(W * H);
  const bodies = IDLE_RIDERS.filter((r) => r.kind === "leaf").map((r) => {
    const { x, y } = idleRider(r, 0);
    return new Body({ kind: "leaf", x, y, m: 0.3, c: 0.22, I: 0.04, cTheta: 0.02, lift: 0.08, e: 0.35, open: true, flip: 0, colors: pickLeaf(month, r.pick), size: r.size });
  });
  const lorenz = lorenzBuoyancy(box, 0.012);
  const SHEAR = 8.5; // height of the shear layer, rows from the top
  // A smoke wire, as in a real wind tunnel: a thin pale tracer let out at the shear layer, which the billows wind
  // into spirals.
  let wire = new Float32Array(W * H);
  const frames = [];

  for (let f = 0; f < SWEEP_FRAMES; f++) {
    box.r = 12 + 36 * easeOut(f / 14);
    box.step();
    const storm = f < COVER_TO ? Math.min(1, f / 8) : Math.max(0, 1 - (f - COVER_TO) / 26);
    // The wind at the inlet: gusting with Lorenz's X; fast above the shear layer, a fifth of that near the floor;
    // the layer itself flapped by his Y.
    const U = 0.2 + storm * (2.6 + 0.9 * Math.tanh(box.X / 10));
    for (let j = 0; j < H; j++) {
      const y = j + 0.5;
      fluid.inflow[j] = U * (0.2 + 0.8 * (0.5 + 0.5 * Math.tanh((SHEAR - y) / 1.4)));
      fluid.inflowV[j] = storm * 0.5 * Math.tanh(box.s[1] / 12) * Math.exp(-(((y - SHEAR) / 2.2) ** 2));
    }
    fluid.step(1, (x, y) => [0, storm * lorenz(x, y)]);

    // Dust: carried by the air, settling slowly; lifted off the floor where the wind scours it, and blown in with the
    // slow ground layer at the inlet.
    dust = fluid.carry(dust, 1, () => [0, 0.08]);
    wire = fluid.carry(wire);
    for (let i = 0; i < W * H; i++) wire[i] *= f < COVER_TO ? 0.997 : 0.95;
    for (let y = Math.floor(SHEAR) - 1; y <= Math.floor(SHEAR); y++) wire[y * W] = storm;
    for (let i = 0; i < W * H; i++) dust[i] *= f < COVER_TO ? 0.995 : 0.96;
    for (let y = Math.floor(SHEAR); y < H; y++) dust[y * W] += storm * 0.5 * (0.6 + 0.8 * rand());
    for (let x = 0; x < W; x++) {
      const [u] = fluid.velocity(x, H - 1);
      dust[(H - 1) * W + x] += storm * Math.min(0.8, Math.abs(u) * 0.3) * rand();
    }

    // Debris: blown in on the wind, and torn off the floor.
    const pieces = storm * 3;
    for (let n = 0; n < Math.floor(pieces) + (rand() < pieces % 1 ? 1 : 0); n++) {
      const fromFloor = rand() < 0.4;
      const x = fromFloor ? rand() * W : -1;
      const y = fromFloor ? H - 1.5 : 2 + rand() * (H - 3);
      const [u, v] = fluid.velocity(Math.max(0, x), y);
      const roll = rand();
      const leafColors = pickLeaf(month, rand());
      const kind = roll < 0.7 ? (leafColors === "snow" ? "snow" : "leaf") : roll < 0.9 ? "twig" : "pebble";
      if (kind === "snow" && fromFloor) continue;
      bodies.push(
        new Body({
          kind,
          x,
          y,
          vx: u,
          vy: fromFloor ? v - 1 - rand() : v,
          theta: rand() * TAU,
          flip: rand() * TAU,
          m: kind === "pebble" ? 1.6 : kind === "twig" ? 0.7 : kind === "snow" ? 0.06 : 0.25,
          c: kind === "pebble" ? 0.18 : kind === "twig" ? 0.2 : kind === "snow" ? 0.3 : 0.22,
          I: kind === "leaf" ? 0.04 : 0.3,
          cTheta: 0.02,
          lift: kind === "leaf" ? 0.08 : 0,
          e: kind === "pebble" ? 0.5 : 0.35,
          open: true,
          colors: leafColors,
          size: rand() < 0.4 ? 2 : 1,
        }),
      );
    }
    for (const b of bodies) {
      const impact = b.step(fluid);
      if (impact > 1.8) shake.hit(0.2 * impact * b.m);
      b.flip += 0.2 + 0.2 * Math.abs(b.omega) * 4;
    }
    for (let i = bodies.length - 1; i >= 0; i--) if (bodies[i].x > W + 2 || bodies[i].x < -3) bodies.splice(i, 1);

    const fade = endFade(f);
    debris?.step({ velocity: (x, y) => fluid.velocity(x, y) });
    const frame = new Frame(W, H);
    backdrop(frame, f, rgb("#241D17"));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const d = dust[y * W + x];
        if (d < 0.03) continue;
        // Shaded by the spin of the air: the billows' cores darker, their rims lit.
        const spin = Math.max(-1, Math.min(1, fluid.spin(x, y) * 1.5));
        const c = mix(mix(DUST_DARK, DUST_LIGHT, Math.min(1, d / 2.2)), spin > 0 ? DUST_WARM : DUST_DARK, Math.abs(spin) * 0.35);
        frame.set(x, y, c, Math.min(255, d * 300) * fade);
      }
    }
    for (let i = 0; i < W * H; i++) {
      if (wire[i] > 0.08) frame.set(i % W, (i / W) | 0, WIRE, Math.min(220, wire[i] * 300) * fade);
    }
    for (const b of bodies) {
      const speed = Math.hypot(b.vx, b.vy);
      if (speed > 2) {
        const color = b.kind === "snow" ? SNOW : b.kind === "leaf" ? b.colors[1] : b.kind === "twig" ? TWIG[1] : PEBBLE;
        for (let t = 1; t <= Math.min(5, speed); t++) frame.set(b.x - (b.vx * t) / speed, b.y - (b.vy * t) / speed, color, (b.kind === "snow" ? 80 : 150) * (1 - t / 6) * fade);
      }
      drawPiece(frame, { kind: b.kind, x: b.x, y: b.y, phi: b.theta, flip: b.flip, colors: b.colors, size: b.size }, 255 * fade);
    }
    // The picture is not shaken: knocked by a pixel, frame after frame as pebbles hit, it read on the LEDs as jitter.
    // The shake still draws its random numbers, so the wind blows as it always has.
    shake.apply(frame);
    frames.push(frame);
    // The changing digits do not shake with the picture: they stay as steady as the digits around them.
    debris?.capture(fade);
  }
  return frames;
}

/**
 * Water as a liquid with a free surface: FLIP (fluid-implicit-particle; Brackbill, Zhu and Bridson). The water is
 * ~3,600 particles, each a little parcel of water carrying its velocity (Euler–Lagrange material points); the grid,
 * one cell per pixel, solves the incompressible Euler (inviscid Navier–Stokes) equations for them each step:
 *
 *   particles → grid: their velocities are spread onto the faces of a staggered (MAC) grid;
 *   forces: gravity, Lorenz's rocking of the box, the whirl over the drain;
 *   pressure: in every cell holding water, ∇²p = ∇·u, the surface held at p = 0 and the walls letting nothing through;
 *   grid → particles: each particle takes the change in velocity (FLIP), with a little of the grid velocity (PIC) to
 *   keep it calm; then they move with the flow.
 *
 * So the surface stays sharp, waves break and curl, and water that flies off on its own is spray.
 */
class Liquid {
  constructor(rand, perCell) {
    this.rand = rand;
    this.perCell = perCell;
    this.px = [];
    this.py = [];
    this.pu = [];
    this.pv = [];
    // MAC grid: u on the W + 1 vertical faces of each row, v on the H + 1 horizontal faces of each column.
    this.u = new Float32Array((W + 1) * H);
    this.v = new Float32Array(W * (H + 1));
    this.fluid = new Uint8Array(W * H);
  }
  add(x, y, u, v) {
    this.px.push(x);
    this.py.push(y);
    this.pu.push(u);
    this.pv.push(v);
  }
  remove(i) {
    for (const a of [this.px, this.py, this.pu, this.pv]) {
      a[i] = a[a.length - 1];
      a.pop();
    }
  }
  get count() {
    return this.px.length;
  }
  /** Bilinear weights of a point on a staggered grid: cell coordinates (cx, cy) for that component. */
  static splat(gx, gy, nx, ny, fn) {
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    for (const [i, j, w] of [
      [x0, y0, (1 - fx) * (1 - fy)],
      [x0 + 1, y0, fx * (1 - fy)],
      [x0, y0 + 1, (1 - fx) * fy],
      [x0 + 1, y0 + 1, fx * fy],
    ]) {
      if (i >= 0 && j >= 0 && i < nx && j < ny && w > 0) fn(i, j, w);
    }
  }
  /** Grid velocity at a point (cell units: cell (i, j) spans [i, i+1] × [j, j+1]). */
  velocity(x, y) {
    let u = 0;
    let uw = 0;
    let v = 0;
    let vw = 0;
    Liquid.splat(x, y - 0.5, W + 1, H, (i, j, w) => {
      u += w * this.u[j * (W + 1) + i];
      uw += w;
    });
    Liquid.splat(x - 0.5, y, W, H + 1, (i, j, w) => {
      v += w * this.v[j * W + i];
      vw += w;
    });
    return [uw ? u / uw : 0, vw ? v / vw : 0];
  }
  step(dt, force) {
    const { px, py, pu, pv } = this;
    const n = px.length;
    // Particles → grid.
    const u = new Float32Array((W + 1) * H);
    const uw = new Float32Array((W + 1) * H);
    const v = new Float32Array(W * (H + 1));
    const vw = new Float32Array(W * (H + 1));
    const crowd = new Float32Array(W * H);
    this.fluid.fill(0);
    for (let p = 0; p < n; p++) {
      Liquid.splat(px[p], py[p] - 0.5, W + 1, H, (i, j, w) => {
        u[j * (W + 1) + i] += w * pu[p];
        uw[j * (W + 1) + i] += w;
      });
      Liquid.splat(px[p] - 0.5, py[p], W, H + 1, (i, j, w) => {
        v[j * W + i] += w * pv[p];
        vw[j * W + i] += w;
      });
      const ci = Math.min(W - 1, Math.max(0, Math.floor(px[p])));
      const cj = Math.min(H - 1, Math.max(0, Math.floor(py[p])));
      this.fluid[cj * W + ci] = 1;
      crowd[cj * W + ci]++;
    }
    for (let k = 0; k < u.length; k++) u[k] = uw[k] > 0 ? u[k] / uw[k] : 0;
    for (let k = 0; k < v.length; k++) v[k] = vw[k] > 0 ? v[k] / vw[k] : 0;
    const u0 = u.slice();
    const v0 = v.slice();
    // Forces, on faces next to water.
    for (let j = 0; j < H; j++) {
      for (let i = 1; i < W; i++) {
        if (this.fluid[j * W + i - 1] || this.fluid[j * W + i]) u[j * (W + 1) + i] += dt * force(i, j + 0.5)[0];
      }
    }
    for (let j = 1; j < H; j++) {
      for (let i = 0; i < W; i++) {
        if (this.fluid[(j - 1) * W + i] || this.fluid[j * W + i]) v[j * W + i] += dt * force(i + 0.5, j)[1];
      }
    }
    // The walls: no flow through them.
    for (let j = 0; j < H; j++) {
      u[j * (W + 1)] = 0;
      u[j * (W + 1) + W] = 0;
    }
    for (let i = 0; i < W; i++) {
      v[i] = 0;
      v[H * W + i] = 0;
    }
    // Pressure: Gauss–Seidel on the water cells; air cells at p = 0 (the free surface), walls closed.
    const p = new Float32Array(W * H);
    const div = new Float32Array(W * H);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        if (!this.fluid[j * W + i]) continue;
        div[j * W + i] = u[j * (W + 1) + i + 1] - u[j * (W + 1) + i] + v[(j + 1) * W + i] - v[j * W + i];
        // Density correction: where particles have crowded together, ask for a little outflow, so the water keeps
        // its volume instead of packing down (FLIP alone keeps the flow divergence-free, not the water's density).
        div[j * W + i] -= 0.6 * Math.max(0, crowd[j * W + i] / this.perCell - 1);
      }
    }
    for (let it = 0; it < 80; it++) {
      for (let j = 0; j < H; j++) {
        for (let i = 0; i < W; i++) {
          const c = j * W + i;
          if (!this.fluid[c]) continue;
          let sum = 0;
          let open = 0;
          if (i > 0) { open++; sum += p[c - 1]; }
          if (i < W - 1) { open++; sum += p[c + 1]; }
          if (j > 0) { open++; sum += p[c - W]; }
          if (j < H - 1) { open++; sum += p[c + W]; }
          p[c] = (sum - div[c]) / open;
        }
      }
    }
    for (let j = 0; j < H; j++) {
      for (let i = 1; i < W; i++) {
        if (this.fluid[j * W + i - 1] || this.fluid[j * W + i]) u[j * (W + 1) + i] -= p[j * W + i] - p[j * W + i - 1];
      }
    }
    for (let j = 1; j < H; j++) {
      for (let i = 0; i < W; i++) {
        if (this.fluid[(j - 1) * W + i] || this.fluid[j * W + i]) v[j * W + i] -= p[j * W + i] - p[(j - 1) * W + i];
      }
    }
    this.u = u;
    this.v = v;
    // Grid → particles (95 % FLIP, 5 % PIC), then move them with the flow (midpoint), kept inside the walls.
    for (let k = 0; k < n; k++) {
      const [gu, gv] = this.velocity(px[k], py[k]);
      let du = 0;
      let dw = 0;
      let dv = 0;
      let dvw = 0;
      Liquid.splat(px[k], py[k] - 0.5, W + 1, H, (i, j, w) => {
        du += w * (u[j * (W + 1) + i] - u0[j * (W + 1) + i]);
        dw += w;
      });
      Liquid.splat(px[k] - 0.5, py[k], W, H + 1, (i, j, w) => {
        dv += w * (v[j * W + i] - v0[j * W + i]);
        dvw += w;
      });
      pu[k] = 0.95 * (pu[k] + (dw ? du / dw : 0)) + 0.05 * gu;
      pv[k] = 0.95 * (pv[k] + (dvw ? dv / dvw : 0)) + 0.05 * gv;
      const [mu, mv] = this.velocity(px[k] + 0.5 * dt * gu, py[k] + 0.5 * dt * gv);
      px[k] += dt * mu;
      py[k] += dt * mv;
      // Particles flung clear of the water fly under gravity (spray), as the grid does not hold them.
      if (!this.fluid[Math.min(H - 1, Math.max(0, Math.floor(py[k]))) * W + Math.min(W - 1, Math.max(0, Math.floor(px[k])))]) {
        px[k] += dt * (pu[k] - mu) * 0.5;
        py[k] += dt * (pv[k] - mv) * 0.5;
      }
      if (px[k] < 0.05) { px[k] = 0.05 + this.rand() * 0.05; pu[k] = Math.abs(pu[k]) * 0.3; }
      if (px[k] > W - 0.05) { px[k] = W - 0.05 - this.rand() * 0.05; pu[k] = -Math.abs(pu[k]) * 0.3; }
      if (py[k] < 0.05) { py[k] = 0.05; pv[k] = Math.abs(pv[k]) * 0.3; }
      if (py[k] > H - 0.05) { py[k] = H - 0.05 - this.rand() * 0.05; pv[k] = -Math.abs(pv[k]) * 0.2; }
    }
  }
  /** Particles per pixel, smoothed a little: the water's density, for drawing its body and its surface. */
  density() {
    const d = new Float32Array(W * H);
    for (let k = 0; k < this.count; k++) {
      Liquid.splat(this.px[k] - 0.5, this.py[k] - 0.5, W, H, (i, j, w) => {
        d[j * W + i] += w;
      });
    }
    // Smoothed over the neighbouring pixels, so a gap of one pixel between particles does not read as air.
    const out = new Float32Array(W * H);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        let sum = 0;
        let n = 0;
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            const x = i + di;
            const y = j + dj;
            if (x < 0 || y < 0 || x >= W || y >= H) continue;
            const w = di === 0 && dj === 0 ? 4 : di === 0 || dj === 0 ? 2 : 1;
            sum += d[y * W + x] * w;
            n += w;
          }
        }
        out[j * W + i] = sum / n;
      }
    }
    return out;
  }
}

function waterSweep(seed, debris) {
  const rand = random(1858 + seed);
  const PPC = 4; // particles per cell of water
  const liquid = new Liquid(rand, PPC);
  const box = new Box({ speed: 1, r: 40, state: nudged([8, 12, 30], seed), dt: 0.04 });
  const shake = new Shake(rand);
  // The dam: the idle tank's water, rows 6–15 of the first 10 columns.
  for (let y = IDLE_LEVEL; y < H; y++) for (let x = 0; x < TANK_W; x++) for (let k = 0; k < PPC; k++) liquid.add(x + rand(), y + rand(), 0, 0);
  const full = W * 12.5 * PPC;
  const G = 0.3; // gravity, px/frame²
  const bubbles = [];
  let foam = new Float32Array(W * H);
  let walled = false;
  const frames = [];

  for (let f = 0; f < SWEEP_FRAMES; f++) {
    box.step();
    // Lorenz rocks the tank: a chaotic sideways acceleration, as if the box were shaken back and forth.
    const rock = ((0.07 * box.X) / 15) * (f < COVER_TO ? Math.min(1, f / 10) : Math.max(0.3, 1 - (f - COVER_TO) / 30));
    const drain = f >= COVER_TO ? Math.min(1, (f - COVER_TO) / 10) : 0;
    const force = (x, y) => {
      let fx = rock;
      let fy = G;
      if (drain) {
        // The whirl over the drain.
        const dx = x - W / 2;
        const dy = y - 16;
        const k = (1.6 * drain) / (dx * dx + dy * dy + 8);
        fx += -dy * k;
        fy += dx * k;
      }
      return [fx, fy];
    };
    // The flood: a jet through the left wall until there are 12.5 rows of water.
    if (f < COVER_TO && liquid.count < full) {
      for (let y = 1; y < H; y++) for (let k = 0; k < 6; k++) liquid.add(rand() * 1.2, y + rand(), 4.5 + rand() * 0.8, (rand() - 0.5) * 0.4);
    }
    // The drain: water leaves through the middle of the floor, nearest first; the box is empty by frame 88.
    if (f >= COVER_TO) {
      const target = Math.floor(full * (1 - easeIn((f - COVER_TO) / 40)));
      while (liquid.count > target) {
        let best = 0;
        let bestD = Infinity;
        for (let k = 0; k < liquid.count; k += 3) {
          const d = (liquid.px[k] - W / 2) ** 2 + (liquid.py[k] - 16) ** 2 * 4;
          if (d < bestD) { bestD = d; best = k; }
        }
        liquid.remove(best);
      }
    }
    liquid.step(0.5, force);
    liquid.step(0.5, force);

    const density = liquid.density();
    const water = (x, y) => x >= 0 && y >= 0 && x < W && y < H && density[y * W + x] > 1.2;
    // Whitewater: where the water moves fast, breaks or strikes a wall; carried along with it.
    foam = advect(foam, (x, y) => liquid.velocity(x + 0.5, y + 0.5));
    let impact = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        foam[i] *= 0.9;
        if (!water(x, y)) continue;
        const [u, v] = liquid.velocity(x + 0.5, y + 0.5);
        const speed = Math.hypot(u, v);
        if (!water(x, y - 1) && speed > 1.8) foam[i] += 0.12 * speed;
        if ((x === W - 1 && u > 1) || (x === 0 && u < -1)) {
          impact = Math.max(impact, Math.abs(u));
          foam[i] += 0.35;
        }
      }
    }
    if (impact > 1.6) {
      if (!walled) shake.hit(2.5);
      walled = true;
      shake.hit(Math.min(1, impact * 0.25));
    }
    // Bubbles: air driven in by breaking water. Light bodies with added mass; buoyancy carries them up.
    for (let k = 0; k < 3; k++) {
      const x = Math.floor(rand() * W);
      const y = Math.floor(rand() * H);
      if (water(x, y) && foam[y * W + x] > 0.2) bubbles.push(new Body({ x, y, m: 0.02, ma: 0.5, mf: 1, c: 0.22, e: 0, size: rand() < 0.3 ? 2 : 1 }));
    }
    const flow = { velocity: (x, y) => liquid.velocity(x + 0.5, y + 0.5), spin: () => 0 };

    const fade = endFade(f);
    debris?.step({ velocity: (x, y) => liquid.velocity(x + 0.5, y + 0.5), water: (x, y) => water(Math.round(x), Math.round(y)) });
    const frame = new Frame(W, H);
    backdrop(frame, f, rgb("#06111C"));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!water(x, y)) {
          // A pixel with a few particles in it, away from the water: spray.
          if (density[i] > 0.35) frame.set(x, y, SPRAY, Math.min(240, density[i] * 260) * fade);
          continue;
        }
        // Darker with depth below the surface above it.
        let depth = 0;
        for (let k = y - 1; k >= 0 && water(x, k); k--) depth++;
        let col = WATER_SHADES[Math.max(0, WATER_SHADES.length - 1 - Math.floor(depth / 2.5))];
        if (!water(x, y - 1)) col = mix(col, FOAM, 0.8);
        col = mix(col, FOAM, Math.min(0.9, foam[i] * 0.8));
        frame.set(x, y, col, 255 * fade);
      }
    }
    for (const b of bubbles) {
      b.step(flow);
      const x = Math.round(b.x);
      const y = Math.round(b.y);
      if (!water(x, y) || b.age > 80) {
        if (!water(x, y)) frame.set(b.x, b.y, rgb("#FFFFFF"), 230 * fade);
        b.done = true;
        continue;
      }
      drawBubble(frame, b.x, b.y, b.size, fade);
    }
    for (let i = bubbles.length - 1; i >= 0; i--) if (bubbles[i].done) bubbles.splice(i, 1);
    // The picture is not shaken: knocked by a pixel as things hit, it read on the LEDs as jitter. The shake still
    // draws its random numbers, so everything moves as it always has.
    shake.apply(frame);
    frames.push(frame);
    // The changing digits do not shake with the picture: they stay as steady as the digits around them.
    debris?.capture(fade);
  }
  return frames;
}

// ---- Today's marker ---------------------------------------------------------------------------------------------

/** A slow breath over today's white marker, `w` × `h`: dims it and brings it back, every two seconds. */
function pulseFrames(w, h) {
  const frames = [];
  for (let f = 0; f < 50; f++) {
    const frame = new Frame(w, h);
    const a = 190 * (1 - Math.cos((f / 50) * Math.PI * 2)) * 0.5;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) frame.set(x, y, [0, 0, 0], a);
    frames.push(frame);
  }
  return frames;
}

// ---- The changing digits ----------------------------------------------------------------------------------------
//
// The digits of the count that change are part of the sweep: each lit pixel of the old digit is a body in the same
// simulation, held in place until the effect reaches it, then carried off by the same physics. The fire heats it until
// it glows, chars and breaks off as an ember in the hot updraft; the wind tears it loose where the air runs fast and
// blows it through the tunnel; the water lifts it off and carries it in its current until it dissolves; the sand
// knocks it loose, it falls and is buried. The pixels are the bar's own bold glyphs (tools/glyphs.json, read off the
// bar's screen), at the place of the units digit of a five-digit count; each glyph is written to its own small
// animation, which the app moves to wherever a changing character is. The digits that do not change are not in it.

const GLYPHS = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "glyphs.json"), "utf8"));
/** Where the debris is drawn from: the units digit of "19,472" centred on the screen: x = (72 − 38) / 2 + 31. */
const DEBRIS_X = 48;
const GLYPH_NAMES = { ",": "comma", "+": "plus" };
const INK = rgb("#FFFFFF");
const GLOW = [INK, rgb("#FFF3C4"), rgb("#FFE082")];
/** A burning flake: charred dark inside the hot gas, glowing where the gas around it is cooler. */
const CHAR = rgb("#24130B");
const FLAKE_GLOW = rgb("#FF7A1A");

class Debris {
  /** The debris of every glyph, drawn at `x` (DEBRIS_X unless given). */
  constructor(kind, rand, x = DEBRIS_X) {
    this.kind = kind;
    this.rand = rand;
    this.glyphs = Object.entries(GLYPHS.pixels).map(([ch, px]) => ({
      ch,
      frames: [],
      bits: px.map(([dx, y]) => ({ x: x + dx, y, vx: 0, vy: 0, state: "fixed", heat: 0, age: 0, life: 30, alpha: 1 })),
    }));
  }
  step(env) {
    const rand = this.rand;
    // By the time the effect has covered the screen, nothing of the old digit is left in place: past that, any pixel
    // still there is taken (ignites, is torn loose, washed off or buried).
    this.f = (this.f ?? -1) + 1;
    const overdue = this.f > COVER_TO;
    for (const g of this.glyphs) {
      // Once a glyph has caught, the burning spreads through it, as through paper.
      const burning = this.kind === "fire" && g.bits.some((b) => b.state !== "fixed");
      for (const b of g.bits) {
        if (b.state === "gone" || b.state === "buried") continue;
        if (overdue && b.state === "fixed") {
          if (this.kind === "fire") b.heat = Math.max(b.heat, 2.21);
          else if (this.kind !== "sand" && rand() < 0.5) b.state = "loose";
        }
        if (this.kind === "fire") {
          if (b.state === "fixed") {
            // The flames reaching it: it is heated by the hottest gas just under it (flames lick up before they
            // engulf), flares, and breaks up as soon as it is hot, bottom first.
            let T = 0;
            for (let dy = 0; dy <= 4; dy++) T = Math.max(T, env.heat(b.x, Math.min(H - 1, b.y + dy)) * (1 - dy / 5));
            b.heat += 0.25 * T + (burning ? 0.12 : 0);
            if ((T > 0.18 || burning) && rand() < Math.min(0.5, Math.max(0, T - 0.18) * 1.2 + b.heat * 0.06)) {
              b.state = "loose";
              b.life = 40 + rand() * 30;
              [b.vx, b.vy] = env.velocity(b.x, b.y);
              b.vx += (rand() - 0.5) * 0.6;
              b.vy -= 0.6 + rand() * 0.7;
            }
          } else {
            // A flake in the fire: an Euler–Lagrange body lighter than the gas around it, m·v̇ = −c(v − u) + (m − m_f)g
            // (m = 0.15, m_f = 0.35, c = 0.1): the Navier–Stokes flow carries it, buoyancy lifts it; a little
            // turbulent jitter; the ceiling stops it and it slides along.
            const [u, v] = env.velocity(b.x, b.y);
            const m = 0.15;
            const mf = 0.35;
            const c = 0.1;
            b.px = b.x;
            b.py = b.y;
            b.vx += (-c * (b.vx - u)) / m + (rand() - 0.5) * 0.12;
            b.vy += (-c * (b.vy - v) + (m - mf) * GRAVITY) / m;
            b.x += b.vx;
            b.y += b.vy;
            if (b.y < 0) { b.y = 0; b.vy = Math.abs(b.vy) * 0.2; }
            if (b.x < -1 || b.x > W) b.state = "gone";
            b.T = env.heat(Math.min(W - 1, Math.max(0, b.x)), b.y);
            if (++b.age > b.life) b.state = "gone";
          }
        } else if (this.kind === "wind") {
          const [u, v] = env.velocity(b.x, b.y);
          if (b.state === "fixed") {
            // Torn loose where the air runs fast enough, a little at a time.
            const speed = Math.hypot(u, v);
            if (speed > 1.4 && rand() < 0.18 * (speed - 1.4)) {
              b.state = "loose";
              b.vx = u * 0.5;
              b.vy = v * 0.5;
            }
          } else {
            b.vx += (u - b.vx) / 2.5;
            b.vy += (v - b.vy) / 2.5 + 0.02;
            b.x += b.vx;
            b.y += b.vy;
            if (b.y < 0 || b.y > H - 1) { b.y = Math.min(H - 1, Math.max(0, b.y)); b.vy = -b.vy * 0.4; }
            b.alpha *= 0.985;
            if (b.x > W + 1) b.state = "gone";
          }
        } else if (this.kind === "water") {
          const wet = env.water(b.x, b.y);
          if (b.state === "fixed") {
            if (wet && rand() < 0.35) b.state = "loose";
          } else {
            const [u, v] = env.velocity(b.x, b.y);
            if (wet) {
              // Carried in the current, sinking a little, dissolving.
              b.vx += (u - b.vx) * 0.4;
              b.vy += (v - b.vy) * 0.4 + 0.01;
              b.alpha -= 0.018;
            } else b.vy += 0.2;
            b.x = Math.min(W - 1, Math.max(0, b.x + b.vx));
            b.y = Math.min(H - 1, Math.max(0, b.y + b.vy));
            if (b.alpha <= 0) b.state = "gone";
          }
        } else if (this.kind === "sand") {
          // Untouched while the sand pours in and fills the box around it. Once the drain has opened and the sand
          // under it (or in its own cell) has shifted away, each pixel goes with it: one more grain, moving by the
          // same falling-sand rules as the rest: down if it can, else down a diagonal, else it stays; out through
          // the drain in the floor. Two pixels never share a cell.
          const cx = Math.round(b.x);
          const cy = Math.round(b.y);
          if (b.state === "fixed") {
            const draining = env.hole[1] > env.hole[0];
            if (draining && (!env.taken(cx, cy + 1) || !env.taken(cx, cy))) b.state = "grain";
            continue;
          }
          if (cy >= H - 1) {
            if (cx >= env.hole[0] && cx < env.hole[1]) b.state = "gone";
            continue;
          }
          const mine = (x, y) => g.bits.some((o) => o !== b && o.state === "grain" && Math.round(o.x) === x && Math.round(o.y) === y);
          const free = (x, y) => x >= 0 && x < W && !env.taken(x, y) && !mine(x, y);
          const dirs = rand() < 0.5 ? [-1, 1] : [1, -1];
          if (free(cx, cy + 1)) b.y = cy + 1;
          else {
            for (const d of dirs) {
              if (free(cx + d, cy + 1)) {
                b.x = cx + d;
                b.y = cy + 1;
                break;
              }
            }
          }
        }
      }
    }
  }
  capture(fade, shake) {
    for (const g of this.glyphs) {
      const frame = new Frame(W, H);
      for (const b of g.bits) {
        if (b.state === "gone" || b.state === "buried") continue;
        let color = INK;
        let alpha = b.alpha;
        let trail = null;
        if (this.kind === "fire") {
          if (b.state === "fixed") {
            const k = Math.min(GLOW.length - 1.001, Math.min(1, b.heat / 1.5) * (GLOW.length - 1));
            color = mix(GLOW[Math.floor(k)], GLOW[Math.floor(k) + 1], k % 1);
          } else {
            const t = b.age / b.life;
            // A glowing flake, white-hot as it breaks off, cooling to yellow and orange as it rises; charred dark
            // only against bright flames, where a glow would not show.
            const glow = t < 0.15 ? mix(INK, rgb("#FFE38A"), t / 0.15) : mix(rgb("#FFE38A"), FLAKE_GLOW, Math.min(1, (t - 0.15) / 0.5));
            color = (b.T ?? 0) > 0.75 ? CHAR : glow;
            alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
            trail = color;
          }
        }
        if (trail && b.px !== undefined) frame.set(b.px, b.py, trail, 110 * Math.max(0, alpha) * fade);
        frame.set(b.x, b.y, color, 255 * Math.max(0, alpha) * fade);
      }
      g.frames.push(shake ? shake.shift(frame) : frame);
    }
  }
}

// ---- Output -----------------------------------------------------------------------------------------------------

mkdirSync(OUT, { recursive: true });
if (PREVIEW) mkdirSync(PREVIEW, { recursive: true });

const effect = (idle, sweep) => ({
  frames: [...idle, ...sweep],
  sections: { idle: [0, idle.length - 1], sweep: [idle.length, idle.length + sweep.length - 1] },
});
/**
 * Variants, so the days differ: three of fire, sand and water (the app picks by the day), and one wind per month,
 * its leaves the month's (the app picks by the month).
 */
const VARIANTS = 3;
const outputs = {};
const sweepOnly = (sweep) => ({ frames: sweep, sections: { sweep: [0, sweep.length - 1] } });
/**
 * Where a changing digit of the waiting screen's count can be (its left edge), for any count from 50,000 days left to
 * 50,000 bonus days: the sand's debris is drawn at each, as well as at DEBRIS_X. Slid sideways to another digit's
 * place, it would fall on sand that isn't where it lies there, and pile up or sink where the sand doesn't. The app
 * (src/main.ts SAND_DEBRIS_X) picks the section for the digit's place: "x<left edge>", or "sweep" at DEBRIS_X.
 */
const SAND_DEBRIS_X = [17, 20, 22, 24, 25, 27, 29, 30, 31, 32, 34, 36, 37, 39, 41, 43, 44, 51];
/**
 * One effect variant: its animation, and the debris of each glyph that can change, from the same run. Sand's debris
 * is drawn at every place a digit can be (SAND_DEBRIS_X), each place with random numbers of its own, so the debris at
 * DEBRIS_X is what it always was; the debris only reads the sand, so the sand is too.
 */
function withDebris(name, kind, idle, run) {
  const debris = new Debris(kind, random(name.length * 977 + idle.length));
  const placed = kind === "sand" ? SAND_DEBRIS_X.map((x) => new Debris(kind, random(name.length * 977 + idle.length + x * 7919), x)) : [];
  const all = [debris, ...placed];
  const together = { step: (env) => all.forEach((d) => d.step(env)), capture: (fade, shake) => all.forEach((d) => d.capture(fade, shake)) };
  outputs[`${name}_72x16.anim`] = effect(idle, run(placed.length ? together : debris));
  debris.glyphs.forEach((g, i) => {
    const frames = [...g.frames];
    const sections = { sweep: [0, g.frames.length - 1] };
    placed.forEach((d, k) => {
      sections[`x${SAND_DEBRIS_X[k]}`] = [frames.length, frames.length + d.glyphs[i].frames.length - 1];
      frames.push(...d.glyphs[i].frames);
    });
    outputs[`${name}_g${GLYPH_NAMES[g.ch] ?? g.ch}.anim`] = { frames, sections };
  });
}
for (let v = 0; v < VARIANTS; v++) {
  withDebris(`fire_${v}`, "fire", fireIdle(), (d) => fireSweep(v, d));
  withDebris(`sand_${v}`, "sand", sandIdle(), (d) => sandSweep(v, d));
  withDebris(`water_${v}`, "water", waterIdle(), (d) => waterSweep(v, d));
}
for (let month = 1; month <= 12; month++) {
  const m = String(month).padStart(2, "0");
  withDebris(`wind_${m}`, "wind", windIdle(month), (d) => windSweep(month, month, d));
}
outputs["pulse_1x4.anim"] = { frames: pulseFrames(1, 4), sections: {} };
outputs["pulse_1x1.anim"] = { frames: pulseFrames(1, 1), sections: {} };

for (const [name, { frames, sections }] of Object.entries(outputs)) {
  const file = encodeAnim(frames, FPS, sections);
  writeFileSync(join(OUT, name), file);
  console.log(`${name}: ${frames.length} frames, ${file.length} bytes`);
  if (PREVIEW) writeFileSync(join(PREVIEW, name.replace(".anim", ".png")), previewPng(frames, { scale: 4, cols: 4 }));
}
const ms = (f) => ((f / FPS) * 1000).toFixed(0);
console.log(`sweeps: ${SWEEP_FRAMES} frames, ${ms(SWEEP_FRAMES)} ms; covered ${ms(COVER_FROM)}–${ms(COVER_TO)} ms`);
