# Memento Mori

**Your days left, as a life calendar, on the BUSY Bar. Once a day, you press Start and watch the day taken away.**

<p align="center">
  <img src="docs/sand.gif" width="720" alt="Sand buries the count and drains away through the floor, taking the last digit with it; the new count glides into place">
</p>

*Memento mori*, "remember you will die", is an old idea: a reminder that time is short, so you spend it well. This
app puts it on your desk. It counts the days you have left, and once a day it asks you to let one go.

## How a day goes

1. **The day waits.** Your days left sit in the middle of the screen, with a small fire, sand pile, breeze or tank
   of water beside them.
2. **You take it away.** Press **Start** and the effect sweeps across the screen. The digits that change are burned,
   blown, washed or buried away, pixel by pixel, in the same simulation.
3. **The new count appears.** It fades in once the effect has cleared.
4. **You accept it.** Press **Start** again and the count glides into place among the rest of your life.

Then it's done until midnight. Turn the wheel any time to look at your life another way.

## Four ways to lose a day

By default it's a different one each day. Each has three variants, and the wind has one for every month, so no two
days look the same.

### Fire
A room fire: the floor catches, flames roll along the ceiling, and the whole room flashes over.

<img src="docs/fire.gif" width="720" alt="A room fire burns the last digit away">

### Sand
An avalanche buries the screen, then drains through the floor like an hourglass, and the changing digits pour out
with it.

<img src="docs/sand.gif" width="720" alt="Sand buries the count and drains away with the last digit">

### Wind
A dust storm blows the month's leaves through: blossom in spring, deep green in summer, rust in autumn, snow in winter.

<img src="docs/wind.gif" width="720" alt="A winter wind with snow blows the last digit away">

### Water
A dam bursts, the flood slams into the far wall, sloshes back and forth, and drains through a whirlpool.

<img src="docs/water.gif" width="720" alt="A flood washes the last digit away">

## Six ways to count

Turn the wheel to switch. The app remembers your choice.

<img src="docs/views.gif" width="720" alt="Days left, weeks left, years left, share of life lived, age, and day of life">

- **Days left**, **weeks left**, **years left**
- **Share of life lived**, ticking live, down to a quarter of a second
- **Your age** against your expected lifespan
- **Your day of life** out of all of them

The bar under the number is your whole life, from green at birth to red at the end, with today in white. Prefer a
**calendar of years**? It shows one light a year and one column a decade:

<img src="docs/calendar.gif" width="720" alt="The calendar of years layout">

## A quote on the back

The back screen shows a memento mori quote of the day, from Seneca, Marcus Aurelius, Epictetus, Horace and others.
It can mirror the front instead.

<img src="docs/back.png" width="480" alt="Back screen: Pale Death knocks with impartial foot at the hovels of the poor and the towers of kings. Horace">

## Controls

| Control | Action |
|---|---|
| **Start** or **OK** | Take today away, then accept the new count |
| **Wheel** | Switch what the number shows |
| **Back** | Exit |

## Settings

Open **APPS → Memento Mori → Setup** on the bar, or the bar's web page. Relaunch the app after a change.

| Setting | Choices |
|---|---|
| **Birth date** | Year, month, day |
| **Life expectancy** | In years; 73 by default, about the world average |
| **Front screen** | Progress bar, or calendar of years |
| **Back screen** | Quote of the day, or the same as the front |
| **Effect** | A different one each day, or always fire, sand, wind or water |
| **New digits** | Fade in after the effect, or appear seamlessly under it |
| **% lived decimals** | 3 to 10: from a number that moves every 7 hours to one that moves every 2.5 ms |
| **Demo** | Until the birth date is set, always, or never |

**Demo mode.** Until you set your birth date, the app shows itself off: a made-up life loses a day every 16 seconds,
to each effect in turn. Any control ends the demo. Set it to *Always* to leave it running, for example on a shop
display.

## How it's made

Every effect is a real physical simulation, not a drawing: fluid dynamics for fire, wind and water, a granular model
for sand, and free bodies for the leaves, embers and bubbles, all stirred by Lorenz's chaotic equations. It runs
ahead of time on a computer, and the bar plays the exact frames. Every pixel of the old digits is part of it.

The details, from the equations to the file format, are in [How it works](docs/HOW-IT-WORKS.md).

## Building

```sh
npm install
npm run anims         # optional: re-run the simulations into src/animations/ (several minutes)
npm run typecheck
npm run build         # dist/app.vladisl0th.memento_mori.tgz
npm run app:stop      # stop the app first if it is running
npm run app:install   # install on the BUSY Bar over USB (--addr <host> for another)
npm run app:run
```

Stop the app before installing a new version: while an animation is on screen, the bar keeps its file open and the
install fails half way. It builds on Node 24.

The sister app, [Chaosbox](https://github.com/vladisl0th/busybar-chaosbox), shares its physics engine.

## License

MIT
