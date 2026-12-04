// Writes BUSY Bar .anim files ("bicycle1" containers) and PNG previews, with no dependencies.
//
// The format follows the firmware's scripts/seq2anim.py: a header, a table of named sections, then the frames.
// Every frame here is a key frame (all pixels present), its pixels run-length encoded when that is smaller, so the
// firmware can start any section at any frame. Pixels are argb8888, stored as B, G, R, A.

import { deflateSync } from "node:zlib";

const SIGNATURE = Buffer.from("bicycle1", "ascii");
const COLOR_ARGB8888 = 2;
const PIXELS_RAW = 0;
const PIXELS_RLE = 1;
const MASK_ALL_PIXELS = 1;

/** A frame: width × height RGBA pixels, row by row. */
export class Frame {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  /** Sets one pixel; off-frame pixels are ignored. `a` is 0–255. Paints over what is there, blending by alpha. */
  set(x, y, [r, g, b], a = 255) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || a <= 0) return;
    const i = (y * this.width + x) * 4;
    const da = this.data[i + 3] / 255;
    const sa = Math.min(255, a) / 255;
    const oa = sa + da * (1 - sa);
    for (let c = 0; c < 3; c++) {
      this.data[i + c] = oa === 0 ? 0 : ([r, g, b][c] * sa + this.data[i + c] * da * (1 - sa)) / oa;
    }
    this.data[i + 3] = oa * 255;
  }

  get(x, y) {
    const i = (y * this.width + x) * 4;
    return [this.data[i], this.data[i + 1], this.data[i + 2], this.data[i + 3]];
  }
}

/** Run-length encoding of 4-byte blocks, as lib/toolbox/rle_encode: n < 128 repeats one block, 0x80|n copies n. */
function rle(src) {
  const blocks = src.length / 4;
  const same = (a, b) => src.readUInt32LE(a * 4) === src.readUInt32LE(b * 4);
  const out = [];
  let i = 0;
  while (i < blocks) {
    let run = 1;
    while (i + run < blocks && run < 127 && same(i, i + run)) run++;
    if (run >= 3) {
      out.push(Buffer.from([run]), src.subarray(i * 4, i * 4 + 4));
      i += run;
      continue;
    }
    // Copy blocks verbatim up to the next run of three.
    let n = 0;
    while (i + n < blocks && n < 127) {
      if (i + n + 2 < blocks && same(i + n, i + n + 1) && same(i + n, i + n + 2)) break;
      n++;
    }
    out.push(Buffer.from([0x80 | n]), src.subarray(i * 4, (i + n) * 4));
    i += n;
  }
  return Buffer.concat(out);
}

function encodeFrame(frame) {
  const raw = Buffer.alloc(frame.width * frame.height * 4);
  for (let p = 0; p < frame.width * frame.height; p++) {
    raw[p * 4] = frame.data[p * 4 + 2];
    raw[p * 4 + 1] = frame.data[p * 4 + 1];
    raw[p * 4 + 2] = frame.data[p * 4];
    raw[p * 4 + 3] = frame.data[p * 4 + 3];
  }
  const packed = rle(raw);
  const [encoding, pixels] = packed.length < raw.length ? [PIXELS_RLE, packed] : [PIXELS_RAW, raw];
  const head = Buffer.alloc(5);
  head.writeUInt8(encoding | (MASK_ALL_PIXELS << 4), 0);
  head.writeUInt16LE(0, 1); // mask length in bits: no mask, every pixel is present
  head.writeUInt16LE(pixels.length, 3);
  return Buffer.concat([head, pixels]);
}

/**
 * Builds an .anim file. `sections` maps a name to [first, last] frame, both inclusive; "default", the whole
 * animation, is added first, as the firmware expects.
 */
export function encodeAnim(frames, fps, sections) {
  const { width, height } = frames[0];
  const encoded = frames.map(encodeFrame);
  const all = [["default", 0, frames.length - 1], ...Object.entries(sections).map(([n, [s, e]]) => [n, s, e])];

  const sectionsLen = all.reduce((sum, [name]) => sum + 12 + Buffer.byteLength(name) + 1, 0);
  const offsets = [];
  let offset = 34 + sectionsLen;
  for (const f of encoded) {
    offsets.push(offset);
    offset += f.length;
  }

  const header = Buffer.alloc(34);
  SIGNATURE.copy(header, 0);
  header.writeUInt8(0, 8); // flags
  header.writeUInt8(width, 9);
  header.writeUInt8(height, 10);
  header.writeUInt8(COLOR_ARGB8888, 11);
  header.writeUInt16LE(0, 12); // longest mask, in bits
  header.writeUInt16LE(Math.max(...encoded.map((f) => f.length - 5)), 14); // longest pixel data
  header.writeUInt8(fps, 16);
  header.writeUInt8(0, 17);
  header.writeUInt32LE(sectionsLen, 18);
  header.writeUInt32LE(encoded.reduce((s, f) => s + f.length, 0), 22);
  header.writeUInt32LE(all.length, 26);
  header.writeUInt32LE(encoded.length, 30);

  const table = all.map(([name, start, end]) => {
    if (start < 0 || end >= frames.length || start > end) throw new Error(`section ${name}: bad range ${start}..${end}`);
    const b = Buffer.alloc(12);
    b.writeUInt32LE(start, 0);
    b.writeUInt32LE(end, 4);
    b.writeUInt32LE(offsets[start], 8);
    return Buffer.concat([b, Buffer.from(name, "utf8"), Buffer.from([0])]);
  });
  return Buffer.concat([header, ...table, ...encoded]);
}

// ---- PNG previews ------------------------------------------------------------------------------------------------

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (b) => {
  let c = -1;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

/** A contact sheet: the frames in a grid of `cols`, each pixel `scale` px, on black, as an LED screen would show. */
export function previewPng(frames, { scale = 6, cols = 4 } = {}) {
  const fw = frames[0].width * scale + scale;
  const fh = frames[0].height * scale + scale;
  const rows = Math.ceil(frames.length / cols);
  const W = fw * cols;
  const H = fh * rows;
  const raw = Buffer.alloc((W * 3 + 1) * H);
  frames.forEach((f, n) => {
    const ox = (n % cols) * fw;
    const oy = Math.floor(n / cols) * fh;
    for (let y = 0; y < f.height * scale; y++) {
      for (let x = 0; x < f.width * scale; x++) {
        const [r, g, b, a] = f.get(Math.floor(x / scale), Math.floor(y / scale));
        const edge = x % scale === 0 || y % scale === 0;
        const q = (oy + y) * (W * 3 + 1) + 1 + (ox + x) * 3;
        const k = edge ? 0.25 : a / 255;
        raw[q] = r * k;
        raw[q + 1] = g * k;
        raw[q + 2] = b * k;
      }
    }
  });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
