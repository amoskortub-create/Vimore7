#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve(process.cwd(), 'artifacts/vimore/public/gifts');
fs.mkdirSync(OUT_DIR, { recursive: true });

const W = 320;
const H = 320;

// ─── Minimal zero-dependency GIF89a animated encoder with alpha transparency ───
function lzwEncode(indices, minCodeSize = 8) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const bytes = [];
  let bitBuf = 0;
  let bitCount = 0;

  const writeBits = (code, size) => {
    bitBuf |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let dict = new Map();

  const reset = () => {
    dict = new Map();
    for (let i = 0; i < clearCode; i++) dict.set(String(i), i);
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  reset();
  writeBits(clearCode, codeSize);

  let prefix = String(indices[0]);
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const combo = `${prefix},${k}`;
    if (dict.has(combo)) {
      prefix = combo;
    } else {
      writeBits(dict.get(prefix), codeSize);
      if (nextCode < 4096) {
        dict.set(combo, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++;
      } else {
        writeBits(clearCode, codeSize);
        reset();
      }
      prefix = String(k);
    }
  }
  writeBits(dict.get(prefix), codeSize);
  writeBits(eoiCode, codeSize);
  if (bitCount > 0) bytes.push(bitBuf & 0xff);
  return Buffer.from(bytes);
}

function writeSubBlocks(chunks, data) {
  for (let i = 0; i < data.length; i += 255) {
    const slice = data.subarray(i, Math.min(i + 255, data.length));
    chunks.push(Buffer.from([slice.length]), slice);
  }
  chunks.push(Buffer.from([0x00]));
}

// Quantize frames via median-cut into 255 colors + index 0 = transparent
function encodeAnimatedGif(frames, delayCs = 6) {
  const colorMap = new Map();
  for (const rgba of frames) {
    for (let p = 0; p < rgba.length; p += 4) {
      if (rgba[p + 3] < 96) continue;
      const qr = rgba[p] >> 3;
      const qg = rgba[p + 1] >> 3;
      const qb = rgba[p + 2] >> 3;
      const key = (qr << 10) | (qg << 5) | qb;
      const entry = colorMap.get(key);
      if (entry) entry.count++;
      else colorMap.set(key, { r: (qr << 3) + 4, g: (qg << 3) + 4, b: (qb << 3) + 4, count: 1 });
    }
  }

  let boxes = [Array.from(colorMap.values())];
  if (boxes[0].length === 0) {
    boxes = [[{ r: 255, g: 255, b: 255, count: 1 }]];
  }
  while (boxes.length < 255) {
    boxes.sort((a, b) => b.length - a.length);
    const largest = boxes[0];
    if (largest.length <= 1) break;
    let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
    for (const c of largest) {
      if (c.r < minR) minR = c.r; if (c.r > maxR) maxR = c.r;
      if (c.g < minG) minG = c.g; if (c.g > maxG) maxG = c.g;
      if (c.b < minB) minB = c.b; if (c.b > maxB) maxB = c.b;
    }
    const spanR = maxR - minR, spanG = maxG - minG, spanB = maxB - minB;
    const key = spanR >= spanG && spanR >= spanB ? 'r' : spanG >= spanB ? 'g' : 'b';
    largest.sort((a, b) => a[key] - b[key]);
    const mid = largest.length >> 1;
    boxes.shift();
    boxes.push(largest.slice(0, mid), largest.slice(mid));
  }

  const palette = [[0, 0, 0]];
  for (const box of boxes) {
    if (palette.length >= 256) break;
    let sr = 0, sg = 0, sb = 0, w = 0;
    for (const c of box) {
      sr += c.r * c.count;
      sg += c.g * c.count;
      sb += c.b * c.count;
      w += c.count;
    }
    palette.push([Math.round(sr / w), Math.round(sg / w), Math.round(sb / w)]);
  }
  while (palette.length < 256) palette.push([0, 0, 0]);

  const gct = Buffer.alloc(256 * 3);
  for (let i = 0; i < 256; i++) {
    gct[i * 3] = palette[i][0];
    gct[i * 3 + 1] = palette[i][1];
    gct[i * 3 + 2] = palette[i][2];
  }

  const lut = new Uint8Array(32 * 32 * 32);
  for (let r = 0; r < 32; r++) {
    const cr = (r << 3) + 4;
    for (let g = 0; g < 32; g++) {
      const cg = (g << 3) + 4;
      for (let b = 0; b < 32; b++) {
        const cb = (b << 3) + 4;
        let best = 1;
        let bestDist = Infinity;
        for (let i = 1; i < palette.length; i++) {
          const dr = cr - palette[i][0];
          const dg = cg - palette[i][1];
          const db = cb - palette[i][2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bestDist) {
            bestDist = d;
            best = i;
          }
        }
        lut[(r << 10) | (g << 5) | b] = best;
      }
    }
  }

  const chunks = [];
  chunks.push(Buffer.from('GIF89a', 'ascii'));
  const lsd = Buffer.alloc(7);
  lsd.writeUInt16LE(W, 0);
  lsd.writeUInt16LE(H, 2);
  lsd[4] = 0xf7; // Global Color Table, 8-bit resolution, 256 entries
  lsd[5] = 0;    // Background index 0 (transparent)
  lsd[6] = 0;
  chunks.push(lsd, gct);

  // NETSCAPE2.0 infinite loop
  chunks.push(Buffer.from([
    0x21, 0xff, 0x0b,
    0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
    0x03, 0x01, 0x00, 0x00, 0x00,
  ]));

  const indices = new Uint8Array(W * H);
  for (const rgba of frames) {
    for (let i = 0, p = 0; i < indices.length; i++, p += 4) {
      if (rgba[p + 3] < 96) {
        indices[i] = 0;
      } else {
        const key = ((rgba[p] >> 3) << 10) | ((rgba[p + 1] >> 3) << 5) | (rgba[p + 2] >> 3);
        indices[i] = lut[key];
      }
    }

    // Graphic Control Extension: disposal = 2 (restore to transparent), transparent index = 0
    const gce = Buffer.alloc(8);
    gce[0] = 0x21; gce[1] = 0xf9; gce[2] = 0x04;
    gce[3] = 0x09; // disposal=2, transparent=1
    gce.writeUInt16LE(delayCs, 4);
    gce[6] = 0x00;
    gce[7] = 0x00;
    chunks.push(gce);

    const imgDesc = Buffer.alloc(10);
    imgDesc[0] = 0x2c;
    imgDesc.writeUInt16LE(0, 1);
    imgDesc.writeUInt16LE(0, 3);
    imgDesc.writeUInt16LE(W, 5);
    imgDesc.writeUInt16LE(H, 7);
    imgDesc[9] = 0x00;
    chunks.push(imgDesc);

    chunks.push(Buffer.from([0x08])); // LZW min code size = 8
    writeSubBlocks(chunks, lzwEncode(indices, 8));
  }

  chunks.push(Buffer.from([0x3b]));
  return Buffer.concat(chunks);
}

// ─── Canvas helpers (pure RGBA buffer) ───
function createCanvas() {
  return new Uint8ClampedArray(W * H * 4);
}

function blendPixel(buf, x, y, r, g, b, a = 255) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= W || iy < 0 || iy >= H || a <= 0) return;
  const idx = (iy * W + ix) * 4;
  const sa = a / 255;
  const da = buf[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * sa + buf[idx] * da * (1 - sa)) / outA);
  buf[idx + 1] = Math.round((g * sa + buf[idx + 1] * da * (1 - sa)) / outA);
  buf[idx + 2] = Math.round((b * sa + buf[idx + 2] * da * (1 - sa)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function fillCircle(buf, cx, cy, rad, r, g, b, a = 255) {
  const x0 = Math.max(0, Math.floor(cx - rad - 1));
  const x1 = Math.min(W - 1, Math.ceil(cx + rad + 1));
  const y0 = Math.max(0, Math.floor(cy - rad - 1));
  const y1 = Math.min(H - 1, Math.ceil(cy + rad + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= rad) {
        const edge = Math.min(1, Math.max(0, rad - d + 0.7));
        blendPixel(buf, x, y, r, g, b, Math.round(a * edge));
      }
    }
  }
}

function fillEllipse(buf, cx, cy, rx, ry, r, g, b, a = 255, rot = 0) {
  const bound = Math.max(rx, ry) + 2;
  const x0 = Math.max(0, Math.floor(cx - bound));
  const x1 = Math.min(W - 1, Math.ceil(cx + bound));
  const y0 = Math.max(0, Math.floor(cy - bound));
  const y1 = Math.min(H - 1, Math.ceil(cy + bound));
  const cos = Math.cos(rot), sin = Math.sin(rot);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy;
      const u = dx * cos + dy * sin;
      const v = -dx * sin + dy * cos;
      const val = (u * u) / (rx * rx) + (v * v) / (ry * ry);
      if (val <= 1.0) {
        const edge = Math.min(1, Math.max(0, (1 - Math.sqrt(val)) * Math.min(rx, ry) + 0.7));
        blendPixel(buf, x, y, r, g, b, Math.round(a * edge));
      }
    }
  }
}

