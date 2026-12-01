import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const outDir = path.resolve(process.cwd(), 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

// Precompute CRC32 table
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type 0
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Draws a crisp charcoal + crimson BJJ belt emblem onto an RGBA buffer.
 */
function renderEmblemPng(size, maskable = false) {
  const buf = Buffer.alloc(size * size * 4);
  const scale = size / 512;

  const setPixel = (x, y, r, g, b, a = 255) => {
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const idx = (y * size + x) * 4;
    buf[idx] = r;
    buf[idx + 1] = g;
    buf[idx + 2] = b;
    buf[idx + 3] = a;
  };

  // Fill background (#0F172A) with optional rounded corners for non-maskable icons
  const radius = maskable ? 0 : Math.round(96 * scale);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let inside = true;
      if (radius > 0) {
        const cx = x < radius ? radius - x : x >= size - radius ? x - (size - radius - 1) : 0;
        const cy = y < radius ? radius - y : y >= size - radius ? y - (size - radius - 1) : 0;
        if (cx > 0 && cy > 0 && cx * cx + cy * cy > radius * radius) {
          inside = false;
        }
      }
      if (inside) {
        setPixel(x, y, 15, 23, 42, 255); // #0F172A
      } else {
        setPixel(x, y, 0, 0, 0, 0);
      }
    }
  }

  const fillRect = (rx, ry, rw, rh, r, g, b, rad = 0) => {
    const x0 = Math.round(rx * scale);
    const y0 = Math.round(ry * scale);
    const x1 = Math.round((rx + rw) * scale);
    const y1 = Math.round((ry + rh) * scale);
    const rr = Math.round(rad * scale);

    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        if (rr > 0) {
          const lx = x < x0 + rr ? x0 + rr - x : x >= x1 - rr ? x - (x1 - rr - 1) : 0;
          const ly = y < y0 + rr ? y0 + rr - y : y >= y1 - rr ? y - (y1 - rr - 1) : 0;
          if (lx > 0 && ly > 0 && lx * lx + ly * ly > rr * rr) continue;
        }
        setPixel(x, y, r, g, b, 255);
      }
    }
  };

  // Subtle inner tatame border frame (#1E293B)
  const inset = maskable ? 74 : 44;
  const frameSize = 512 - inset * 2;
  const borderThick = 8;
  fillRect(inset, inset, frameSize, borderThick, 30, 41, 59, 4);
  fillRect(inset, inset + frameSize - borderThick, frameSize, borderThick, 30, 41, 59, 4);
  fillRect(inset, inset, borderThick, frameSize, 30, 41, 59, 4);
  fillRect(inset + frameSize - borderThick, inset, borderThick, frameSize, 30, 41, 59, 4);

  // Horizontal BJJ black/white/crimson belt bar across center
  const beltY = 198;
  const beltH = 74;
  const beltX = maskable ? 104 : 76;
  const beltW = 512 - beltX * 2;

  // Belt main body (#F8FAFC crisp gi-white belt with dark seam)
  fillRect(beltX, beltY, beltW, beltH, 248, 250, 252, 10);
  // Subtle stitch lines on belt
  fillRect(beltX + 8, beltY + 12, beltW - 16, 3, 203, 213, 225, 0);
  fillRect(beltX + 8, beltY + beltH - 15, beltW - 16, 3, 203, 213, 225, 0);

  // Crimson tip (ponta) on right side of belt (#C81E1E)
  const tipW = Math.round(beltW * 0.25);
  fillRect(beltX + beltW - tipW, beltY, tipW, beltH, 200, 30, 30, 8);

  // 4 white stripes (graus) inside crimson tip
  const stripeW = 10;
  const stripeGap = 9;
  const stripeStart = beltX + beltW - tipW + 16;
  for (let i = 0; i < 4; i += 1) {
    fillRect(stripeStart + i * (stripeW + stripeGap), beltY + 10, stripeW, beltH - 20, 255, 255, 255, 2);
  }

  // Center belt knot (#1E293B + #FFFFFF highlight)
  const knotW = 72;
  const knotH = 88;
  const knotX = 256 - knotW / 2;
  const knotY = beltY - 7;
  fillRect(knotX, knotY, knotW, knotH, 30, 41, 59, 14);
  fillRect(knotX + 8, knotY + 8, knotW - 16, knotH - 16, 226, 232, 240, 10);

  // Two hanging belt tails below knot
  fillRect(216, beltY + beltH + 10, 36, 86, 248, 250, 252, 6);
  fillRect(260, beltY + beltH + 10, 36, 98, 248, 250, 252, 6);
  // Crimson accent tip on right hanging tail
  fillRect(260, beltY + beltH + 74, 36, 34, 200, 30, 30, 4);

  return encodePng(size, size, buf);
}

const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="96" fill="#0F172A"/>
  <rect x="44" y="44" width="424" height="424" rx="56" fill="none" stroke="#1E293B" stroke-width="8"/>
  <rect x="76" y="198" width="360" height="74" rx="10" fill="#F8FAFC"/>
  <rect x="84" y="210" width="344" height="3" fill="#CBD5E1"/>
  <rect x="84" y="257" width="344" height="3" fill="#CBD5E1"/>
  <rect x="346" y="198" width="90" height="74" rx="8" fill="#C81E1E"/>
  <rect x="360" y="208" width="10" height="54" rx="2" fill="#FFFFFF"/>
  <rect x="378" y="208" width="10" height="54" rx="2" fill="#FFFFFF"/>
  <rect x="396" y="208" width="10" height="54" rx="2" fill="#FFFFFF"/>
  <rect x="414" y="208" width="10" height="54" rx="2" fill="#FFFFFF"/>
  <rect x="216" y="282" width="36" height="86" rx="6" fill="#F8FAFC"/>
  <rect x="260" y="282" width="36" height="98" rx="6" fill="#F8FAFC"/>
  <rect x="260" y="346" width="36" height="34" rx="4" fill="#C81E1E"/>
  <rect x="220" y="191" width="72" height="88" rx="14" fill="#1E293B"/>
  <rect x="228" y="199" width="56" height="72" rx="10" fill="#E2E8F0"/>
</svg>
`;

fs.writeFileSync(path.join(outDir, 'icon.svg'), svgContent, 'utf8');
fs.writeFileSync(path.join(outDir, 'icon-192x192.png'), renderEmblemPng(192, false));
fs.writeFileSync(path.join(outDir, 'icon-512x512.png'), renderEmblemPng(512, false));
fs.writeFileSync(path.join(outDir, 'icon-maskable-512x512.png'), renderEmblemPng(512, true));
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), renderEmblemPng(180, false));

console.log('Generated PWA icons in', outDir);
