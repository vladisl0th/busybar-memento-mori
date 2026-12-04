# Memento Mori

Days left to live, as a life calendar: a JavaScript app for the BUSY Bar. Once a day, press Start and fire, sand, wind
or water takes the day away, simulated by real physics.

![The day taken away by sand, from the waiting screen to the new count](docs/ritual.png)

## What it shows

- **Front (72×16):** a big number with its label, and your life so far, either as a gradient progress bar or as a
  calendar of years (one LED per year, one column per decade). Both use the same life gradient, green at birth,
  yellow halfway, red at the expected end: full colour for the time spent, dim for the time ahead, white for today
  or this year. The label takes the colour of today on the gradient. The number shows one of:
  - days left, weeks left, years left;
  - share of life lived, live by the clock: three decimals big, and up to five more small and ticking (in the label's
    place on the bar layout, leading the label line on the calendar), as set in **Layout → % lived decimals**;
  - age against the expected lifespan ("36 of 80 years");
  - day of life against the total ("13,351 of 29,220 days").
- **Back (160×80):** a memento mori quote of the day, from Seneca, Marcus Aurelius, Epictetus, Horace and others, or
  the front screen mirrored.
- Past the expected lifespan, the count turns gold and counts bonus days instead.

![The six views: days, weeks and years left, share of life lived, age, day of life](docs/views.png)

The numbers, the bar and the quote change just after midnight, by the bar's own clock and time zone.

### Taking the day away

Once a day, the front waits with your days left, centred on the screen, and a small animation beside it, no words. Press **Start** (or OK)
and the effect sweeps the whole screen. The digits that change (on most days, the last one) are part of it: their
pixels are burned, blown, washed away or buried by the same physics. The digits
that stay hold still over it. Once the effect has cleared, the new digits fade in from black over about 0.6 s, so
they stand apart from the ones swept away (or, with **Layout → New digits** set to *Seamless*, they are put in under
the effect while it covers the screen and come out as it clears). The new count then waits in the middle of the
screen for a second press of **Start** (or OK), to acknowledge the new day. With it, the count glides into its place
in the days-left view while "days left" and the bar or the calendar come up from black around it, whichever view was
showing before; turn the wheel from there for the others. It works once a day; later presses that day do nothing. Turn the wheel to leave it for now: until today is spent,
today's marker on the bar or the calendar breathes slowly. A new day comes at midnight.

The effect is one of four, set in **Layout → Effect** (by default a different one each day):

- **Fire**: a room fire. The floor catches, flames rise and roll along the ceiling, the whole room ignites at once
  (flashover), then it burns out to smoke and embers.
- **Sand**: an avalanche. A torrent of deep ochre sand blasts in, strikes the floor and the far wall, buries the
  screen, then funnels out through the floor like an hourglass; the changing digit holds through it all and pours
  out with the sand as it drains.
- **Wind**: a dust storm through a wind tunnel. Wind blows in on the left, fast aloft and slow near the ground; the
  shear between them rolls up into a train of billowing vortices (Kelvin–Helmholtz) that carry the dust, leaves,
  twigs and pebbles through and out on the right. The leaves are the season's, from spring's green and blossom to
  autumn's rust and winter's snow.
- **Water vortex**: a dam break. The little tank bursts and a flood follows it in a breaking wall that curls over,
  trapping air, and slams into the far wall; rocked by Lorenz's chaos, the water heaves between the walls; then it
  drains through a whirlpool in the floor.

| Control | Action |
|---|---|
| Start, OK | Take today away (once a day) |
| Wheel | Leave today's effect; switch the number shown (remembered between launches) |
| Back | Exit |

### Settings

Open **APPS → Memento Mori → Setup** on the bar, or the bar's web UI, and set:

- **Birth year**, **Birth month**, **Birth day**. Until they are changed from the default (1 January 2000), the app
  shows "Set your birth date in app settings" at launch, then the demo (below).