function fillRoundRect(buf, x, y, w, h, rad, r, g, b, a = 255) {
  const x0 = Math.max(0, Math.floor(x));
  const x1 = Math.min(W - 1, Math.ceil(x + w));
  const y0 = Math.max(0, Math.floor(y));
  const y1 = Math.min(H - 1, Math.ceil(y + h));
  const hw = w / 2, hh = h / 2, cx = x + hw, cy = y + hh;
  const cr = Math.min(rad, hw, hh);
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const qx = Math.abs(px - cx) - (hw - cr);
      const qy = Math.abs(py - cy) - (hh - cr);
      const dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - cr;
      if (dist <= 0.6) {
        const edge = Math.min(1, Math.max(0, 0.7 - dist));
        blendPixel(buf, px, py, r, g, b, Math.round(a * edge));
      }
    }
  }
}

function fillPolygon(buf, pts, r, g, b, a = 255) {
  let minX = W, maxX = 0, minY = H, maxY = 0;
  for (const [px, py] of pts) {
    if (px < minX) minX = px; if (px > maxX) maxX = px;
    if (py < minY) minY = py; if (py > maxY) maxY = py;
  }
  const x0 = Math.max(0, Math.floor(minX));
  const x1 = Math.min(W - 1, Math.ceil(maxX));
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(H - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const xi = pts[i][0], yi = pts[i][1];
        const xj = pts[j][0], yj = pts[j][1];
        const intersect = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-6) + xi;
        if (intersect) inside = !inside;
      }
      if (inside) blendPixel(buf, x, y, r, g, b, a);
    }
  }
}

