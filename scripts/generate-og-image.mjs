import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const WIDTH = 1200;
const HEIGHT = 630;
const buf = Buffer.alloc(WIDTH * HEIGHT * 4);

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return;
  const idx = (y * WIDTH + x) * 4;
  if (a === 255) {
    buf[idx] = r;
    buf[idx + 1] = g;
    buf[idx + 2] = b;
    buf[idx + 3] = 255;
  } else if (a > 0) {
    const alpha = a / 255;
    const inv = 1 - alpha;
    buf[idx] = Math.round(r * alpha + buf[idx] * inv);
    buf[idx + 1] = Math.round(g * alpha + buf[idx + 1] * inv);
    buf[idx + 2] = Math.round(b * alpha + buf[idx + 2] * inv);
    buf[idx + 3] = 255;
  }
}

function fillRect(x0, y0, w, h, r, g, b, a = 255) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      setPixel(x, y, r, g, b, a);
    }
  }
}

function fillRoundedRect(x0, y0, w, h, radius, r, g, b, a = 255) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      let inside = true;
      let dx = 0;
      let dy = 0;
      if (x < x0 + radius && y < y0 + radius) {
        dx = x - (x0 + radius);
        dy = y - (y0 + radius);
        inside = dx * dx + dy * dy <= radius * radius;
      } else if (x >= x0 + w - radius && y < y0 + radius) {
        dx = x - (x0 + w - radius - 1);
        dy = y - (y0 + radius);
        inside = dx * dx + dy * dy <= radius * radius;
      } else if (x < x0 + radius && y >= y0 + h - radius) {
        dx = x - (x0 + radius);
        dy = y - (y0 + h - radius - 1);
        inside = dx * dx + dy * dy <= radius * radius;
      } else if (x >= x0 + w - radius && y >= y0 + h - radius) {
        dx = x - (x0 + w - radius - 1);
        dy = y - (y0 + h - radius - 1);
        inside = dx * dx + dy * dy <= radius * radius;
      }
      if (inside) setPixel(x, y, r, g, b, a);
    }
  }
}