- **Life expectancy**, in years. The default is 73, about the global average.
- **Layout → Front screen**: *Progress bar* (default) or *Calendar of years*.
- **Layout → Back screen**: *Quote of the day* (default) or *Same as front*.
- **Layout → Effect**: *A different one each day* (default), *Fire*, *Sand*, *Wind* or *Water vortex*.
- **Layout → New digits**: *Fade in after the effect* (default) or *Seamless, under the effect*.
- **Layout → % lived decimals**: 3 to 10 (default 8). Three is the big number alone, moving about every 7 hours; each
  one more is a small, ticking digit worth a tenth as much time: 8 moves about every quarter second, 10 every 2.5 ms.
  The more digits, the smaller the rest gets to fit (see [Share of life lived](#share-of-life-lived)).
- **Layout → Demo**: *Until the birth date is set* (default), *Always* or *Off*. The demo plays a made-up life, a day
  every 16 seconds, each taken away by the next effect in turn: fire, sand, wind, water. Each made-up day ends in 0,
  so two digits (three every tenth day) go at once. Any control ends it and the app counts from the birth date it has;
  with *Always*, only Back works, to show the app off.

Apps read their settings when they start, so relaunch the app after changing them.

## Animations

`src/animations/*.anim` are drawn in code by `tools/make-anims.mjs` and encoded by `tools/anim.mjs`, a small encoder
for the BUSY Bar's `.anim` format written after the firmware's `scripts/seq2anim.py`. To change them, edit the
generator and run:

```sh
npm run anims                         # rewrite src/animations/
node tools/make-anims.mjs previews/   # and PNG contact sheets of every frame
```

- `fire_{0,1,2}`, `sand_{0,1,2}`, `water_{0,1,2}`: three variants of each effect, with different random seeds and
  different starting points on the Lorenz attractor, so no two days look the same. The app takes them in turn: with
  a different effect each day, an effect's variant steps on each time it comes round; with one effect chosen, its
  variant changes every day.
- `wind_01` … `wind_12`: one wind per month, its leaves the month's (northern hemisphere): snow and dry leaves in
  winter, buds, fresh green and blossom in spring, deep greens in summer, yellow then orange then rust and red in
  autumn.
- Each has an `idle` section (2 s, looped, in the 10 px on the left of today's screen) and a `sweep` section (3.84 s,
  played once). Every sweep covers its box fully from 1.2 to 1.92 s; the app puts in the new count at 1.55 s.
- `*_g0.anim` … `*_g9.anim`, `*_gcomma.anim`, `*_gplus.anim`: for every variant and month, the debris of each glyph the
  count can be made of, simulated in the same run as the effect: the glyph's pixels held in place until the effect
  reaches them, then carried off by it. The app draws the digits that stay over the sweep, plays the debris of each
  changing character where that character is (each file draws its glyph at the units digit of a five-digit count
  centred on the screen, x = 48, and is moved by the difference), and puts the new digits in under the sweep at 1.55 s.
  Sand's debris depends on where it stands, as the drain is in the middle of the floor, so each sand glyph file also
  has a section `x<X>` simulated at every place a glyph can stand (x = 17 … 51), and the app plays the one for its
  place: when several digits change, each drains from where it is.
- `tools/glyphs.json`: the bar's bold glyphs, read off its screen: each character's lit pixels and advance.
- `pulse_1x4.anim`, `pulse_1x1.anim`: today's marker breathing, on the bar and on the calendar.

How each is computed is set out in [The mathematics](#the-mathematics).

## The mathematics

Each effect is a physical simulation in which the screen is the box: 72 × 16 px, one grid cell per pixel, its
edges walls (the wind tunnel's sides excepted). Units are pixels and frames; there are 25 frames a second. Fire,
wind and water are fluid mechanics: the Navier–Stokes equations, driven by the Lorenz system, with the bodies in the
flow moving by the Euler–Lagrange equations. Sand is granular mechanics.

### The Lorenz system

Lorenz (1963) reduced Rayleigh–Bénard convection (a fluid layer in a box heated from below, the Boussinesq
Navier–Stokes equations) to the three largest modes of its stream function and temperature:

```math
\dot X = \sigma (Y - X), \qquad \dot Y = X (r - Z) - Y, \qquad \dot Z = X Y - \beta Z, \qquad \sigma = 10,\ \beta = 8/3.
```

It is integrated with fourth-order Runge–Kutta (6 substeps a frame, Lorenz time 0.035 to 0.045 a frame), and its
modes are laid on the screen. Three rolls fit across it and one from floor to ceiling:

```math
k = \frac{3\pi}{72}, \quad m = \frac{\pi}{16}, \qquad \frac{k}{m} = 0.67 \approx a_c = \tfrac{1}{\sqrt 2},
```

```math
\psi_L = A\,X \sin(kx)\sin(my), \qquad T_L = Y\cos(kx)\sin(my) - \tfrac12 (Z - r + 1)\sin(2my),
```

with x and y measured from the walls (half a pixel outside the screen). ψ_L vanishes on the walls, so no fluid
crosses them. r, the heating, is past the onset of chaos, r_c = 24.74, during each sweep: raised to 42 for fire
and to 48 for wind, held at 40 for water. Above r_c the rolls surge, slacken and reverse without warning. The Lorenz state is the
forcing of the full simulations:
- buoyancy β_L·T_L, upwards, in fire and wind (β_L = 0.006 and 0.012);
- the wind's gusts from X and the shaking of its shear layer from Y;
- the water's rocking from X.

Every variant starts from a different point (the base state nudged by up to ±1.5 in each variable), so each follows
its own trajectory.

### Navier–Stokes (fire, wind)

The incompressible Navier–Stokes equations on the screen's grid:

```math
\frac{\partial \mathbf u}{\partial t} + (\mathbf u\cdot\nabla)\mathbf u = -\nabla p + \nu \nabla^2 \mathbf u + \mathbf f, \qquad \nabla\cdot\mathbf u = 0,
```

solved with Stam's "stable fluids" (1999) on a cell-centred grid with a ghost layer, one step a frame:

1. **Forces:** u ← u + Δt f.
2. **Vorticity confinement** (Fedkiw, Stam and Jensen 2001), which puts back the spin a coarse grid smears out:

   ```math
   \omega = \partial_x v - \partial_y u, \qquad \mathbf N = \frac{\nabla|\omega|}{|\nabla|\omega||}, \qquad \mathbf f_\omega = \varepsilon\,(N_y\,\omega,\ -N_x\,\omega).
   ```

   ε = 0.55 for fire, 0.45 for wind.
3. **Viscous diffusion, implicit:** (1 − νΔt∇²)u = u₀, 12 Gauss–Seidel sweeps (ν = 0.002).
4. **Pressure projection:** solve ∇²p = ∇·u (30 Gauss–Seidel sweeps), then u ← u − ∇p, leaving ∇·u = 0.
5. **Self-advection, semi-Lagrangian:** u(x) ← u₀(x − Δt u(x)), with bilinear interpolation.
6. **Projection** again.
7. **Speed cap:** |u| ≤ 5 to 7 px a frame.

Walls are slip walls, as in Lorenz's model: the normal velocity is reflected in the ghost cells, the tangential one
copied. Scalars (heat, smoke, dust, the smoke wire) are carried the same semi-Lagrangian way:
q(x) ← q(x − Δt u(x)).

### Euler–Lagrange (leaves, twigs, pebbles, snow, embers, bubbles)

Each body has generalised coordinates q = (x, y, θ), the Lagrangian

```math
L = \tfrac12 (m + m_a)\,(\dot x^2 + \dot y^2) + \tfrac12 I \dot\theta^2 - (m - m_f)\, g\, h,
```

and the fluid acts through Rayleigh's dissipation function and, for a leaf, a lift force Q:

```math
D = \tfrac12 c\,|\dot{\mathbf x} - \mathbf u|^2 + \tfrac12 c_\theta \left(\dot\theta - \tfrac{\omega}{2}\right)^2,
```

```math
\mathbf Q = \lambda\,|\mathbf w|\,\sin 2\alpha\ (-w_y,\ w_x), \qquad \mathbf w = \mathbf u - \dot{\mathbf x},\ \ \alpha = \arg\mathbf w - \theta.
```

Here m_a is the added mass (half the displaced mass, for a bubble), m_f the displaced mass, u and ω the fluid's
velocity and vorticity at the body, and g = 0.06 px/frame². The Euler–Lagrange equations with dissipation,

```math
\frac{d}{dt}\frac{\partial L}{\partial \dot q} - \frac{\partial L}{\partial q} + \frac{\partial D}{\partial \dot q} = Q_q,
```

give (y downwards)

```math
(m + m_a)\ddot x = -c(\dot x - u) + Q_x, \qquad (m + m_a)\ddot y = -c(\dot y - v) + (m - m_f)g + Q_y, \qquad I\ddot\theta = -c_\theta\left(\dot\theta - \tfrac{\omega}{2}\right),
```

integrated with semi-implicit Euler steps. At a wall the normal velocity is reversed and multiplied by a coefficient
of restitution e. A leaf flips about its own length at a rate that grows with |w|; edge-on (|cos| < 0.3) it shows as
one pixel. Parameters:

| Body | m | c | lift λ | e | notes |
|---|---|---|---|---|---|
| leaf | 0.25 | 0.22 | 0.08 | 0.35 | I = 0.04, c_θ = 0.02 |
| twig | 0.7 | 0.2 | 0 | 0.35 | |
| pebble | 1.6 | 0.18 | 0 | 0.5 | |
| snowflake | 0.06 | 0.3 | 0 | 0.35 | winter months |
| ember | 0.15 | 0.25 | 0 | 0.2 | m_f = 0.25: rises |
| bubble | 0.02 | 0.22 | 0 | 0 | m_a = 0.5, m_f = 1: rises |

### Fire

**Idle: the classic "Doom fire" heat grid.** A heat field H on the screen plus 3 hidden rows below it, fed along its
bottom row with heat [22, 32, 36, 36, 32, 22] in columns 2–7. Each step, for every column (walked alternately left
to right and right to left, so the flame does not lean):

```math
H_{y-1,\ x + s} \leftarrow \max\left(0,\ H_{y,x} - \lfloor U(0,1)\,(c+1) \rfloor\right), \qquad s = \begin{cases}\pm 1 & \text{with probability } 0.35 \\ 0 & \text{otherwise}\end{cases}, \quad c = 4,
```

in place. Colour runs through black, deep red, orange, yellow and near white by heat (0–36); alpha ramps 70→255 over
heat 1–4. Fifty frames from a warmed-up state make the loop.

**Sweep: a room fire, as Boussinesq Navier–Stokes.** Heat T and smoke S are scalars carried by the flow, with

```math
\mathbf f = \bigl(0,\ -0.85 \min(T, 1.3) + \beta_L T_L\bigr) \quad (\text{up is } -y).
```

- **Fuel.** The floor catches along its length; its burning front is at x_f = 8 + 64·easeOut((f − 3)/14). It burns
  in patches: each column's fuel p_x does a bounded random walk (±0.175 a frame). The bottom two rows are set to at
  least fuel·(0.35 + 0.9 p_x)·(0.85 + 0.3U). Uneven heat matters: an even layer of hot gas is held down entirely
  by its own pressure; uneven heat rises in plumes.
- **Cooling.** Each frame T ← T − min(T, 0.012 + 0.06U), the uneven cooling tearing the gas into tongues. What cools
  becomes smoke: S ← 0.96 S + 0.4 ΔT(1 − flash).
- **Rollover and flashover.** Hot gas stopped by the ceiling spreads under it. Then the flash factor ramps 0→1 over
  frames 20–27, holds to 46 and falls over 6 frames. Wherever T > 0.12, T ← min(1.4, T + 0.22·flash·U·(1.2 − 0.5y/16)):
  the gas in the whole room ignites, hardest under the ceiling.
- **Burn-out.** Fuel falls to 0 over frames 46–62.
- **Embers.** Euler–Lagrange bodies thrown from cells with T > 0.75, buoyant (m_f > m).

### Sand

**Grains in flight are ballistic:**

```math
\mathbf v_{n+1} = \mathbf v_n + (0,\ 0.28), \qquad \mathbf x_{n+1} = \mathbf x_n + \mathbf v_{n+1}.
```

- **The torrent.** From frame 1 to 33, 26 grains a frame are fired from the left wall (8 a frame for the first
  three) with v_x ∈ [2.6, 5.0] and v_y ∈ [−0.6, 0.6].
- **The far wall** reflects with v_x ← −0.3 v_x.
- **Landing.** A grain reaching a taken cell bounces if |v| > 3.2, with probability ½ (v_y ← −0.35|v_y|,
  v_x ← 0.6 v_x, a puff of dust); otherwise it comes to rest in the first free cell above.
- **Resting grains** follow the falling-sand cellular automaton, two steps a frame, rows bottom to top, each row in
  a random direction. A grain moves into the cell below if it is free, else into a free cell diagonally below (left
  or right at random), else stays.
- **Burial.** From frame 20 to 48 sand also rains in at the top: each column, each step, with probability 0.55.
- **The hourglass.** From frame 48 the floor opens between columns 36 ± w:

  ```math
  w = 4 + 32\,\mathrm{easeIn}\!\left(\frac{f - 48}{38}\right).
  ```

  Grains reaching the floor there leave the screen, and the automaton drains the pile into the hole in a V.

**Idle:** a fixed four-row pile and a trickle: a grain born every other frame falls 1.5 px a frame, so the loop
repeats exactly every 50 frames.

### Wind

**Sweep: a wind tunnel.** Navier–Stokes with the side walls opened: floor and ceiling are walls; the left edge is an
inlet, its velocity given; the right edge an outlet, the pressure 0 (p ghost = −p) and the velocity carried on
unchanged. The inlet is wind over ground, fast above a shear layer at y_s = 8.5 and a fifth of that below:

```math
u_{\text{in}}(y) = U(t)\left[0.2 + 0.8\cdot\tfrac12\left(1 + \tanh\frac{y_s - y}{1.4}\right)\right], \qquad U(t) = 0.2 + s(t)\left(2.6 + 0.9\tanh\frac{X}{10}\right),
```

```math
v_{\text{in}}(y) = 0.5\,s(t)\tanh\frac{Y}{12}\, e^{-((y - y_s)/2.2)^2}.
```

s(t) is the storm: rising over 8 frames, holding to 48, dying over 26. A shear layer is unstable (Kelvin–Helmholtz):
disturbances on it grow and roll it up into a train of vortices, the billows of clouds and dust storms, which travel
downstream. Lorenz's X makes the wind gust; his Y shakes the layer, so the billows start unpredictably.
- **The smoke wire.** As in a real wind tunnel, rows 7–8 at the inlet carry a pale tracer, which the billows wind into
  spirals.
- **Dust.** Blown in below the shear layer and lifted off the floor in proportion to |u| there; carried by the flow
  with a settling speed of 0.08, decaying 0.5 % a frame (4 % after the storm).
- **Debris.** Leaves (or snowflakes), twigs and pebbles in the month's mix: three a frame at the height of the
  storm, about half blown in at the inlet and half torn off the floor.

**Idle: one steady roll**, Lorenz below the onset of chaos at its fixed point X* = √(β(r − 1)), r = 12, in a 10 px
box. A rider's closed streamline is integrated (midpoint method, Δt = 0.05) until it has turned 2π. The rider goes
round it a whole number of times in the 50-frame loop, so the loop is seamless.

### Water

**Sweep: a liquid with a free surface, by FLIP** (fluid-implicit-particle; Brackbill and Ruppel 1986, Zhu and Bridson
2005). The water is particles, 4 per cell (~3,600 when full), each carrying its velocity. Two substeps of Δt = ½ a
frame:

1. **Particles → grid.** Velocities are spread with bilinear weights onto a staggered (MAC) grid, u on vertical faces
   and v on horizontal ones. Cells holding particles are water.
2. **Forces** on faces next to water:

   ```math
   \mathbf f = \left(a_L,\ 0.3\right) + \mathbf f_{\text{drain}}, \qquad a_L = 0.07\,\frac{X}{15}\cdot\text{ramp}(t).
   ```

   Gravity, and Lorenz rocking the box: a chaotic sideways acceleration that throws the water from wall to wall.
3. **Pressure, the incompressible Euler equations.** In every water cell,

   ```math
   \sum_{\text{open } n} (p_n - p_c) = \nabla\cdot\mathbf u - 0.6\,\max\!\left(0,\ \frac{n_c}{4} - 1\right),
   ```

   80 Gauss–Seidel sweeps. Air cells have p = 0 (the free surface); walls are closed (no term). The last term is a
   density correction: where particles have crowded (n_c per cell), the flow is asked to diverge a little, so the
   water keeps its volume instead of packing down. Then u ← u − ∇p on faces next to water.
4. **Grid → particles,** 95 % FLIP and 5 % PIC:

   ```math
   \mathbf v_p \leftarrow 0.95\left(\mathbf v_p + \Delta\mathbf u_{\text{grid}}(\mathbf x_p)\right) + 0.05\,\mathbf u_{\text{grid}}(\mathbf x_p).
   ```

5. **Advection.** Particles move with the grid velocity (midpoint method). Those flung clear of the water keep more of
   their own velocity (spray). Walls reflect them.

- **The flood.** A jet through the left wall, 6 particles per row per frame at u ∈ [4.5, 5.3], until 12.5 rows'
  worth (W·12.5·4 particles) are in.
- **The drain.** From frame 48 the particle count follows

  ```math
  N(f) = N_{\text{full}}\left(1 - \mathrm{easeIn}\frac{f - 48}{40}\right),
  ```

  removing the particles nearest the plughole first (distance² = Δx² + 4Δy² from (36, 16)), with a whirl over it:

  ```math
  \mathbf f_{\text{drain}} = \frac{1.6\,d(t)}{r^2 + 8}\,(-\Delta y,\ \Delta x).
  ```

- **What you see.** The particle count per pixel, smoothed by [1 2 1; 2 4 2; 1 2 1]/16, is the water where it
  exceeds 1.2. Shade darkens with depth below the surface; the top pixel is foam. Isolated particles are spray.
- **Whitewater.** A scalar carried by the flow, made where water at the surface moves faster than 1.8 px a frame
  and where it strikes a wall; it decays 10 % a frame.
- **Bubbles.** Euler–Lagrange bodies released in the whitewater; they rise by buoyancy against drag and added mass
  and burst at the surface.

**Idle:** a small tank, its surface

```math
y_s(x, f) = 6 + 0.55\sin\!\left(0.75x - \frac{2\pi f}{50}\right) + 0.25\sin\!\left(1.6x + \frac{4\pi f}{50}\right),
```

with bubbles rising on fixed tracks of period 50.

### Share of life lived

With L the expected lifespan, one second is 100 % / (L · 365.25 · 86 400 s): 4.3·10⁻⁸ % at 73 years, 2.6·10⁻⁸ % at
120. For every second to move the last digit, 10⁻ⁿ ≤ that step, so n = 8 decimals, the last moving by 2–4 a second.
In the bar's bold font (7 px a digit, 4 the point, 9 the "%") "45.68912345%" is 82 px, wider than the 72 px screen, so
the first three decimals are big and the rest small (4 px a digit, each in its own cell, so a narrow "1" moves nothing
beside it). On the bar layout the big digits and the "%" take the largest fonts that fit with the small digits at
their widest, w = w_big + 1 + 4k + 1 + w_% ≤ 71 px, trying bold, then condensed (5 px a digit), then small:

| Decimals | Small digits k | Big digits | "%" | Width |
| --- | --- | --- | --- | --- |
| 3 | 0 | bold, with "lived" beside | bold | 48 + 2 + 16 px |
| 4–8 | 1–5 | bold | bold | 54–70 px |
| 9 | 6 | bold | small | 70 px |
| 10 | 7 | condensed | bold | 68 px |

On the calendar layout (49 px beside the calendar) the big digits stay bold on the first line and the small ones lead
the label line, "% lived" after them, the word dropped at 10 decimals.

The share is (days lived + seconds of today / 86 400) / total days, the seconds from the bar's clock carried on by the
app's own. It is redrawn when its digits change, as often as a step of the last digit, clamped to 250 ms – 1 s: the bar
draws a few frames a second at most, so at 9 and 10 decimals the last digits move on by several steps a frame (about
10 and 100). Ten is as fine as it goes: a step of the 10th decimal, 2.5 ms, is near the clock's 1 ms. Only the digits
that changed are sent to the screen. It is the time actually lived: taking the day away does not move it. Past 100 %,
two decimals are big and the total is one fewer.

How much real time one step of each digit is worth: a unit of the n-th decimal is 10⁻ⁿ % = 10⁻⁽ⁿ⁺²⁾ of a life, so at
80 years (2.52·10⁹ s) the 8th decimal is 2.52·10⁹ × 10⁻¹⁰ ≈ 0.25 s, which is why a second moves it by about 4 (3.96:
mostly 4, a 3 about every 25 seconds). Each place to the left is worth ten times more:

| Digit of `45.68912345 %` | One step, at 80 years | Shown with **% lived decimals** |
| --- | --- | --- |
| tens | 8 years | always |
| units | 292 days | always |
| 1st decimal | 29.2 days | always |
| 2nd decimal | 2.9 days | always |
| 3rd decimal, the last big one | 7.0 hours | always |
| 4th decimal, the first small one | 42 minutes | 4 and up |
| 5th decimal | 4.2 minutes | 5 and up |
| 6th decimal | 25 seconds | 6 and up |
| 7th decimal | 2.5 seconds | 7 and up |
| 8th decimal | 0.25 seconds | 8 and up |
| 9th decimal | 25 milliseconds | 9 and up |
| 10th decimal | 2.5 milliseconds | 10 |

For another lifespan L, scale by L / 80: at the default 73 years the 8th decimal is 0.23 s (steps of 4, now and then
5), at 120 years 0.38 s (steps of 2 and 3). A steady step of 1 a second would need a life of exactly 10⁸ or 10⁹
seconds.

### Shared

- **The changing digits.** Each lit pixel of a changing glyph is a body in the effect's simulation, fixed until the
  effect takes it, from the bar's own bold font at the units digit of the centred count (x = 48):
  - fire: heated by the hottest gas within 4 rows under it, T_eff = max_{0≤d≤4} T(x, y + d)(1 − d/5), its heat
    h += 0.25 T_eff a frame (plus 0.12 once its glyph has caught, the burn spreading through it as through paper); it
    glows white → pale yellow, and breaks off with probability min(0.5, 1.2(T_eff − 0.18) + 0.06h) a frame, with an
    upward kick. Loose, it is an Euler–Lagrange flake lighter than the gas,
    m v̇ = −c(v − u) + (m − m_f)g with m = 0.15, m_f = 0.35, c = 0.1: the Navier–Stokes flow carries it and buoyancy
    lifts it, the ceiling stops it. It glows white-hot → yellow → orange as it cools, charred dark where the gas
    around it is hotter than 0.75, with a one-frame trail; gone after 40–70 frames;
  - wind: torn loose with probability 0.18(|u| − 1.4) a frame where |u| > 1.4, then
    v ← v + (u − v)/2.5 + (0, 0.02), bouncing off floor and ceiling, fading 1.5 % a frame, out of the tunnel;
  - water: lifted off with probability 0.35 a frame once the water reaches it, then v ← v + 0.4(u − v) + (0, 0.01)
    in the water (falling under gravity out of it), dissolving 1.8 % a frame;
  - sand: untouched while the sand pours in, fills the box around it and holds. Once the drain has opened and the
    sand under it (or in its own cell) has shifted away, each pixel goes with it, one more grain of the
    falling-sand automaton: down if the cell below is free, else down a free diagonal, else it stays (two pixels
    never share a cell), and out through the drain in the floor. The sand is deep ochre, so the white digit stays
    plain to see.

  For fire, wind and water, past frame 48 any pixel still in place is taken, so nothing of the old digit is left once
  the screen has been covered; the sand's digit stays in the pile and drains with it. What moves the digit's pixels
  is the flow, never the camera.
- **The new digits.** Faded in, they are drawn once the sweep has ended (4.3 s after the press, leaving the bar time
  to start it and play all 96 frames) in 8 steps of 80 ms, colour alpha
  a_k = 255k/8; seamless, they go in at full under the effect at 1.55 s, inside the cover (frames 30–48).
- **The glide.** After the second press, with k = t / 450 ms going by the clock (so slow frames don't stretch it), the
  count moves from the middle to its place in the days-left view along the ease-out e = 1 − (1 − k)², rounded to whole
  pixels. The rest of the view is drawn once under a black veil of alpha 255(1 − e), so it comes up as the count
  arrives.
- **The cover.** A backdrop fades in over frames 23–30 and out over 48–55 (alpha linear), so nothing behind shows
  through frames 30–48 even where the effect thins.
- **The end.** Over the last 14 frames everything fades, so each sweep ends on a clear screen.
- **No shake.** The picture is never knocked about by impacts: offset by a pixel frame after frame, it read on the
  LEDs as jitter. (The generator's `Shake` still draws its random numbers, so every effect moves as it always has.)
- **Today's marker** breathes with a black overlay of opacity

  ```math
  \alpha(f) = 190\cdot\tfrac12\left(1 - \cos\frac{2\pi f}{50}\right).
  ```

- **Encoding.** Each frame is a key frame, its BGRA pixels run-length encoded in 4-byte blocks where that is smaller
  (n < 128 repeats one block, 0x80 | n copies n).

## Building

```sh
npm install
npm run anims         # optional: simulate every effect into src/animations/ (several minutes)
npm run typecheck
npm run build         # dist/app.vladisl0th.memento_mori.tgz
npm run app:stop      # stop the app first if it is running: see below
npm run app:install   # install it on the BUSY Bar connected over USB (--addr <host> for another)
npm run app:run
```

Stop the app before installing a new version. While an animation is on screen the BUSY Bar keeps its file open,
and the install fails half way ("Cannot delete app" in the device log), leaving the app uninstalled.

It builds on Node 24 (`.nvmrc`); Node 26 breaks the build.

### Notes

Raise `heap_size_kib` if the app runs out of memory. Running out shows "App crashed, Restart device", and the bar then
needs a restart. The bar parses the app's scripts into its heap at every launch, so their size counts twice: in memory
and in start-up time. This app talks to the bar through its own small client (`shared/device.ts`, the four calls it
makes) rather than busy-lib's `BusyBar`, which bundles every endpoint: that halves the scripts (59 → 32 KB) and the
start-up (4.5 → about 2 s). It runs in 128 KiB, sweeps and all; it asks for 256, for headroom.

Fonts measured by the layout (`textWidth`, `row`, `column`) need their metrics bundled, and the build bundles only the
fonts it finds written as `font: "name"` literals. A font that is only ever chosen at run time has none, and measuring
it throws; list every such font as a literal somewhere (here, `SHRINKING` in `src/main.ts`).

## License

MIT