function drawLine(buf, x1, y1, x2, y2, thickness, r, g, b, a = 255) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    fillCircle(buf, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, thickness / 2, r, g, b, a);
  }
}

function drawSparkle(buf, cx, cy, size, r, g, b, a = 255) {
  const s = size;
  const w = Math.max(2, s * 0.25);
  fillPolygon(buf, [[cx, cy - s], [cx + w, cy - w], [cx + s, cy], [cx + w, cy + w], [cx, cy + s], [cx - w, cy + w], [cx - s, cy], [cx - w, cy - w]], r, g, b, a);
}

function drawHeartShape(buf, cx, cy, scale, cMain, cHi = [255, 210, 225]) {
  const rad = Math.round(78 * scale);
  const x0 = Math.max(0, cx - rad);
  const x1 = Math.min(W - 1, cx + rad);
  const y0 = Math.max(0, cy - rad);
  const y1 = Math.min(H - 1, cy + rad);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const nx = (x - cx) / (58 * scale);
      const ny = -(y - (cy + 6 * scale)) / (58 * scale);
      const val = Math.pow(nx * nx + ny * ny - 1, 3) - nx * nx * ny * ny * ny;
      if (val <= 0.04) {
        const edge = Math.min(1, Math.max(0, (0.04 - val) * 14));
        const hi = nx < -0.1 && ny > 0.1 ? Math.max(0, 1 - Math.hypot(nx + 0.35, ny - 0.35) * 1.9) : 0;
        const r = Math.round(cMain[0] * (1 - hi * 0.65) + cHi[0] * (hi * 0.65));
        const g = Math.round(cMain[1] * (1 - hi * 0.65) + cHi[1] * (hi * 0.65));
        const b = Math.round(cMain[2] * (1 - hi * 0.65) + cHi[2] * (hi * 0.65));
        blendPixel(buf, x, y, r, g, b, Math.round(255 * edge));
      }
    }
  }
}

function drawStarPolygon(buf, cx, cy, outerR, innerR, rot, r, g, b, a = 255) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? outerR : innerR;
    const ang = rot + (i * Math.PI) / 5 - Math.PI / 2;
    pts.push([cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad]);
  }
  fillPolygon(buf, pts, r, g, b, a);
}

const F = 14;
const P = (i) => (i / F) * Math.PI * 2;

