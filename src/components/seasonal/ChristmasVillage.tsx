import React, { useState } from 'react';
import { X } from 'lucide-react';
import { getSeasonalGreetingText, getSeasonalThemeState } from '../../config/seasonalTheme';
import { useSeasonalTabVisibilityPause } from './useSeasonalMotion';

const STUDENT_GREETING_DISMISSED_KEY = 'heinfinity_seasonal_greeting_dismissed_2026';

/**
 * Hand-drawn irregular storybook pine tree helper (flat shades, slightly uneven boughs).
 */
const StorybookPine: React.FC<{
  x: number;
  y: number;
  scale?: number;
  tone?: 'pine' | 'fresh' | 'deep';
  snowy?: boolean;
}> = ({ x, y, scale = 1, tone = 'pine', snowy = true }) => {
  const baseFill = tone === 'fresh' ? '#4E9B6E' : tone === 'deep' ? '#174534' : '#1F5B45';
  const lightFill = tone === 'fresh' ? '#63B082' : tone === 'deep' ? '#1F5B45' : '#2E7358';
  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      <path d="M-2.2 0 L2.6 0 L2 9 L-1.8 9 Z" fill="#6F442B" className="dark:fill-[#493226]" />
      {/* Bottom tier (slightly asymmetric) */}
      <path d="M0 -24 L-19 2 Q-8 -1 0 2 Q10 -1 18 1 Z" fill={baseFill} />
      {/* Middle tier */}
      <path d="M0 -39 L-15 -13 Q-5 -16 1 -13 Q9 -15 15 -14 Z" fill={lightFill} />
      {/* Top crown */}
      <path d="M0 -52 L-10 -30 Q-3 -32 1 -30 Q7 -32 11 -31 Z" fill={baseFill} />
      {snowy && (
        <>
          <path d="M-7 -31 Q0 -34 7 -31.5" stroke="#FFFDF8" strokeWidth="2.1" strokeLinecap="round" fill="none" className="dark:stroke-[#DCE5F2]" />
          <path d="M-11 -14.5 Q-2 -17.5 6 -15" stroke="#FFFDF8" strokeWidth="2.2" strokeLinecap="round" fill="none" className="dark:stroke-[#DCE5F2]" />
        </>
      )}
    </g>
  );
};

/**
 * Central decorated village Christmas tree with ornaments and warm gold star.
 */
const DecoratedVillageTree: React.FC<{ x: number; y: number; scale?: number }> = ({
  x,
  y,
  scale = 1,
}) => (
  <g transform={`translate(${x}, ${y}) scale(${scale})`}>
    <path d="M-3.5 0 L3.5 0 L3 11 L-3 11 Z" fill="#6F442B" className="dark:fill-[#493226]" />
    <path d="M0 -28 L-24 2 Q-10 -2 0 2 Q12 -2 23 1 Z" fill="#1F5B45" />
    <path d="M0 -47 L-19 -16 Q-7 -20 1 -16 Q11 -19 19 -17 Z" fill="#2A6F55" />
    <path d="M0 -64 L-13 -36 Q-4 -39 1 -36 Q8 -38 13 -37 Z" fill="#4E9B6E" />
    {/* Soft draped gold garland */}
    <path d="M-9 -40 Q0 -35 9 -40" stroke="#F2B441" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    <path d="M-14 -21 Q0 -14 14 -22" stroke="#F2B441" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    <path d="M-19 -4 Q0 2 18 -5" stroke="#F2B441" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    {/* Colourful storybook ornaments */}
    <circle cx="-6" cy="-42" r="2.5" fill="#C8323F" />
    <circle cx="7" cy="-37" r="2.3" fill="#FFD23F" />
    <circle cx="-10" cy="-24" r="2.8" fill="#FFD23F" />
    <circle cx="2" cy="-19" r="2.7" fill="#C8323F" />
    <circle cx="12" cy="-24" r="2.5" fill="#1E3354" className="dark:fill-[#5E8FD1]" />
    <circle cx="-13" cy="-7" r="2.9" fill="#C8323F" />
    <circle cx="0" cy="-4" r="2.6" fill="#FFD23F" />
    <circle cx="13" cy="-8" r="2.8" fill="#C8323F" />
    {/* Warm gold topper star */}
    <path
      d="M0 -73 L2 -67.5 L7.6 -67 L3.3 -63.4 L4.7 -58 L0 -61.2 L-4.7 -58 L-3.3 -63.4 L-7.6 -67 L-2 -67.5 Z"
      fill="#FFD23F"
    />
  </g>
);