// 5x7 clean bitmap font for ASCII characters
const FONT = {
  'A': ['01110','10001','10001','11111','10001','10001','10001'],
  'B': ['11110','10001','10001','11110','10001','10001','11110'],
  'C': ['01111','10000','10000','10000','10000','10000','01111'],
  'D': ['11110','10001','10001','10001','10001','10001','11110'],
  'E': ['11111','10000','10000','11110','10000','10000','11111'],
  'F': ['11111','10000','10000','11110','10000','10000','10000'],
  'G': ['01111','10000','10000','10011','10001','10001','01111'],
  'H': ['10001','10001','10001','11111','10001','10001','10001'],
  'I': ['11111','00100','00100','00100','00100','00100','11111'],
  'J': ['00111','00010','00010','00010','10010','10010','01100'],
  'K': ['10001','10010','10100','11000','10100','10010','10001'],
  'L': ['10000','10000','10000','10000','10000','10000','11111'],
  'M': ['10001','11011','10101','10101','10001','10001','10001'],
  'N': ['10001','11001','10101','10011','10001','10001','10001'],
  'O': ['01110','10001','10001','10001','10001','10001','01110'],
  'P': ['11110','10001','10001','11110','10000','10000','10000'],
  'Q': ['01110','10001','10001','10001','10101','10010','01101'],
  'R': ['11110','10001','10001','11110','10100','10010','10001'],
  'S': ['01111','10000','10000','01110','00001','00001','11110'],
  'T': ['11111','00100','00100','00100','00100','00100','00100'],
  'U': ['10001','10001','10001','10001','10001','10001','01110'],
  'V': ['10001','10001','10001','10001','10001','01010','00100'],
  'W': ['10001','10001','10001','10101','10101','11011','10001'],
  'X': ['10001','10001','01010','00100','01010','10001','10001'],
  'Y': ['10001','10001','01010','00100','00100','00100','00100'],
  'Z': ['11111','00001','00010','00100','01000','10000','11111'],
  'a': ['00000','00000','01110','00001','01111','10001','01111'],
  'b': ['10000','10000','11110','10001','10001','10001','11110'],
  'c': ['00000','00000','01111','10000','10000','10000','01111'],
  'd': ['00001','00001','01111','10001','10001','10001','01111'],
  'e': ['00000','00000','01110','10001','11111','10000','01111'],
  'f': ['00110','01000','11110','01000','01000','01000','01000'],
  'g': ['00000','01111','10001','10001','01111','00001','01110'],
  'h': ['10000','10000','11110','10001','10001','10001','10001'],
  'i': ['00100','00000','01100','00100','00100','00100','01110'],
  'j': ['00010','00000','00110','00010','00010','10010','01100'],
  'k': ['10000','10000','10010','10100','11000','10100','10010'],
  'l': ['01100','00100','00100','00100','00100','00100','01110'],
  'm': ['00000','00000','11010','10101','10101','10101','10101'],
  'n': ['00000','00000','11110','10001','10001','10001','10001'],
  'o': ['00000','00000','01110','10001','10001','10001','01110'],
  'p': ['00000','11110','10001','10001','11110','10000','10000'],
  'q': ['00000','01111','10001','10001','01111','00001','00001'],
  'r': ['00000','00000','10111','11000','10000','10000','10000'],
  's': ['00000','00000','01111','10000','01110','00001','11110'],
  't': ['01000','01000','11110','01000','01000','01001','00110'],
  'u': ['00000','00000','10001','10001','10001','10001','01111'],
  'v': ['00000','00000','10001','10001','10001','01010','00100'],
  'w': ['00000','00000','10001','10101','10101','10101','01010'],
  'x': ['00000','00000','10001','01010','00100','01010','10001'],
  'y': ['00000','10001','10001','10001','01111','00001','01110'],
  'z': ['00000','00000','11111','00010','00100','01000','11111'],
  '0': ['01110','10001','10011','10101','11001','10001','01110'],
  '1': ['00100','01100','00100','00100','00100','00100','01110'],
  '2': ['01110','10001','00001','00110','01000','10000','11111'],
  '3': ['11110','00001','00001','01110','00001','00001','11110'],
  '4': ['00010','00110','01010','10010','11111','00010','00010'],
  '5': ['11111','10000','11110','00001','00001','10001','01110'],
  '6': ['01110','10000','10000','11110','10001','10001','01110'],
  '7': ['11111','00001','00010','00100','01000','01000','01000'],
  '8': ['01110','10001','10001','01110','10001','10001','01110'],
  '9': ['01110','10001','10001','01111','00001','00001','01110'],
  '-': ['00000','00000','00000','11111','00000','00000','00000'],
  '–': ['00000','00000','00000','11111','00000','00000','00000'],
  '·': ['00000','00000','00110','00110','00000','00000','00000'],
  '.': ['00000','00000','00000','00000','00000','00110','00110'],
  '&': ['01100','10010','10100','01000','10101','10010','01101'],
  '+': ['00000','00100','00100','11111','00100','00100','00000'],
  ' ': ['00000','00000','00000','00000','00000','00000','00000'],
};

function drawText(text, startX, startY, scale, r, g, b) {
  let cursorX = startX;
  for (const ch of text) {
    const glyph = FONT[ch] || FONT[' '];
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy][gx] === '1') {
          fillRect(cursorX + gx * scale, startY + gy * scale, scale, scale, r, g, b);
        }
      }
    }
    cursorX += 6 * scale;
  }
}

// 1. Background #FFF2EC (255, 242, 236)
fillRect(0, 0, WIDTH, HEIGHT, 255, 242, 236);

// 2. Crimson top & bottom accent bars #8A1F31 (138, 31, 49)
fillRect(0, 0, WIDTH, 14, 138, 31, 49);
fillRect(0, HEIGHT - 14, WIDTH, 14, 138, 31, 49);

// 3. Gold badge pill at top left #FFD23F (255, 210, 63)
fillRoundedRect(68, 58, 450, 46, 14, 255, 210, 63);
drawText('CAMBRIDGE EMPOWER A1-C1', 90, 71, 3, 27, 27, 31);

