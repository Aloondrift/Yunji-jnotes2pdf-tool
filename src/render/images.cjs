'use strict';

const zlib = require('zlib');

function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let p = 8;
  let w = 0;
  let h = 0;
  let depth = 0;
  let color = 0;
  let interlace = 0;
  const idat = [];
  let plte = null;
  while (p + 8 <= buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('ascii', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      depth = data[8];
      color = data[9];
      interlace = data[12];
    } else if (type === 'PLTE') {
      plte = data;
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    p += 12 + len;
  }
  if (interlace !== 0) throw new Error('interlaced PNG not supported');
  if (depth !== 8 && depth !== 16) throw new Error('PNG bit depth not supported: ' + depth);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color];
  if (!channels) throw new Error('PNG color type not supported: ' + color);
  const bpp = depth === 16 ? channels * 2 : channels;
  const stride = w * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(h * stride);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const cur = Buffer.from(
      raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride),
    );
    for (let x = 0; x < stride; x++) {
      const left = x >= bpp ? cur[x - bpp] : 0;
      const up = prev[x];
      const upLeft = x >= bpp ? prev[x - bpp] : 0;
      let v = cur[x];
      if (filter === 1) v = (v + left) & 0xff;
      else if (filter === 2) v = (v + up) & 0xff;
      else if (filter === 3) v = (v + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) {
        const p0 = left + up - upLeft;
        const pa = Math.abs(p0 - left);
        const pb = Math.abs(p0 - up);
        const pc = Math.abs(p0 - upLeft);
        const pr = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        v = (v + pr) & 0xff;
      } else if (filter !== 0) {
        throw new Error('bad PNG filter ' + filter);
      }
      cur[x] = v;
    }
    cur.copy(out, y * stride);
    prev = cur;
  }

  const rgb = Buffer.alloc(w * h * 3);
  const useAlpha = color === 6 || color === 4;
  const alpha = useAlpha ? Buffer.alloc(w * h) : null;
  const step = depth === 16 ? 2 : 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = y * stride + x * bpp;
      const di = (y * w + x) * 3;
      let r;
      let g;
      let bl;
      if (color === 0) {
        r = g = bl = out[si];
      } else if (color === 2) {
        r = out[si];
        g = out[si + step];
        bl = out[si + 2 * step];
      } else if (color === 4) {
        r = g = bl = out[si];
      } else if (color === 6) {
        r = out[si];
        g = out[si + step];
        bl = out[si + 2 * step];
      } else {
        const idx = out[si];
        r = plte[idx * 3];
        g = plte[idx * 3 + 1];
        bl = plte[idx * 3 + 2];
      }
      rgb[di] = r;
      rgb[di + 1] = g;
      rgb[di + 2] = bl;
      if (alpha) alpha[y * w + x] = useAlpha ? out[si + (channels - 1) * step] : 255;
    }
  }
  return { w, h, rgb, alpha };
}

function jpegSize(buf) {
  let p = 2;
  while (p + 9 < buf.length) {
    if (buf[p] !== 0xff) {
      p++;
      continue;
    }
    const marker = buf[p + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      p += 2;
      continue;
    }
    const len = buf.readUInt16BE(p + 2);
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      return { h: buf.readUInt16BE(p + 5), w: buf.readUInt16BE(p + 7) };
    }
    p += 2 + len;
  }
  throw new Error('cannot read JPEG size');
}

module.exports = { decodePng, jpegSize };