/**
 * Hand-crafted wooden village signpost reading "Say it out loud".
 */
const SayItOutLoudSign: React.FC<{ x: number; y: number; scale?: number }> = ({
  x,
  y,
  scale = 1,
}) => (
  <g transform={`translate(${x}, ${y}) scale(${scale})`}>
    {/* Snow mound at post base */}
    <ellipse cx="0" cy="36" rx="14" ry="4.5" fill="#EFE5DA" className="dark:fill-[#2B4366]" />
    {/* Slightly tilted wooden post */}
    <path d="M-3.2 4 L3.4 4 L4 36 L-3.8 36 Z" fill="#7D4F32" className="dark:fill-[#5C3A24]" />
    <path d="M0.5 4 L3.4 4 L4 36 L1 36 Z" fill="#633D25" className="dark:fill-[#472B1A]" />
    {/* Signboard plank (slightly organic hand-cut shape, angled 2 deg) */}
    <g transform="rotate(-2)">
      <path
        d="M-55 0 L50 -1 L57 11 L50 23 L-54 22 Z"
        fill="#8A5636"
        className="dark:fill-[#684027]"
      />
      <path
        d="M-52 3 L48 2 L53 11 L48 20 L-51 19 Z"
        fill="#FFFDF8"
        className="dark:fill-[#F6EBD8]"
      />
      {/* Tiny snow tuft resting on top left of sign */}
      <path
        d="M-53 1 C-40 -3.5 -24 -2.5 -10 0 C-22 2.2 -40 2.5 -53 1 Z"
        fill="#FFFDF8"
      />
      <text
        x="-1"
        y="14.5"
        textAnchor="middle"
        fill="#8A1F31"
        fontSize="10.5"
        fontWeight="700"
        fontFamily="Plus Jakarta Sans, Inter, sans-serif"
      >
        Say it out loud
      </text>
    </g>
  </g>
);

/**
 * Wide illustrated storybook Christmas village sitting cleanly BELOW the hero
 * headline, Teacher Hein photo, and buttons — never behind text.
 * - Light mode: warm daylight winter storybook palette
 * - Dark mode: cozy night-blue sky, stars, crescent moon, moonlit snow, glowing windows
 * - Phone (390px): dedicated simpler 3-house composition so nothing crowds or squishes
 */
