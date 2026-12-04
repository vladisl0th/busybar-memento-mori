import { textWidth, type DeviceFont } from "@busy-app/busy-lib";

export interface Quote {
  text: string;
  by: string;
}

/** Quote of the day for the back screen. Printable ASCII only: the device fonts have nothing else. */
export const QUOTES: readonly Quote[] = [
  { text: "It is not that we have a short time to live, but that we waste a lot of it.", by: "Seneca" },
  { text: "Life is long if you know how to use it.", by: "Seneca" },
  { text: "While we are postponing, life speeds by.", by: "Seneca" },
  { text: "Begin at once to live, and count each separate day as a separate life.", by: "Seneca" },
  { text: "Let us prepare our minds as if we had come to the very end of life.", by: "Seneca" },
  { text: "You could leave life right now. Let that determine what you do and say and think.", by: "Marcus Aurelius" },
  { text: "Do not act as if you were going to live ten thousand years. Death hangs over you.", by: "Marcus Aurelius" },
  { text: "Do every act of your life as though it were the very last act of your life.", by: "Marcus Aurelius" },
  { text: "Loss is nothing else but change, and change is Nature's delight.", by: "Marcus Aurelius" },
  { text: "Let death be daily before your eyes, and you will never entertain any abject thought.", by: "Epictetus" },
  { text: "Seize the day, trusting as little as possible in tomorrow.", by: "Horace" },
  { text: "Pale Death knocks with impartial foot at the hovels of the poor and the towers of kings.", by: "Horace" },
  { text: "To philosophize is to learn to die.", by: "Montaigne" },
  { text: "Death is nothing to us.", by: "Epicurus" },
  { text: "Each day is a little life.", by: "Schopenhauer" },
  { text: "So teach us to number our days, that we may apply our hearts unto wisdom.", by: "Psalm 90" },
  { text: "Time is the most valuable thing a man can spend.", by: "Theophrastus" },
  { text: "Life is short, the art long.", by: "Hippocrates" },
  { text: "No one knows whether death may not be the greatest good.", by: "Socrates" },
  { text: "Remember that you must die.", by: "Memento mori" },
];

/** A quote broken into lines that fit the back screen, in the largest font that keeps it within its line limit. */
export interface WrappedQuote {
  font: DeviceFont;
  lines: string[];
  by: string;
}

/** Fonts to try, largest first, with the most lines each may take on the 80 px back screen. */
const FITS = [
  { font: "large", maxLines: 4 },
  { font: "normal", maxLines: 5 },
  { font: "small", maxLines: 6 },
] as const;

/** Most lines a quote can take: the number of text elements the back screen keeps. */
export const MAX_QUOTE_LINES = 6;

/** Greedy word wrap to `width` px. A single word wider than the line gets a line of its own. */
function wrap(text: string, font: DeviceFont, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(next, font) > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Narrows the wrap while the line count holds, so the lines come out even instead of ending on a lone word. */
function balance(text: string, font: DeviceFont, width: number, lines: string[]): string[] {
  let best = lines;
  for (let w = width - 4; w > width / 2; w -= 4) {
    const narrower = wrap(text, font, w);
    if (narrower.length !== lines.length) break;
    best = narrower;
  }
  return best;
}

export function wrapQuote(quote: Quote, width: number): WrappedQuote {
  for (const fit of FITS) {
    const lines = wrap(quote.text, fit.font, width);
    if (lines.length <= fit.maxLines) {
      return { font: fit.font, lines: balance(quote.text, fit.font, width, lines), by: quote.by };
    }
  }
  // Longer than any quote above: the smallest font, cut to the lines there are.
  return { font: "small", lines: wrap(quote.text, "small", width).slice(0, MAX_QUOTE_LINES), by: quote.by };
}
