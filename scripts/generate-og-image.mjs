#!/usr/bin/env node
/**
 * Generates authentic OpenGraph / Telegram / WhatsApp / Facebook social share cover images
 * (1200x630) and apple-touch-icon (180x180) using Teacher Hein's real studio portrait
 * and crisp Noto Sans typography matching the live Heinfinity English website hero.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const PORTRAIT_SRC = path.join(ROOT, 'public/assets/aistudio/IMG_9076_e1f7626e.jpeg');
const OUT_JPG = path.join(ROOT, 'public/og-cover-real.jpg');
const OUT_PNG = path.join(ROOT, 'public/og-image.png');
const OUT_APPLE = path.join(ROOT, 'public/apple-touch-icon.png');

const FONT_BOLD = '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf';
const FONT_REG = '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf';

if (!fs.existsSync(PORTRAIT_SRC)) {
  throw new Error(`Real portrait photo not found at ${PORTRAIT_SRC}`);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'heinfinity-og-'));

try {
  const cardW = 416;
  const cardH = 526;
  const cardRadius = 28;

  const portraitCropped = path.join(tmpDir, 'portrait-cropped.png');
  const scrimPng = path.join(tmpDir, 'scrim.png');
  const portraitWithScrim = path.join(tmpDir, 'portrait-scrim.png');
  const maskPng = path.join(tmpDir, 'mask.png');
  const roundedCard = path.join(tmpDir, 'card-rounded.png');
  const cardWithShadow = path.join(tmpDir, 'card-shadow.png');
  const avatarThumb = path.join(tmpDir, 'avatar-thumb.png');
  const avatarMask = path.join(tmpDir, 'avatar-mask.png');
  const avatarRound = path.join(tmpDir, 'avatar-round.png');

  // 1. Crop Teacher Hein's real portrait cleanly to card dimensions (preserving face & smile at top)
  execFileSync('convert', [
    PORTRAIT_SRC,
    '-auto-orient',
    '-strip',
    '-resize', `${cardW}x${cardH}^`,
    '-gravity', 'North',
    '-extent', `${cardW}x${cardH}`,
    '-modulate', '102,104,100',
    portraitCropped,
  ]);

  // 2. Smooth dark bottom gradient scrim matching LandingPage.tsx hero card
  execFileSync('convert', [
    '-size', `${cardW}x215`,
    'gradient:rgba(31,26,28,0)-rgba(31,26,28,0.92)',
    scrimPng,
  ]);

  execFileSync('convert', [
    portraitCropped,
    scrimPng,
    '-gravity', 'South',
    '-composite',
    // Caption inside portrait card (exact real website copy)
    '-gravity', 'NorthWest',
    '-font', FONT_BOLD,
    '-pointsize', '13',
    '-kerning', '0.75',
    '-fill', '#FFD23F',
    '-annotate', '+26+438', 'TEACHER HEIN · FOUNDER & LEAD TEACHER',
    '-font', FONT_REG,
    '-pointsize', '16',
    '-kerning', '0',
    '-fill', 'rgba(255,255,255,0.94)',
    '-annotate', '+26+465', 'Cambridge CELTA & TESOL certified',
    '-fill', 'rgba(255,255,255,0.78)',
    '-pointsize', '15',
    '-annotate', '+26+490', 'Teaching students in Myanmar & abroad',
    portraitWithScrim,
  ]);

  // 3. Rounded rectangle mask for the portrait card + subtle border
  execFileSync('convert', [
    '-size', `${cardW}x${cardH}`,
    'xc:none',
    '-fill', 'white',
    '-draw', `roundrectangle 0,0 ${cardW - 1},${cardH - 1} ${cardRadius},${cardRadius}`,
    maskPng,
  ]);

  execFileSync('convert', [
    portraitWithScrim,
    maskPng,
    '-alpha', 'off',
    '-compose', 'CopyOpacity',
    '-composite',
    '-stroke', 'rgba(31,26,28,0.10)',
    '-strokewidth', '1.5',
    '-fill', 'none',
    '-draw', `roundrectangle 1,1 ${cardW - 2},${cardH - 2} ${cardRadius},${cardRadius}`,
    roundedCard,
  ]);

  // 4. Soft editorial drop shadow behind the portrait card
  execFileSync('convert', [
    roundedCard,
    '(', '+clone', '-background', '#1F1A1C', '-shadow', '22x18+0+12', ')',
    '+swap',
    '-background', 'none',
    '-layers', 'merge',
    '+repage',
    cardWithShadow,
  ]);

  // 5. Small circular real avatar mark (48x48) for top-left header matching the website navbar
  execFileSync('convert', [
    PORTRAIT_SRC,
    '-auto-orient',
    '-strip',
    '-resize', '48x48^',
    '-gravity', 'North',
    '-extent', '48x48',
    avatarThumb,
  ]);
  execFileSync('convert', [
    '-size', '48x48',
    'xc:none',
    '-fill', 'white',
    '-draw', 'circle 24,24 24,1',
    avatarMask,
  ]);
  execFileSync('convert', [
    avatarThumb,
    avatarMask,
    '-alpha', 'off',
    '-compose', 'CopyOpacity',
    '-composite',
    '-stroke', '#E6D6D3',
    '-strokewidth', '2',
    '-fill', 'none',
    '-draw', 'circle 24,24 24,1',
    avatarRound,
  ]);

  // 6. Compose full 1200x630 OpenGraph cover matching the live Heinfinity English website hero
  const basePng = path.join(tmpDir, 'og-base.png');
  execFileSync('convert', [
    '-size', '1200x630',
    'xc:#FCF8F7',
    // Top subtle brand crimson bar (6px)
    '-fill', '#8A1F31',
    '-draw', 'rectangle 0,0 1200,6',
    // Subtle warm right-side background tint behind portrait
    '-fill', '#F6ECEA',
    '-draw', 'rectangle 810,6 1200,630',
    // Subtle hairline separator between left copy and right backdrop
    '-fill', '#EFE5E3',
    '-draw', 'rectangle 810,6 811,630',
    // Gold underline bar under "With confidence." (matching .hq-gold-underline)
    '-fill', 'rgba(255,210,63,0.48)',
    '-draw', 'roundrectangle 70,329 552,340 4,4',
    // Subtle divider line above footer info
    '-fill', '#E6DAD6',
    '-draw', 'rectangle 70,488 670,489',
    // Brand name next to top-left real avatar (matching website header)
    '-gravity', 'NorthWest',
    '-font', FONT_BOLD,
    '-pointsize', '25',
    '-fill', '#1F1A1C',
    '-annotate', '+132+64', 'Heinfinity',
    '-fill', '#8A1F31',
    '-annotate', '+267+64', 'English',
    // Hero kicker
    '-font', FONT_BOLD,
    '-pointsize', '17',
    '-fill', '#8A1F31',
    '-annotate', '+70+146', 'Live English Classes · Levels A1 to C1',
    // Main hero headline (2 lines, exact real landing page copy)
    '-font', FONT_BOLD,
    '-pointsize', '60',
    '-kerning', '-1',
    '-fill', '#1F1A1C',
    '-annotate', '+70+192', 'Speak real English.',
    '-fill', '#8A1F31',
    '-annotate', '+70+266', 'With confidence.',
    // Subheadline (clean, readable, matches real site)
    '-font', FONT_REG,
    '-kerning', '0',
    '-pointsize', '22',
    '-fill', '#5C5256',
    '-annotate', '+70+370', 'Live small-group & 1-on-1 classes with Teacher Hein',
    '-annotate', '+70+404', 'and CELTA & TESOL certified teachers.',
    '-pointsize', '19',
    '-fill', '#6E6468',
    '-annotate', '+70+444', 'Cambridge Empower (A1–C1) · Interactive lesson practice',
    // Footer row: website URL + free level test note
    '-font', FONT_BOLD,
    '-pointsize', '20',
    '-fill', '#8A1F31',
    '-annotate', '+70+516', 'heinfinityenglish.vercel.app',
    '-font', FONT_REG,
    '-pointsize', '17',
    '-fill', '#5C5256',
    '-annotate', '+70+550', 'Student & Teacher Portal · Free 10-minute level test',
    basePng,
  ]);

  // Composite top-left real avatar + right-side real portrait card with shadow
  execFileSync('convert', [
    basePng,
    avatarRound,
    '-geometry', '+70+56',
    '-composite',
    cardWithShadow,
    '-geometry', '+708+34',
    '-composite',
    '-strip',
    OUT_PNG,
  ]);

  // Also save crisp high-quality JPEG (~90-140KB) at new URL /og-cover-real.jpg to bust Telegram/WhatsApp caches
  execFileSync('convert', [
    OUT_PNG,
    '-quality', '90',
    '-sampling-factor', '4:2:0',
    '-interlace', 'Plane',
    OUT_JPG,
  ]);

  // Generate 180x180 apple-touch-icon.png using Teacher Hein's real portrait with subtle crimson frame
  execFileSync('convert', [
    PORTRAIT_SRC,
    '-auto-orient',
    '-resize', '180x180^',
    '-gravity', 'North',
    '-extent', '180x180',
    '-strip',
    OUT_APPLE,
  ]);

  console.log('Generated:');
  console.log(' -', OUT_JPG, fs.statSync(OUT_JPG).size, 'bytes');
  console.log(' -', OUT_PNG, fs.statSync(OUT_PNG).size, 'bytes');
  console.log(' -', OUT_APPLE, fs.statSync(OUT_APPLE).size, 'bytes');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