export const HeroChristmasVillage: React.FC = () => {
  useSeasonalTabVisibilityPause();
  const state = getSeasonalThemeState();
  if (!state.isActive) return null;

  return (
    <div
      aria-hidden="true"
      className="w-full overflow-hidden pointer-events-none select-none print:hidden mt-6 sm:mt-8 rounded-b-2xl"
    >
      {/* DESKTOP & TABLET FULL VILLAGE (6 houses, 3 snowy hill layers, decorated tree, curved path, wooden sign) */}
      <svg
        viewBox="0 0 1200 225"
        width="1200"
        height="225"
        className="hidden sm:block w-full h-auto aspect-[1200/225]"
        preserveAspectRatio="xMidYMax meet"
      >
        {/* Night sky panel in dark mode only (light mode blends naturally into #FFF2EC page) */}
        <rect
          x="0"
          y="0"
          width="1200"
          height="225"
          rx="18"
          fill="none"
          className="dark:fill-[#1E3354]"
        />

        {/* Quiet stars & crescent moon (dark mode only — opacity works reliably on SVG <g> in Safari) */}
        <g className="opacity-0 dark:opacity-100">
          {[
            [74, 34, 1.8],
            [162, 22, 1.4],
            [248, 44, 2.1],
            [388, 26, 1.5],
            [510, 38, 1.9],
            [632, 20, 1.6],
            [742, 42, 2.2],
            [860, 28, 1.5],
            [970, 36, 1.8],
            [1126, 28, 1.7],
          ].map(([cx, cy, r], i) => (
            <circle key={i} cx={cx} cy={cy} r={r} fill="#FFFDF8" opacity="0.85" />
          ))}
          <path
            d="M1062 28 A16 16 0 1 0 1078 46 A12.5 12.5 0 1 1 1062 28 Z"
            fill="#FFD23F"
            opacity="0.92"
          />
        </g>

        {/* LAYER 1: Distant snow hills */}
        <path
          d="M0 156 Q190 92 410 132 T830 116 T1200 144 L1200 225 L0 225 Z"
          fill="#EFE5DC"
          className="dark:fill-[#162742]"
        />

        {/* Distant pines on Hill 1 */}
        <StorybookPine x={56} y={136} scale={0.72} tone="deep" />
        <StorybookPine x={286} y={120} scale={0.68} tone="pine" />
        <StorybookPine x={526} y={132} scale={0.7} tone="deep" />
        <StorybookPine x={782} y={118} scale={0.74} tone="pine" />
        <StorybookPine x={1018} y={126} scale={0.7} tone="deep" />
        <StorybookPine x={1156} y={142} scale={0.76} tone="pine" />

        {/* HOUSE 2 (back left-mid): Night Blue tall townhouse */}
        <g transform="translate(226, 86)">
          <rect x="28" y="-8" width="9" height="18" fill="#8A1F31" />
          <circle cx="33" cy="-14" r="3.5" fill="#FFFDF8" opacity="0.7" />
          <circle cx="38" cy="-21" r="4.5" fill="#FFFDF8" opacity="0.5" />
          <path d="M2 22 L46 21 L45 72 L3 72 Z" fill="#1E3354" className="dark:fill-[#2B4774]" />
          <path d="M32 22 L46 21 L45 72 L32 72 Z" fill="#14233C" opacity="0.45" />
          <path d="M-4 24 L24 -2 L52 23 Z" fill="#C8323F" />
          <path d="M-6 24 L24 -4 L54 23 L48 25 L24 3 L0 26 Z" fill="#FFFDF8" />
          <rect x="11" y="31" width="9" height="12" rx="1.5" fill="#FFD23F" className="hq-window-glow" />
          <rect x="27" y="31" width="9" height="12" rx="1.5" fill="#FFD23F" />
          <rect x="19" y="51" width="10" height="20" rx="1.5" fill="#F2B441" />
        </g>

        {/* HOUSE 5 (back mid-right): Crimson chalet */}
        <g transform="translate(816, 82)">
          <rect x="44" y="-6" width="8" height="18" fill="#1E3354" />
          <path d="M2 25 L60 24 L59 74 L3 74 Z" fill="#8A1F31" />
          <path d="M44 25 L60 24 L59 74 L44 74 Z" fill="#681423" opacity="0.5" />
          <path d="M-5 27 L31 0 L66 26 Z" fill="#1F5B45" />
          <path d="M-7 27 L31 -2 L68 26 L61 28 L31 5 L0 29 Z" fill="#FFFDF8" />
          <rect x="12" y="34" width="11" height="11" rx="1.5" fill="#FFD23F" />
          <rect x="31" y="34" width="11" height="11" rx="1.5" fill="#FFD23F" className="hq-window-glow" style={{ animationDelay: '1.6s' }} />
          <rect x="22" y="52" width="12" height="21" rx="2" fill="#F2B441" />
        </g>

        {/* LAYER 2: Mid snow hills */}
        <path
          d="M0 172 Q260 126 540 162 T1020 144 T1200 168 L1200 225 L0 225 Z"
          fill="#F6EFE6"
          className="dark:fill-[#223759]"
        />
        {/* Crisp snow lip on hill 2 (especially legible in dark mode) */}
        <path
          d="M0 172 Q260 126 540 162 T1020 144 T1200 168"
          fill="none"
          stroke="#FFFDF8"
          strokeWidth="3"
          opacity="0.7"
          className="dark:stroke-[#9EB3D0] dark:opacity-35"
        />

        {/* HOUSE 1 (far left): Berry Red cozy cottage */}
        <g transform="translate(88, 108)">
          <rect x="12" y="-5" width="9" height="18" fill="#1F5B45" />
          <circle cx="16" cy="-12" r="3.2" fill="#FFFDF8" opacity="0.75" />
          <path d="M2 24 L66 23 L65 72 L3 72 Z" fill="#C8323F" />
          <path d="M48 24 L66 23 L65 72 L48 72 Z" fill="#A1222E" opacity="0.5" />
          <path d="M-6 26 L33 -2 L73 25 Z" fill="#1E3354" className="dark:fill-[#2C4B78]" />
          <path d="M-8 26 L33 -4 L75 25 L67 28 L33 4 L-1 29 Z" fill="#FFFDF8" />
          {/* Attic round window */}
          <circle cx="33" cy="14" r="4.5" fill="#FFD23F" />
          {/* Twin warm windows + pine green door */}
          <rect x="11" y="34" width="12" height="13" rx="1.5" fill="#FFD23F" />
          <rect x="44" y="34" width="12" height="13" rx="1.5" fill="#FFD23F" />
          <rect x="28" y="47" width="12" height="24" rx="2" fill="#1F5B45" />
        </g>

        {/* HOUSE 3 (left-center): Warm Gold timber house */}
        <g transform="translate(362, 106)">
          <rect x="52" y="-4" width="8" height="16" fill="#C8323F" />
          <path d="M3 22 L76 23 L75 74 L2 74 Z" fill="#F2B441" />
          <path d="M56 23 L76 23 L75 74 L56 74 Z" fill="#D49526" opacity="0.5" />
          <path d="M-5 24 L39 -4 L84 24 Z" fill="#8A1F31" />
          <path d="M-7 24 L39 -6 L86 24 L78 27 L39 2 L0 27 Z" fill="#FFFDF8" />
          <rect x="12" y="34" width="14" height="14" rx="2" fill="#FFD23F" className="hq-window-glow" style={{ animationDelay: '0.8s' }} />
          <rect x="49" y="34" width="14" height="14" rx="2" fill="#FFD23F" />
          <line x1="19" y1="34" x2="19" y2="48" stroke="#8A1F31" strokeWidth="1.2" />
          <line x1="12" y1="41" x2="26" y2="41" stroke="#8A1F31" strokeWidth="1.2" />
          <rect x="32" y="48" width="13" height="25" rx="2" fill="#C8323F" />
        </g>

        {/* HOUSE 4 (right-center): Pine Green gable house */}
        <g transform="translate(678, 108)">
          <path d="M3 23 L64 22 L63 72 L4 72 Z" fill="#1F5B45" />
          <path d="M46 23 L64 22 L63 72 L46 72 Z" fill="#164231" opacity="0.5" />
          <path d="M-4 25 L33 -3 L71 24 Z" fill="#C8323F" />
          <path d="M-6 25 L33 -5 L73 24 L66 27 L33 3 L1 27 Z" fill="#FFFDF8" />
          <rect x="12" y="33" width="12" height="13" rx="1.5" fill="#FFD23F" />
          <rect x="40" y="33" width="12" height="13" rx="1.5" fill="#FFD23F" />
          <rect x="27" y="48" width="11" height="23" rx="2" fill="#F2B441" />
        </g>

        {/* HOUSE 6 (far right): Fresh Green little cottage */}
        <g transform="translate(1038, 114)">
          <path d="M3 20 L56 21 L55 66 L3 66 Z" fill="#4E9B6E" />
          <path d="M40 21 L56 21 L55 66 L40 66 Z" fill="#357A54" opacity="0.5" />
          <path d="M-4 22 L29 -2 L63 22 Z" fill="#1E3354" className="dark:fill-[#2C4B78]" />
          <path d="M-6 22 L29 -4 L65 22 L58 24 L29 3 L0 24 Z" fill="#FFFDF8" />
          <rect x="11" y="31" width="11" height="12" rx="1.5" fill="#FFD23F" />
          <rect x="35" y="31" width="11" height="12" rx="1.5" fill="#FFD23F" />
          <rect x="24" y="45" width="10" height="20" rx="1.5" fill="#8A1F31" />
        </g>

        {/* Mid-ground varied pines */}
        <StorybookPine x={182} y={162} scale={0.95} tone="fresh" />
        <StorybookPine x={324} y={168} scale={0.86} tone="pine" />
        <StorybookPine x={476} y={164} scale={1.04} tone="deep" />
        <StorybookPine x={644} y={166} scale={0.88} tone="fresh" />
        <StorybookPine x={918} y={162} scale={1.05} tone="pine" />
        <StorybookPine x={968} y={170} scale={0.82} tone="fresh" />
        <StorybookPine x={1126} y={174} scale={0.96} tone="deep" />

        {/* LAYER 3: Foreground snow bank */}
        <path
          d="M0 192 Q290 164 590 184 T1200 180 L1200 225 L0 225 Z"
          fill="#FFFDF8"
          className="dark:fill-[#2C456B]"
        />
        <path
          d="M0 192 Q290 164 590 184 T1200 180"
          fill="none"
          stroke="#EAE1D5"
          strokeWidth="2.5"
          className="dark:stroke-[#B6C8E0] dark:opacity-45"
        />

        {/* Soft curved village path winding from center toward foreground */}
        <path
          d="M558 176 C598 184 532 200 618 225 L716 225 C614 202 642 184 584 175 Z"
          fill="#EDE1D2"
          className="dark:fill-[#1D304D]"
        />
        <path
          d="M570 176 C606 184 550 200 638 225 L694 225 C618 202 634 184 582 176 Z"
          fill="#F7EFE4"
          className="dark:fill-[#253C5F]"
        />

        {/* Central decorated village tree beside the path */}
        <DecoratedVillageTree x={556} y={182} scale={1.06} />

        {/* Wooden signpost: "Say it out loud" */}
        <SayItOutLoudSign x={752} y={172} scale={0.98} />

        {/* Foreground accent pine on left */}
        <StorybookPine x={42} y={196} scale={0.92} tone="pine" />
      </svg>

      {/* PHONE 390px SIMPLIFIED VILLAGE (3 houses, decorated tree, curved path, wooden sign) */}
      <svg
        viewBox="0 0 420 170"
        width="420"
        height="170"
        className="sm:hidden w-full h-auto aspect-[420/170] block"
        preserveAspectRatio="xMidYMax meet"
      >
        <rect
          x="0"
          y="0"
          width="420"
          height="170"
          rx="14"
          fill="none"
          className="dark:fill-[#1E3354]"
        />
        <g className="opacity-0 dark:opacity-100">
          <circle cx="48" cy="24" r="1.6" fill="#FFFDF8" opacity="0.85" />
          <circle cx="136" cy="18" r="1.4" fill="#FFFDF8" opacity="0.8" />
          <circle cx="242" cy="26" r="1.8" fill="#FFFDF8" opacity="0.85" />
          <circle cx="318" cy="18" r="1.5" fill="#FFFDF8" opacity="0.75" />
          <path d="M366 20 A12 12 0 1 0 378 34 A9.5 9.5 0 1 1 366 20 Z" fill="#FFD23F" opacity="0.92" />
        </g>

        {/* 3 layered snowy hills */}
        <path d="M0 112 Q115 74 235 98 T420 104 L420 170 L0 170 Z" fill="#EFE5DC" className="dark:fill-[#162742]" />
        <StorybookPine x={26} y={108} scale={0.62} tone="deep" />
        <StorybookPine x={266} y={96} scale={0.6} tone="pine" />
        <StorybookPine x={392} y={108} scale={0.68} tone="deep" />

        {/* House 1: Berry Red cottage */}
        <g transform="translate(36, 74) scale(0.84)">
          <rect x="12" y="-5" width="8" height="16" fill="#1F5B45" />
          <path d="M2 22 L62 21 L61 68 L3 68 Z" fill="#C8323F" />
          <path d="M-5 24 L32 -2 L69 23 Z" fill="#1E3354" className="dark:fill-[#2C4B78]" />
          <path d="M-7 24 L32 -4 L71 23 L64 26 L32 3 L0 26 Z" fill="#FFFDF8" />
          <rect x="11" y="32" width="11" height="12" rx="1.5" fill="#FFD23F" className="hq-window-glow" />
          <rect x="41" y="32" width="11" height="12" rx="1.5" fill="#FFD23F" />
          <rect x="26" y="45" width="11" height="22" rx="2" fill="#1F5B45" />
        </g>

        {/* House 2: Warm Gold house */}
        <g transform="translate(170, 68) scale(0.82)">
          <path d="M3 22 L70 23 L69 70 L2 70 Z" fill="#F2B441" />
          <path d="M-5 24 L36 -3 L78 24 Z" fill="#8A1F31" />
          <path d="M-7 24 L36 -5 L80 24 L73 27 L36 2 L0 27 Z" fill="#FFFDF8" />
          <rect x="12" y="33" width="13" height="13" rx="1.5" fill="#FFD23F" />
          <rect x="45" y="33" width="13" height="13" rx="1.5" fill="#FFD23F" className="hq-window-glow" style={{ animationDelay: '1.2s' }} />
          <rect x="29" y="46" width="12" height="23" rx="2" fill="#C8323F" />
        </g>

        {/* House 3: Night Blue cottage */}
        <g transform="translate(314, 76) scale(0.8)">
          <path d="M2 21 L54 20 L53 64 L3 64 Z" fill="#1E3354" className="dark:fill-[#2C4B78]" />
          <path d="M-5 23 L28 -2 L61 22 Z" fill="#C8323F" />
          <path d="M-7 23 L28 -4 L63 22 L56 25 L28 3 L0 25 Z" fill="#FFFDF8" />
          <rect x="11" y="30" width="10" height="11" rx="1.5" fill="#FFD23F" />
          <rect x="33" y="30" width="10" height="11" rx="1.5" fill="#FFD23F" />
          <rect x="23" y="43" width="10" height="20" rx="1.5" fill="#F2B441" />
        </g>

        {/* Mid & foreground hills */}
        <path d="M0 128 Q130 106 260 124 T420 122 L420 170 L0 170 Z" fill="#F6EFE6" className="dark:fill-[#223759]" />
        <StorybookPine x={106} y={134} scale={0.78} tone="fresh" />
        <StorybookPine x={294} y={134} scale={0.76} tone="pine" />

        <path d="M0 144 Q145 126 280 142 T420 140 L420 170 L0 170 Z" fill="#FFFDF8" className="dark:fill-[#2C456B]" />
        {/* Curved path */}
        <path d="M180 135 C202 143 166 156 218 170 L264 170 C216 156 226 144 196 135 Z" fill="#EDE1D2" className="dark:fill-[#1D304D]" />

        {/* Decorated tree & readable "Say it out loud" sign */}
        <DecoratedVillageTree x={144} y={138} scale={0.78} />
        <SayItOutLoudSign x={286} y={128} scale={0.86} />
      </svg>
    </div>
  );
};

