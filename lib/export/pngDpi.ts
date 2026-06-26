// PNG physical-resolution (pHYs) metadata. A PNG with no pHYs chunk is shown at
// a viewer-default 72/96 PPI, so a 6750px-wide sheet opens as 93.75" instead of
// 22.5". Writing pHYs makes the *embedded* resolution explicit (e.g. 300 PPI)
// WITHOUT resampling — the pixel data (IHDR/IDAT) is never touched, so the file
// stays exactly 6750 × N px and Photoshop/RIP report 22.5" wide.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Pixels per metre for a DPI value (1 inch = 0.0254 m). 300dpi → 11811. */
export function pixelsPerMetre(dpi: number): number {
  return Math.round(dpi / 0.0254);
}

/** A complete pHYs chunk (len + "pHYs" + 9-byte data + crc) for the given DPI. */
export function physChunk(dpi: number): Uint8Array {
  const ppm = pixelsPerMetre(dpi);
  const out = new Uint8Array(21); // 4 len + 4 type + 9 data + 4 crc
  const view = new DataView(out.buffer);
  view.setUint32(0, 9); // data length
  out[4] = 0x70; // p
  out[5] = 0x48; // H
  out[6] = 0x59; // Y
  out[7] = 0x73; // s
  view.setUint32(8, ppm); // pixels per unit, X
  view.setUint32(12, ppm); // pixels per unit, Y
  out[16] = 1; // unit specifier: 1 = metre
  view.setUint32(17, crc32(out.subarray(4, 17))); // crc over type + data
  return out;
}

function readU32(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

/**
 * Insert (or replace) a pHYs chunk in an encoded PNG so it declares `dpi`,
 * placed immediately after IHDR per the spec. Returns the original bytes
 * unchanged if the input isn't a PNG we recognise. Does NOT resample.
 */
export function injectPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  const SIG = 8;
  // signature + IHDR (4 len + 4 "IHDR" + 13 data + 4 crc = 25 bytes) must exist
  if (png.length < SIG + 25) return png;
  const isIhdr =
    png[12] === 0x49 && png[13] === 0x48 && png[14] === 0x44 && png[15] === 0x52;
  if (!isIhdr) return png;
  const ihdrEnd = SIG + 12 + readU32(png, SIG); // = 33 for the standard 13-byte IHDR

  const segments: Uint8Array[] = [png.subarray(0, ihdrEnd), physChunk(dpi)];
  let off = ihdrEnd;
  while (off + 8 <= png.length) {
    const len = readU32(png, off);
    const isPhys =
      png[off + 4] === 0x70 &&
      png[off + 5] === 0x48 &&
      png[off + 6] === 0x59 &&
      png[off + 7] === 0x73;
    const total = 12 + len;
    if (!isPhys) segments.push(png.subarray(off, off + total)); // drop any old pHYs
    off += total;
  }

  const size = segments.reduce((n, s) => n + s.length, 0);
  const out = new Uint8Array(size);
  let p = 0;
  for (const s of segments) {
    out.set(s, p);
    p += s.length;
  }
  return out;
}