// 4. Main Brand Title "Heinfinity English" in #8A1F31 (138, 31, 49)
drawText('Heinfinity', 68, 138, 9, 138, 31, 49);
drawText('English', 68, 224, 9, 27, 27, 31);

// 5. Subtitle "Live English classes A1-C1 · Free level test"
drawText('Live English classes A1-C1', 68, 326, 4, 138, 31, 49);
drawText('Free 10-minute level test', 68, 372, 4, 27, 27, 31);

// 6. Teacher Hein credential card on bottom-left
fillRoundedRect(68, 444, 620, 120, 22, 138, 31, 49);
drawText('TEACHER HEIN  CELTA & TESOL', 96, 472, 3, 255, 210, 63);
drawText('Small-group & 1-on-1 live classes', 96, 514, 3, 255, 242, 236);

// 7. Right column: Teacher Hein hero photo frame
fillRoundedRect(748, 48, 392, 534, 28, 27, 27, 31);
fillRoundedRect(756, 56, 376, 518, 22, 138, 31, 49);

// Decode Teacher Hein hero photo if ffmpeg or python/djpeg is available, otherwise draw stylized portrait frame
let photoLoaded = false;
const heroJpegPath = path.resolve('public/assets/aistudio/IMG_9076_e1f7626e.jpeg');
if (fs.existsSync(heroJpegPath)) {
  try {
    // Try python3 PIL if installed
    const rawRgb = execFileSync('python3', [
      '-c',
      `
import sys
from PIL import Image
im = Image.open(${JSON.stringify(heroJpegPath)}).convert('RGB')
w, h = im.size
target_w, target_h = 360, 502
scale = max(target_w / w, target_h / h)
nw, nh = int(w * scale), int(h * scale)
im = im.resize((nw, nh), Image.LANCZOS)
left = (nw - target_w) // 2
top = max(0, (nh - target_h) // 4)
im = im.crop((left, top, left + target_w, top + target_h))
sys.stdout.buffer.write(im.tobytes())
      `
    ], { stdio: ['ignore', 'pipe', 'ignore'] });
    if (rawRgb && rawRgb.length === 360 * 502 * 3) {
      const px0 = 764;
      const py0 = 64;
      for (let y = 0; y < 502; y++) {
        for (let x = 0; x < 360; x++) {
          const sIdx = (y * 360 + x) * 3;
          setPixel(px0 + x, py0 + y, rawRgb[sIdx], rawRgb[sIdx + 1], rawRgb[sIdx + 2], 255);
        }
      }
      photoLoaded = true;
    }
  } catch {
    // fallback below
  }
}

if (!photoLoaded) {
  fillRoundedRect(770, 70, 348, 490, 18, 255, 242, 236);
  fillRoundedRect(884, 150, 120, 120, 60, 138, 31, 49);
  drawText('TH', 914, 188, 6, 255, 210, 63);
  drawText('TEACHER HEIN', 836, 320, 3, 27, 27, 31);
  drawText('CELTA & TESOL', 828, 365, 3, 138, 31, 49);
}

// Encode RGBA buffer as PNG
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const rawScanlines = Buffer.alloc(HEIGHT * (1 + WIDTH * 4));
for (let y = 0; y < HEIGHT; y++) {
  const rowStart = y * (1 + WIDTH * 4);
  rawScanlines[rowStart] = 0; // filter type 0
  buf.copy(rawScanlines, rowStart + 1, y * WIDTH * 4, (y + 1) * WIDTH * 4);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(WIDTH, 0);
ihdr.writeUInt32BE(HEIGHT, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const compressed = zlib.deflateSync(rawScanlines, { level: 9 });
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngBuffer = Buffer.concat([
  pngSignature,
  makeChunk('IHDR', ihdr),
  makeChunk('IDAT', compressed),
  makeChunk('IEND', Buffer.alloc(0)),
]);

fs.writeFileSync(path.resolve('public/og-image.png'), pngBuffer);
console.log(`Generated public/og-image.png (${WIDTH}x${HEIGHT}, ${pngBuffer.length} bytes, photoLoaded=${photoLoaded})`);