/**
 * Quiet evening version of the village for the sign-in experience:
 * night blue sky (#1E3354), a few quiet stars, softly glowing warm windows,
 * sitting below the plain sign-in card.
 */
export const EveningSignInVillage: React.FC<{ className?: string }> = ({ className = '' }) => {
  useSeasonalTabVisibilityPause();
  const state = getSeasonalThemeState();
  if (!state.isActive) return null;

  return (
    <div
      aria-hidden="true"
      className={`w-full overflow-hidden rounded-2xl pointer-events-none select-none print:hidden ${className}`}
    >
      <svg
        viewBox="0 0 640 132"
        width="640"
        height="132"
        className="w-full h-auto aspect-[640/132] block"
        preserveAspectRatio="xMidYMax meet"
      >
        {/* Quiet night blue sky */}
        <rect x="0" y="0" width="640" height="132" fill="#1E3354" />
        {/* A few calm stars & crescent moon */}
        <circle cx="56" cy="24" r="1.6" fill="#FFFDF8" opacity="0.85" />
        <circle cx="148" cy="17" r="1.3" fill="#FFD23F" opacity="0.8" />
        <circle cx="244" cy="28" r="1.7" fill="#FFFDF8" opacity="0.8" />
        <circle cx="372" cy="18" r="1.4" fill="#FFFDF8" opacity="0.85" />
        <circle cx="486" cy="26" r="1.6" fill="#FFD23F" opacity="0.8" />
        <circle cx="584" cy="20" r="1.5" fill="#FFFDF8" opacity="0.8" />
        <path d="M538 22 A11 11 0 1 0 549 34 A8.8 8.8 0 1 1 538 22 Z" fill="#FFD23F" opacity="0.92" />

        {/* Layered moonlit snow hills */}
        <path d="M0 92 Q170 62 340 84 T640 82 L640 132 L0 132 Z" fill="#162844" />
        <StorybookPine x={42} y={88} scale={0.58} tone="deep" />
        <StorybookPine x={252} y={82} scale={0.55} tone="pine" />
        <StorybookPine x={436} y={82} scale={0.56} tone="deep" />
        <StorybookPine x={596} y={90} scale={0.62} tone="pine" />

        {/* 3 quiet evening cottages with warm glowing windows */}
        <g transform="translate(92, 54) scale(0.76)">
          <path d="M2 20 L58 20 L57 62 L3 62 Z" fill="#8A1F31" />
          <path d="M-5 22 L30 -2 L65 21 Z" fill="#2A446E" />
          <path d="M-7 22 L30 -4 L67 21 L60 23 L30 2 L0 23 Z" fill="#DCE5F2" />
          <rect x="11" y="30" width="11" height="12" rx="1.5" fill="#FFD23F" className="hq-window-glow" />
          <rect x="37" y="30" width="11" height="12" rx="1.5" fill="#FFD23F" />
          <rect x="25" y="44" width="10" height="18" rx="1.5" fill="#1F5B45" />
        </g>

        <g transform="translate(296, 48) scale(0.78)">
          <path d="M2 21 L66 22 L65 66 L3 66 Z" fill="#C48F2D" />
          <path d="M-5 23 L34 -3 L73 23 Z" fill="#8A1F31" />
          <path d="M-7 23 L34 -5 L75 23 L68 25 L34 2 L0 25 Z" fill="#DCE5F2" />
          <rect x="12" y="32" width="12" height="12" rx="1.5" fill="#FFD23F" />
          <rect x="43" y="32" width="12" height="12" rx="1.5" fill="#FFD23F" className="hq-window-glow" style={{ animationDelay: '1.4s' }} />
          <rect x="28" y="45" width="11" height="21" rx="1.5" fill="#1E3354" />
        </g>

        <g transform="translate(476, 56) scale(0.74)">
          <path d="M2 20 L56 19 L55 60 L3 60 Z" fill="#1F5B45" />
          <path d="M-5 22 L29 -2 L63 21 Z" fill="#C8323F" />
          <path d="M-7 22 L29 -4 L65 21 L58 23 L29 2 L0 23 Z" fill="#DCE5F2" />
          <rect x="11" y="29" width="10" height="11" rx="1.5" fill="#FFD23F" className="hq-window-glow" style={{ animationDelay: '0.7s' }} />
          <rect x="35" y="29" width="10" height="11" rx="1.5" fill="#FFD23F" />
          <rect x="24" y="42" width="9" height="18" rx="1.5" fill="#F2B441" />
        </g>

        {/* Foreground snow bank */}
        <path d="M0 106 Q200 88 380 104 T640 100 L640 132 L0 132 Z" fill="#2A4369" />
        <path d="M0 106 Q200 88 380 104 T640 100" fill="none" stroke="#DCE5F2" strokeWidth="2.5" opacity="0.55" />
        <StorybookPine x={188} y={108} scale={0.7} tone="fresh" />
        <StorybookPine x={392} y={106} scale={0.66} tone="pine" />
      </svg>
    </div>
  );
};