const GIF_SPECS = [
  // 1. Like Heart: heart beats big-small-big, with small sparkles
  ['like_heart', (f) => {
    const b = createCanvas();
    const s = 1.0 + 0.16 * Math.sin(P(f) * 2);
    drawHeartShape(b, 160, 164, s * 1.12, [244, 48, 86], [255, 200, 215]);
    for (let i = 0; i < 6; i++) {
      const ang = P(f) + (i * Math.PI) / 3;
      const dist = 94 + 14 * Math.sin(P(f) * 2 + i);
      drawSparkle(b, 160 + Math.cos(ang) * dist, 158 + Math.sin(ang) * dist, 11 + 4 * Math.sin(P(f) + i), 255, 230, 120);
    }
    return b;
  }],
  // 2. Love Heart: pink heart beats + tiny hearts float up around it
  ['love_heart', (f) => {
    const b = createCanvas();
    const s = 1.0 + 0.14 * Math.sin(P(f) * 2);
    drawHeartShape(b, 160, 174, s * 1.06, [255, 76, 156], [255, 215, 235]);
    for (let i = 0; i < 4; i++) {
      const t = ((f / F) + i * 0.25) % 1;
      const hx = 92 + i * 44 + Math.sin(t * Math.PI * 2) * 14;
      const hy = 235 - t * 185;
      drawHeartShape(b, hx, hy, 0.25, [255, 110, 185], [255, 230, 245]);
    }
    return b;
  }],
  // 3. Fire: flame flickers, grows, with sparks flying up
  ['fire', (f) => {
    const b = createCanvas();
    const sway = Math.sin(P(f) * 2) * 10;
    const h = 1 + 0.1 * Math.sin(P(f) * 2);
    fillPolygon(b, [
      [160 + sway, 46 - 14 * (h - 1)],
      [212 + sway * 0.4, 124],
      [226, 205],
      [196, 258],
      [160, 270],
      [124, 258],
      [94, 205],
      [108 + sway * 0.4, 124],
    ], 255, 92, 16);
    fillPolygon(b, [
      [160 - sway * 0.5, 96],
      [196, 166],
      [194, 232],
      [160, 256],
      [126, 232],
      [124, 166],
    ], 255, 184, 28);
    fillEllipse(b, 160, 224, 26, 36, 255, 244, 140);
    for (let i = 0; i < 5; i++) {
      const t = ((f / F) + i * 0.2) % 1;
      fillCircle(b, 118 + i * 21 + Math.sin(t * 6) * 8, 130 - t * 95, 5 * (1 - t) + 2, 255, 220, 80, Math.round(255 * (1 - t)));
    }
    return b;
  }],
  // 4. Crown: gold crown spins slow, sparkles fall
  ['crown', (f) => {
    const b = createCanvas();
    const wScale = 0.65 + 0.35 * Math.cos(P(f));
    const dx = (x) => 160 + (x - 160) * wScale;
    fillPolygon(b, [
      [dx(72), 214], [dx(60), 110], [dx(115), 160], [160, 84],
      [dx(205), 160], [dx(260), 110], [dx(248), 214],
    ], 250, 196, 28);
    fillRoundRect(b, 160 - 92 * wScale, 208, 184 * wScale, 30, 8, 224, 158, 12);
    fillCircle(b, dx(60), 108, 10, 255, 236, 120);
    fillCircle(b, 160, 82, 13, 255, 240, 140);
    fillCircle(b, dx(260), 108, 10, 255, 236, 120);
    fillCircle(b, 160, 184, 11, 239, 68, 68);
    fillCircle(b, dx(115), 188, 9, 56, 189, 248);
    fillCircle(b, dx(205), 188, 9, 56, 189, 248);
    for (let i = 0; i < 5; i++) {
      const t = ((f / F) + i * 0.2) % 1;
      drawSparkle(b, 70 + i * 45, 50 + t * 210, 9, 255, 245, 160, Math.round(255 * (1 - Math.abs(t - 0.5) * 1.5)));
    }
    return b;
  }],
  // 5. Money Bag: bag bounces, gold coins pop out and fall back
  ['money_bag', (f) => {
    const b = createCanvas();
    const bounce = Math.abs(Math.sin(P(f) * 2)) * 18;
    const cy = 195 - bounce;
    fillEllipse(b, 160, cy, 68, 60, 217, 152, 62);
    fillEllipse(b, 160, cy - 12, 54, 42, 234, 173, 82);
    fillPolygon(b, [[122, cy - 52], [198, cy - 52], [182, cy - 86], [138, cy - 86]], 217, 152, 62);
    fillRoundRect(b, 124, cy - 58, 72, 12, 6, 180, 60, 40);
    fillCircle(b, 160, cy + 4, 24, 250, 204, 21);
    for (let i = 0; i < 4; i++) {
      const arc = Math.sin(((f / F + i * 0.25) % 1) * Math.PI);
      const cx = 110 + i * 33;
      const ccy = 100 - arc * 58;
      fillCircle(b, cx, ccy, 14, 250, 204, 21);
      fillCircle(b, cx, ccy, 9, 254, 240, 138);
    }
    return b;
  }],
  // 6. Gift Box: box shakes, lid opens, light + stars burst out
  ['gift_box', (f) => {
    const b = createCanvas();
    const shake = Math.sin(P(f) * 4) * 5;
    const open = Math.max(0, Math.sin(P(f))) * 26;
    fillRoundRect(b, 84 + shake, 144, 152, 118, 16, 236, 72, 153);
    fillRoundRect(b, 146 + shake, 144, 28, 118, 4, 250, 204, 21);
    fillRoundRect(b, 74 + shake, 114 - open, 172, 34, 10, 244, 114, 182);
    fillRoundRect(b, 146 + shake, 114 - open, 28, 34, 4, 250, 204, 21);
    fillEllipse(b, 142 + shake, 106 - open, 22, 12, 250, 204, 21, 255, -0.4);
    fillEllipse(b, 178 + shake, 106 - open, 22, 12, 250, 204, 21, 255, 0.4);
    for (let i = 0; i < 5; i++) {
      const ang = -Math.PI * 0.85 + i * 0.42;
      const dist = 44 + ((f * 9 + i * 18) % 68);
      drawStarPolygon(b, 160 + Math.cos(ang) * dist, 120 + Math.sin(ang) * dist, 11, 5, P(f), 255, 235, 110);
    }
    return b;
  }],
  // 7. Trophy: trophy spins, gold shine sweeps across
  ['trophy', (f) => {
    const b = createCanvas();
    const spin = 0.65 + 0.35 * Math.cos(P(f));
    fillEllipse(b, 160, 126, 60 * spin, 62, 245, 180, 18);
    fillRoundRect(b, 160 - 60 * spin, 68, 120 * spin, 62, 10, 250, 204, 21);
    fillRoundRect(b, 146, 174, 28, 52, 6, 217, 148, 10);
    fillRoundRect(b, 104, 222, 112, 28, 10, 180, 110, 10);
    fillCircle(b, 160 - 68 * spin, 118, 18, 250, 204, 21);
    fillCircle(b, 160 + 68 * spin, 118, 18, 250, 204, 21);
    const sx = 110 + ((f / F) * 100);
    drawLine(b, sx, 74, sx - 18, 168, 12, 255, 250, 200, 185);
    return b;
  }],
  // 8. Rocket: rocket shakes, fire flames, flies up a little and comes back
  ['rocket', (f) => {
    const b = createCanvas();
    const lift = Math.sin(P(f)) * 24;
    const shake = Math.sin(P(f) * 6) * 3;
    const cx = 160 + shake, cy = 152 - lift;
    // Flame
    const fl = 28 + 16 * Math.sin(P(f) * 4);
    fillPolygon(b, [[cx - 18, cy + 56], [cx + 18, cy + 56], [cx, cy + 56 + fl]], 255, 110, 20);
    fillPolygon(b, [[cx - 10, cy + 56], [cx + 10, cy + 56], [cx, cy + 56 + fl * 0.65]], 255, 220, 70);
    // Fins
    fillPolygon(b, [[cx - 32, cy + 28], [cx - 58, cy + 66], [cx - 22, cy + 56]], 239, 68, 68);
    fillPolygon(b, [[cx + 32, cy + 28], [cx + 58, cy + 66], [cx + 22, cy + 56]], 239, 68, 68);
    // Body
    fillEllipse(b, cx, cy, 34, 72, 241, 245, 249);
    fillPolygon(b, [[cx - 26, cy - 42], [cx + 26, cy - 42], [cx, cy - 88]], 239, 68, 68);
    fillCircle(b, cx, cy - 10, 18, 56, 189, 248);
    fillCircle(b, cx - 4, cy - 14, 7, 224, 242, 254);
    return b;
  }],
  // 9. MoMo Phone: phone shakes, money notes fly out
  ['momo_phone', (f) => {
    const b = createCanvas();
    const shake = Math.sin(P(f) * 4) * 7;
    fillRoundRect(b, 108 + shake, 74, 104, 178, 22, 30, 41, 59);
    fillRoundRect(b, 116 + shake, 90, 88, 144, 14, 250, 204, 21);
    fillCircle(b, 160 + shake, 162, 26, 15, 23, 42);
    for (let i = 0; i < 4; i++) {
      const t = ((f / F) + i * 0.25) % 1;
      const nx = 160 + (i % 2 === 0 ? -1 : 1) * (45 + t * 65);
      const ny = 140 - t * 88;
      fillRoundRect(b, nx - 18, ny - 10, 36, 20, 4, 34, 197, 94, Math.round(255 * (1 - t * 0.5)));
      fillCircle(b, nx, ny, 5, 187, 247, 208);
    }
    return b;
  }],
  // 10. Credits Coins: coins spin, stack up, gold shine
  ['credits_coins', (f) => {
    const b = createCanvas();
    const spin = 0.35 + 0.65 * Math.abs(Math.cos(P(f)));
    for (let i = 0; i < 4; i++) {
      const y = 224 - i * 32 - Math.abs(Math.sin(P(f) + i * 0.6)) * 10;
      fillEllipse(b, 160, y, 52 * spin, 20, 234, 179, 8);
      fillEllipse(b, 160, y - 4, 46 * spin, 16, 254, 240, 138);
    }
    drawSparkle(b, 106, 98 + Math.sin(P(f)) * 8, 14, 255, 250, 170);
    drawSparkle(b, 216, 118 - Math.sin(P(f)) * 8, 12, 255, 250, 170);
    return b;
  }],
  // 11. Diamond: diamond spins, rainbow shine
  ['diamond', (f) => {
    const b = createCanvas();
    const spin = 0.55 + 0.45 * Math.cos(P(f));
    const dx = (x) => 160 + (x - 160) * spin;
    const hueShift = Math.sin(P(f));
    const r = Math.round(80 + 90 * (0.5 + 0.5 * hueShift));
    const g = Math.round(190 + 55 * Math.cos(P(f)));
    const bl = 255;
    fillPolygon(b, [[dx(92), 92], [dx(228), 92], [dx(264), 142], [160, 258], [dx(56), 142]], r, g, bl);
    fillPolygon(b, [[dx(126), 92], [dx(194), 92], [dx(204), 142], [160, 258], [dx(116), 142]], 186, 230, 255);
    drawSparkle(b, 92, 74, 15, 255, 255, 255);
    drawSparkle(b, 232, 180, 13, 255, 240, 180);
    return b;
  }],
  // 12. Star: star twinkles, spins, sparkles
  ['star', (f) => {
    const b = createCanvas();
    const s = 1 + 0.14 * Math.sin(P(f) * 2);
    drawStarPolygon(b, 160, 160, 96 * s, 44 * s, P(f) * 0.5, 250, 204, 21);
    drawStarPolygon(b, 160, 160, 58 * s, 26 * s, P(f) * 0.5, 254, 249, 195);
    for (let i = 0; i < 4; i++) {
      const ang = P(f) + (i * Math.PI) / 2;
      drawSparkle(b, 160 + Math.cos(ang) * 108, 160 + Math.sin(ang) * 108, 12, 255, 245, 160);
    }
    return b;
  }],
  // 13. Rose Flower: rose sways, petals fall
  ['rose_flower', (f) => {
    const b = createCanvas();
    const sway = Math.sin(P(f)) * 12;
    drawLine(b, 160, 268, 160 + sway * 0.6, 154, 10, 34, 197, 94);
    fillEllipse(b, 134, 208, 24, 11, 34, 197, 94, 255, -0.5);
    fillEllipse(b, 186, 196, 24, 11, 22, 163, 74, 255, 0.5);
    fillCircle(b, 160 + sway, 122, 48, 225, 29, 72);
    fillCircle(b, 148 + sway, 116, 32, 244, 63, 94);
    fillCircle(b, 170 + sway, 120, 28, 251, 113, 133);
    for (let i = 0; i < 3; i++) {
      const t = ((f / F) + i * 0.33) % 1;
      fillEllipse(b, 110 + i * 48 + Math.sin(t * 6) * 10, 135 + t * 130, 10, 6, 244, 63, 94, Math.round(255 * (1 - t * 0.4)), t * 4);
    }
    return b;
  }],
  // 14. Cake: candles flicker, sprinkles fall
  ['cake', (f) => {
    const b = createCanvas();
    const bob = Math.sin(P(f) * 2) * 5;
    fillRoundRect(b, 76, 178 + bob, 168, 76, 16, 251, 146, 180);
    fillRoundRect(b, 92, 136 + bob, 136, 48, 14, 254, 226, 236);
    for (let i = 0; i < 3; i++) {
      const cx = 122 + i * 38;
      fillRoundRect(b, cx - 5, 98 + bob, 10, 38, 3, 56, 189, 248);
      const fl = 9 + 4 * Math.sin(P(f) * 3 + i);
      fillEllipse(b, cx + Math.sin(P(f) * 4 + i) * 2, 86 + bob, 6, fl, 250, 204, 21);
    }
    for (let i = 0; i < 6; i++) {
      const t = ((f / F) + i * 0.17) % 1;
      fillCircle(b, 85 + i * 30, 56 + t * 185, 5, i % 2 ? 244 : 56, i % 3 ? 114 : 220, 210);
    }
    return b;
  }],
  // 15. Car: car bounces, lights flash
  ['car', (f) => {
    const b = createCanvas();
    const bounce = Math.abs(Math.sin(P(f) * 2)) * 10;
    const cy = 178 - bounce;
    fillPolygon(b, [[96, cy - 10], [128, cy - 52], [202, cy - 52], [234, cy - 10]], 56, 189, 248);
    fillRoundRect(b, 64, cy - 14, 192, 54, 18, 239, 68, 68);
    fillRoundRect(b, 114, cy - 42, 92, 28, 8, 186, 230, 253);
    fillCircle(b, 108, cy + 40, 24, 30, 41, 59);
    fillCircle(b, 108, cy + 40, 12, 203, 213, 225);
    fillCircle(b, 212, cy + 40, 24, 30, 41, 59);
    fillCircle(b, 212, cy + 40, 12, 203, 213, 225);
    const glow = Math.sin(P(f) * 2) > 0 ? 255 : 130;
    fillCircle(b, 248, cy + 10, 12, 255, 240, 90, glow);
    fillCircle(b, 72, cy + 10, 10, 255, 100, 100, glow);
    return b;
  }],
  // 16. House: house bounces, heart on roof beats
  ['house', (f) => {
    const b = createCanvas();
    const bounce = Math.abs(Math.sin(P(f) * 2)) * 10;
    const cy = 186 - bounce;
    fillRoundRect(b, 86, cy - 16, 148, 104, 10, 254, 243, 199);
    fillPolygon(b, [[66, cy - 12], [160, cy - 86], [254, cy - 12]], 239, 68, 68);
    fillRoundRect(b, 142, cy + 28, 36, 60, 6, 180, 83, 9);
    const hs = 0.34 + 0.1 * Math.sin(P(f) * 2);
    drawHeartShape(b, 160, cy - 102, hs, [244, 63, 94], [255, 210, 225]);
    return b;
  }],
  // 17. Lion: lion roars, mane shakes
  ['lion', (f) => {
    const b = createCanvas();
    const shake = Math.sin(P(f) * 4) * 6;
    const roar = 1 + 0.1 * Math.sin(P(f) * 2);
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI) / 6 + shake * 0.015;
      fillCircle(b, 160 + Math.cos(ang) * 76 * roar, 160 + Math.sin(ang) * 76 * roar, 34, 180, 83, 9);
    }
    fillCircle(b, 160 + shake * 0.4, 160, 62, 245, 158, 11);
    fillCircle(b, 138 + shake * 0.4, 145, 8, 30, 41, 59);
    fillCircle(b, 182 + shake * 0.4, 145, 8, 30, 41, 59);
    fillPolygon(b, [[150, 166], [170, 166], [160, 178]], 120, 53, 15);
    fillEllipse(b, 160 + shake * 0.4, 196, 18 * roar, 14 * roar, 220, 38, 38);
    return b;
  }],
  // 18. Eagle: eagle flaps wings, flies in circle
  ['eagle', (f) => {
    const b = createCanvas();
    const cx = 160 + Math.cos(P(f)) * 28;
    const cy = 156 + Math.sin(P(f)) * 22;
    const flap = Math.sin(P(f) * 2) * 34;
    fillPolygon(b, [[cx, cy], [cx - 92, cy - 34 + flap], [cx - 64, cy + 16]], 120, 53, 15);
    fillPolygon(b, [[cx, cy], [cx + 92, cy - 34 + flap], [cx + 64, cy + 16]], 120, 53, 15);
    fillEllipse(b, cx, cy + 6, 24, 34, 146, 64, 14);
    fillCircle(b, cx, cy - 28, 18, 248, 250, 252);
    fillPolygon(b, [[cx + 12, cy - 32], [cx + 30, cy - 24], [cx + 12, cy - 18]], 250, 204, 21);
    return b;
  }],
  // Extra 14 themed Gift GIFs covering all 50 items
  ['flower_bloom', (f) => {
    const b = createCanvas();
    const s = 1 + 0.1 * Math.sin(P(f) * 2);
    drawLine(b, 160, 260, 160, 160, 9, 34, 197, 94);
    for (let i = 0; i < 6; i++) {
      const ang = P(f) * 0.3 + (i * Math.PI) / 3;
      fillCircle(b, 160 + Math.cos(ang) * 38 * s, 128 + Math.sin(ang) * 38 * s, 26, 244, 114, 182);
    }
    fillCircle(b, 160, 128, 22, 250, 204, 21);
    return b;
  }],
  ['love_letter', (f) => {
    const b = createCanvas();
    const dy = Math.sin(P(f)) * 12;
    fillRoundRect(b, 76, 108 + dy, 168, 114, 14, 248, 250, 252);
    drawLine(b, 82, 116 + dy, 160, 174 + dy, 6, 226, 232, 240);
    drawLine(b, 238, 116 + dy, 160, 174 + dy, 6, 226, 232, 240);
    drawHeartShape(b, 160, 164 + dy, 0.38 + 0.06 * Math.sin(P(f) * 2), [244, 63, 94]);
    return b;
  }],
  ['basket_support', (f) => {
    const b = createCanvas();
    const dy = Math.sin(P(f) * 2) * 10;
    fillEllipse(b, 160, 184 + dy, 74, 46, 217, 119, 6);
    fillRoundRect(b, 86, 152 + dy, 148, 36, 10, 245, 158, 11);
    fillCircle(b, 128, 142 + dy, 22, 239, 68, 68);
    fillCircle(b, 164, 134 + dy, 24, 250, 204, 21);
    fillCircle(b, 196, 144 + dy, 20, 34, 197, 94);
    return b;
  }],
  ['hands_heart', (f) => {
    const b = createCanvas();
    const pulse = 1 + 0.14 * Math.sin(P(f) * 2);
    drawHeartShape(b, 160, 140, 0.78 * pulse, [244, 63, 94]);
    fillEllipse(b, 108, 212, 34, 16, 251, 191, 36, 255, -0.4);
    fillEllipse(b, 212, 212, 34, 16, 251, 191, 36, 255, 0.4);
    return b;
  }],
  ['bolt_energy', (f) => {
    const b = createCanvas();
    const s = 1 + 0.12 * Math.sin(P(f) * 3);
    fillPolygon(b, [[182, 58], [108, 168], [156, 168], [136, 260], [216, 146], [168, 146]], 250 * Math.min(1, s), 204, 21);
    drawSparkle(b, 92, 96, 14, 56, 189, 248);
    drawSparkle(b, 226, 212, 14, 56, 189, 248);
    return b;
  }],
  ['palm_tree', (f) => {
    const b = createCanvas();
    const sway = Math.sin(P(f)) * 12;
    drawLine(b, 160, 260, 160 + sway, 132, 16, 146, 64, 14);
    for (let i = -2; i <= 2; i++) {
      fillEllipse(b, 160 + sway + i * 26, 118 + Math.abs(i) * 10, 36, 12, 34, 197, 94, 255, i * 0.45);
    }
    return b;
  }],
  ['sun_horizon', (f) => {
    const b = createCanvas();
    const dy = Math.sin(P(f)) * 14;
    fillCircle(b, 160, 152 - dy, 58, 251, 146, 60);
    fillCircle(b, 160, 152 - dy, 40, 250, 204, 21);
    fillRoundRect(b, 64, 196, 192, 40, 12, 56, 189, 248);
    return b;
  }],
  ['feast_bowl', (f) => {
    const b = createCanvas();
    const dy = Math.sin(P(f) * 2) * 6;
    fillEllipse(b, 160, 192 + dy, 78, 48, 239, 68, 68);
    fillEllipse(b, 160, 164 + dy, 74, 24, 250, 204, 21);
    for (let i = 0; i < 3; i++) {
      const t = ((f / F) + i * 0.33) % 1;
      fillCircle(b, 124 + i * 36, 134 - t * 55, 8, 255, 255, 255, Math.round(180 * (1 - t)));
    }
    return b;
  }],
  ['confetti_popper', (f) => {
    const b = createCanvas();
    const s = Math.sin(P(f) * 2) * 8;
    fillPolygon(b, [[82, 238], [166, 174], [126, 134]], 250, 204, 21);
    for (let i = 0; i < 7; i++) {
      const ang = -Math.PI * 0.45 + (i - 3) * 0.25;
      const dist = 48 + ((f * 10 + i * 16) % 85);
      fillCircle(b, 150 + Math.cos(ang) * dist, 150 + Math.sin(ang) * dist + s * 0.3, 8, i % 2 ? 244 : 56, i % 3 ? 114 : 210, 248);
    }
    return b;
  }],
  ['victory_bell', (f) => {
    const b = createCanvas();
    const ang = Math.sin(P(f) * 2) * 16;
    fillPolygon(b, [[160 + ang, 76], [220, 204], [100, 204]], 250, 204, 21);
    fillRoundRect(b, 92, 194, 136, 22, 10, 234, 179, 8);
    fillCircle(b, 160 - ang, 224, 14, 217, 119, 6);
    return b;
  }],
  ['music_notes', (f) => {
    const b = createCanvas();
    const dy1 = Math.sin(P(f)) * 16;
    const dy2 = Math.cos(P(f)) * 16;
    fillCircle(b, 114, 208 + dy1, 22, 168, 85, 247);
    drawLine(b, 130, 208 + dy1, 130, 102 + dy1, 11, 168, 85, 247);
    fillCircle(b, 202, 190 + dy2, 22, 236, 72, 153);
    drawLine(b, 218, 190 + dy2, 218, 88 + dy2, 11, 236, 72, 153);
    drawLine(b, 130, 102 + dy1, 218, 88 + dy2, 14, 56, 189, 248);
    return b;
  }],
  ['microphone_live', (f) => {
    const b = createCanvas();
    const s = 1 + 0.08 * Math.sin(P(f) * 2);
    fillEllipse(b, 160, 126, 36 * s, 52 * s, 203, 213, 225);
    fillRoundRect(b, 146, 184, 28, 68, 10, 51, 65, 85);
    drawSparkle(b, 94, 114, 12, 34, 211, 238);
    drawSparkle(b, 226, 114, 12, 244, 63, 94);
    return b;
  }],
  ['airplane_sky', (f) => {
    const b = createCanvas();
    const dx = Math.sin(P(f)) * 26;
    const dy = Math.cos(P(f)) * 14;
    const cx = 160 + dx, cy = 160 + dy;
    fillEllipse(b, cx, cy, 78, 18, 248, 250, 252);
    fillPolygon(b, [[cx - 10, cy], [cx - 42, cy - 58], [cx + 12, cy - 6]], 56, 189, 248);
    fillPolygon(b, [[cx - 10, cy], [cx - 42, cy + 58], [cx + 12, cy + 6]], 56, 189, 248);
    return b;
  }],
  ['globe_glow', (f) => {
    const b = createCanvas();
    const shift = Math.sin(P(f)) * 22;
    fillCircle(b, 160, 160, 76, 37, 99, 235);
    fillEllipse(b, 150 + shift, 146, 34, 42, 34, 197, 94);
    fillEllipse(b, 195 + shift * 0.6, 178, 22, 26, 34, 197, 94);
    drawSparkle(b, 86, 86, 12, 255, 255, 255);
    return b;
  }],
];

for (const [name, renderFrame] of GIF_SPECS) {
  const frames = [];
  for (let f = 0; f < F; f++) frames.push(renderFrame(f));
  const buf = encodeAnimatedGif(frames, 7);
  fs.writeFileSync(path.join(OUT_DIR, `${name}.gif`), buf);
}

console.log(`Generated ${GIF_SPECS.length} 320x320 transparent animated Gift GIFs in ${OUT_DIR}`);