/**
 * Colourful, joyful, dismissible storybook greeting card at the top of Student Home.
 * Closing it stores dismissal on this device (`localStorage`) so it stays closed.
 */
export const StudentHomeVillageCard: React.FC<{ language?: string }> = ({ language }) => {
  useSeasonalTabVisibilityPause();
  const state = getSeasonalThemeState();
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STUDENT_GREETING_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (!state.isActive || dismissed) return null;

  const greetingText = getSeasonalGreetingText(language, state.phase);
  const isMy = Boolean(language && language.toLowerCase().startsWith('my'));

  const handleClose = () => {
    setDismissed(true);
    try {
      localStorage.setItem(STUDENT_GREETING_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage failures
    }
  };

  return (
    <div className="print:hidden relative overflow-hidden rounded-2xl border border-[#E7D6C8] dark:border-[#2E3D56] bg-[#FFFDF8] dark:bg-[#1B2B46] shadow-[0_2px_10px_rgba(31,26,28,0.04)]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-5 pt-4 pb-3">
        <p className="text-sm font-medium text-[#1F1A1C] dark:text-[#FFFDF8] leading-relaxed pr-8 sm:pr-2">
          {greetingText}
        </p>
        <button
          type="button"
          onClick={handleClose}
          aria-label={isMy ? 'ပိတ်ရန်' : 'Close greeting'}
          className="absolute top-3 right-3 sm:static shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-[#5C5256] dark:text-[#CBD6E6] hover:text-[#1F1A1C] dark:hover:text-white hover:bg-[#F5EFE6] dark:hover:bg-[#273C5E] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Compact colourful storybook village scene along bottom of the card */}
      <div aria-hidden="true" className="w-full overflow-hidden pointer-events-none select-none">
        <svg
          viewBox="0 0 720 84"
          width="720"
          height="84"
          className="w-full h-16 sm:h-[74px] block"
          preserveAspectRatio="xMidYMax slice"
        >
          <rect x="0" y="0" width="720" height="84" fill="#FFF2EC" className="dark:fill-[#1E3354]" />
          <g className="opacity-0 dark:opacity-100">
            <circle cx="88" cy="16" r="1.4" fill="#FFFDF8" opacity="0.85" />
            <circle cx="242" cy="14" r="1.6" fill="#FFD23F" opacity="0.85" />
            <circle cx="436" cy="18" r="1.4" fill="#FFFDF8" opacity="0.8" />
            <circle cx="622" cy="15" r="1.6" fill="#FFFDF8" opacity="0.85" />
          </g>
          {/* Hills */}
          <path d="M0 58 Q180 34 360 52 T720 50 L720 84 L0 84 Z" fill="#EFE5DC" className="dark:fill-[#162742]" />
          {/* 3 cheerful little houses + decorated tree */}
          <g transform="translate(82, 24) scale(0.62)">
            <path d="M2 20 L58 20 L57 62 L3 62 Z" fill="#C8323F" />
            <path d="M-5 22 L30 -2 L65 21 Z" fill="#1E3354" className="dark:fill-[#2C4B78]" />
            <path d="M-7 22 L30 -4 L67 21 L60 23 L30 2 L0 23 Z" fill="#FFFDF8" />
            <rect x="11" y="30" width="11" height="11" rx="1.5" fill="#FFD23F" />
            <rect x="37" y="30" width="11" height="11" rx="1.5" fill="#FFD23F" />
            <rect x="25" y="44" width="10" height="18" rx="1.5" fill="#1F5B45" />
          </g>
          <g transform="translate(310, 20) scale(0.64)">
            <path d="M2 20 L64 21 L63 64 L3 64 Z" fill="#F2B441" />
            <path d="M-5 22 L33 -3 L71 22 Z" fill="#8A1F31" />
            <path d="M-7 22 L33 -5 L73 22 L66 24 L33 2 L0 24 Z" fill="#FFFDF8" />
            <rect x="12" y="31" width="12" height="11" rx="1.5" fill="#FFD23F" className="hq-window-glow" />
            <rect x="42" y="31" width="12" height="11" rx="1.5" fill="#FFD23F" />
            <rect x="27" y="44" width="11" height="20" rx="1.5" fill="#C8323F" />
          </g>
          <g transform="translate(560, 24) scale(0.62)">
            <path d="M2 20 L56 19 L55 60 L3 60 Z" fill="#1F5B45" />
            <path d="M-5 22 L29 -2 L63 21 Z" fill="#C8323F" />
            <path d="M-7 22 L29 -4 L65 21 L58 23 L29 2 L0 23 Z" fill="#FFFDF8" />
            <rect x="11" y="29" width="10" height="11" rx="1.5" fill="#FFD23F" />
            <rect x="35" y="29" width="10" height="11" rx="1.5" fill="#FFD23F" />
            <rect x="24" y="42" width="9" height="18" rx="1.5" fill="#F2B441" />
          </g>
          <StorybookPine x={42} y={62} scale={0.62} tone="pine" />
          <StorybookPine x={176} y={64} scale={0.58} tone="fresh" />
          <DecoratedVillageTree x={442} y={66} scale={0.64} />
          <StorybookPine x={516} y={64} scale={0.56} tone="deep" />
          <StorybookPine x={662} y={64} scale={0.62} tone="pine" />
          {/* Front snow band */}
          <path d="M0 68 Q210 56 420 66 T720 64 L720 84 L0 84 Z" fill="#FFFDF8" className="dark:fill-[#2B4366]" />
        </svg>
      </div>
    </div>
  );
};

/**
 * Row of small varied hand-drawn pine trees standing on soft snow for the homepage footer.
 */
export const FooterPineRow: React.FC = () => {
  const state = getSeasonalThemeState();
  if (!state.isActive) return null;

  return (
    <div aria-hidden="true" className="w-full overflow-hidden pointer-events-none select-none print:hidden">
      <svg
        viewBox="0 0 1200 72"
        width="1200"
        height="72"
        className="w-full h-12 sm:h-16 block"
        preserveAspectRatio="xMidYMax slice"
      >
        {/* Back gentle snow ridge */}
        <path d="M0 56 Q280 38 620 52 T1200 48 L1200 72 L0 72 Z" fill="#F3EAE0" className="dark:fill-[#1D2D46]" />
        {/* Varied row of storybook pines (uneven heights & spacing) */}
        <StorybookPine x={54} y={56} scale={0.68} tone="pine" />
        <StorybookPine x={118} y={60} scale={0.52} tone="fresh" />
        <StorybookPine x={228} y={54} scale={0.78} tone="deep" />
        <StorybookPine x={286} y={59} scale={0.56} tone="pine" />
        <StorybookPine x={412} y={56} scale={0.66} tone="fresh" />
        <StorybookPine x={524} y={58} scale={0.58} tone="pine" />
        <StorybookPine x={582} y={53} scale={0.82} tone="deep" />
        <StorybookPine x={644} y={59} scale={0.52} tone="fresh" />
        <StorybookPine x={774} y={55} scale={0.72} tone="pine" />
        <StorybookPine x={838} y={60} scale={0.54} tone="fresh" />
        <StorybookPine x={958} y={54} scale={0.76} tone="deep" />
        <StorybookPine x={1026} y={58} scale={0.6} tone="pine" />
        <StorybookPine x={1136} y={56} scale={0.7} tone="fresh" />
        {/* Front snow strip blending cleanly into footer surface */}
        <path d="M0 64 Q300 50 640 62 T1200 58 L1200 72 L0 72 Z" fill="#FFFDF8" className="dark:fill-[#181417]" />
      </svg>
    </div>
  );
};
