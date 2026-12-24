import React from 'react';
import { getSeasonalGreetingText, getSeasonalThemeState } from '../../config/seasonalTheme';
import { useSeasonalTabVisibilityPause } from './useSeasonalMotion';

/**
 * Shared palette (flat solid colours + 2-3 shades for storybook depth; no gradients, no neon):
 * Brand: Crimson #8A1F31, Yellow #FFD23F, Soft Pink #FFF2EC
 * Seasonal: Pine #1F5B45, Fresh Green #4E9B6E, Berry Red #C8323F,
 *           Warm Gold #F2B441, Night Blue #1E3354, Snow #FFFDF8
 */

type BulbColorKey = 'red' | 'gold' | 'green' | 'blue';

interface GarlandBulb {
  x: number;
  y: number;
  color: BulbColorKey;
  tilt: number;
  duration: string;
  delay: string;
}

const BULB_PALETTE: Record<BulbColorKey, { fill: string; shade: string; darkFill: string; shine: string }> = {
  red: { fill: '#C8323F', shade: '#A1222E', darkFill: '#D94B57', shine: '#FFF2EC' },
  gold: { fill: '#F2B441', shade: '#D49526', darkFill: '#F5C45E', shine: '#FFFDF8' },
  green: { fill: '#4E9B6E', shade: '#337651', darkFill: '#5FB381', shine: '#EDF8F1' },
  blue: { fill: '#1E3354', shade: '#14233C', darkFill: '#4977B5', shine: '#E6EFFA' },
};

const DESKTOP_BULBS: GarlandBulb[] = [
  { x: 46, y: 17, color: 'red', tilt: -7, duration: '3.8s', delay: '0s' },
  { x: 118, y: 27, color: 'gold', tilt: -3, duration: '4.2s', delay: '0.45s' },
  { x: 196, y: 29, color: 'green', tilt: 2, duration: '4.6s', delay: '0.9s' },
  { x: 268, y: 19, color: 'blue', tilt: 6, duration: '4.0s', delay: '1.35s' },
  { x: 348, y: 16, color: 'gold', tilt: -6, duration: '4.4s', delay: '1.8s' },
  { x: 424, y: 27, color: 'red', tilt: -2, duration: '3.9s', delay: '2.25s' },
  { x: 504, y: 29, color: 'blue', tilt: 3, duration: '4.7s', delay: '2.7s' },
  { x: 576, y: 18, color: 'green', tilt: 6, duration: '4.1s', delay: '3.15s' },
  { x: 652, y: 16, color: 'red', tilt: -5, duration: '4.5s', delay: '0.3s' },
  { x: 730, y: 27, color: 'green', tilt: -2, duration: '3.7s', delay: '0.8s' },
  { x: 808, y: 29, color: 'gold', tilt: 2, duration: '4.3s', delay: '1.25s' },
  { x: 882, y: 18, color: 'red', tilt: 6, duration: '4.8s', delay: '1.7s' },
  { x: 960, y: 17, color: 'blue', tilt: -5, duration: '4.0s', delay: '2.15s' },
  { x: 1044, y: 28, color: 'gold', tilt: 0, duration: '4.4s', delay: '2.6s' },
  { x: 1134, y: 20, color: 'green', tilt: 5, duration: '3.9s', delay: '3.05s' },
];

const MOBILE_BULBS: GarlandBulb[] = [
  { x: 34, y: 19, color: 'red', tilt: -6, duration: '4.0s', delay: '0s' },
  { x: 94, y: 31, color: 'gold', tilt: -2, duration: '4.4s', delay: '0.6s' },
  { x: 158, y: 23, color: 'green', tilt: 5, duration: '3.8s', delay: '1.2s' },
  { x: 210, y: 15, color: 'blue', tilt: -3, duration: '4.6s', delay: '1.8s' },
  { x: 266, y: 26, color: 'red', tilt: -1, duration: '4.1s', delay: '2.4s' },
  { x: 326, y: 31, color: 'gold', tilt: 3, duration: '4.5s', delay: '3.0s' },
  { x: 382, y: 19, color: 'green', tilt: 6, duration: '3.9s', delay: '0.9s' },
];

const SIDEBAR_BULBS: GarlandBulb[] = [
  { x: 22, y: 12, color: 'red', tilt: -7, duration: '3.8s', delay: '0s' },
  { x: 64, y: 20, color: 'gold', tilt: -3, duration: '4.3s', delay: '0.7s' },
  { x: 110, y: 23, color: 'green', tilt: 0, duration: '4.7s', delay: '1.4s' },
  { x: 156, y: 20, color: 'blue', tilt: 3, duration: '4.1s', delay: '2.1s' },
  { x: 198, y: 12, color: 'red', tilt: 7, duration: '4.5s', delay: '2.8s' },
];

const BulbGlyph: React.FC<{ bulb: GarlandBulb; scale?: number }> = ({ bulb, scale = 1 }) => {
  const pal = BULB_PALETTE[bulb.color];
  return (
    <g transform={`translate(${bulb.x}, ${bulb.y}) rotate(${bulb.tilt}) scale(${scale})`}>
      {/* Tiny socket */}
      <rect x="-2.4" y="-1.5" width="4.8" height="3.8" rx="1" fill="#1F5B45" />
      <rect x="-1.6" y="-3" width="3.2" height="1.8" rx="0.6" fill="#143D2E" />
      {/* Animated bulb body (flat shades, no neon blur) */}
      <g
        className="hq-seasonal-bulb"
        style={{ animationDuration: bulb.duration, animationDelay: bulb.delay }}
      >
        <path
          d="M-3.5 3.6 C-5.1 7.2 -4.2 13.4 0 14.4 C4.2 13.4 5.1 7.2 3.5 3.6 C2.4 2.1 -2.4 2.1 -3.5 3.6 Z"
          fill={pal.fill}
          className={bulb.color === 'blue' ? 'dark:fill-[#4977B5]' : ''}
        />
        {/* Quiet shading crescent on right edge */}
        <path
          d="M1.2 3.5 C3.1 6.5 2.8 11.4 0 13.7 C3.3 12.6 4.4 7.3 3.1 3.9 Z"
          fill={pal.shade}
          opacity="0.45"
        />
        {/* Crisp matte highlight dot */}
        <ellipse cx="-1.5" cy="7.2" rx="1.15" ry="2.1" fill={pal.shine} opacity="0.65" />
      </g>
    </g>
  );
};

const WirePineCluster: React.FC<{ x: number; y: number; flip?: boolean; scale?: number }> = ({
  x,
  y,
  flip = false,
  scale = 1,
}) => (
  <g transform={`translate(${x}, ${y}) scale(${flip ? -scale : scale}, ${scale})`}>
    <path
      d="M0 0 C5 -4 11 -5 16 -2 C11 0 6 1 0 0 Z"
      fill="#1F5B45"
    />
    <path
      d="M1 1 C6 4 12 6 17 4 C12 2 7 0 1 1 Z"
      fill="#4E9B6E"
    />
    <path
      d="M-1 0 C-6 -3 -10 -3 -14 -1 C-10 1 -5 1 -1 0 Z"
      fill="#1F5B45"
    />
  </g>
);

/**
 * Top string of colourful storybook bulbs hanging in soft scalloped curves
 * beneath the homepage menu bar, with pine leaves along the wire and the
 * seasonal greeting line following the EN / မြန်မာ switch.
 */
export const HomepageBulbGarland: React.FC<{ language?: string }> = ({ language }) => {
  useSeasonalTabVisibilityPause();
  const state = getSeasonalThemeState();
  if (!state.isActive) return null;

  const greetingText = getSeasonalGreetingText(language, state.phase);

  return (
    <div className="w-full overflow-hidden print:hidden bg-[#FFF2EC]/55 dark:bg-[#191518] border-b border-[#EFE5E3]/70 dark:border-[#2E272B]/80">
      {/* Desktop & tablet scalloped bulb garland (15 bulbs across 4 soft curves) */}
      <div className="hidden sm:block max-w-[1200px] mx-auto px-3" aria-hidden="true">
        <svg
          viewBox="0 0 1200 48"
          width="1200"
          height="48"
          className="w-full h-10 md:h-11 pointer-events-none select-none overflow-visible"
          preserveAspectRatio="xMidYMin meet"
        >
          {/* Draped dark pine wire */}
          <path
            d="M0 4 Q150 42 302 6 Q452 42 604 6 Q756 42 908 6 Q1054 42 1200 5"
            fill="none"
            stroke="#1F5B45"
            strokeWidth="2"
            strokeLinecap="round"
            className="dark:stroke-[#4E9B6E]"
          />
          {/* Small hand-drawn pine leaf clusters tucked along the wire */}
          {[82, 156, 232, 304, 386, 464, 540, 606, 690, 768, 845, 910, 1002, 1090].map((px, i) => (
            <WirePineCluster
              key={px}
              x={px}
              y={i % 4 === 3 ? 8 : i % 2 === 0 ? 22 : 27}
              flip={i % 2 === 1}
              scale={0.85}
            />
          ))}
          {DESKTOP_BULBS.map((b, idx) => (
            <BulbGlyph key={idx} bulb={b} />
          ))}
        </svg>
      </div>

      {/* Phone 390px simplified garland (7 bulbs across 2 curves) */}
      <div className="sm:hidden w-full px-1" aria-hidden="true">
        <svg
          viewBox="0 0 420 50"
          width="420"
          height="50"
          className="w-full h-10 pointer-events-none select-none overflow-visible"
          preserveAspectRatio="xMidYMin meet"
        >
          <path
            d="M0 5 Q106 46 210 11 Q314 46 420 6"
            fill="none"
            stroke="#1F5B45"
            strokeWidth="2.1"
            strokeLinecap="round"
            className="dark:stroke-[#4E9B6E]"
          />
          <WirePineCluster x={64} y={26} scale={0.8} />
          <WirePineCluster x={130} y={28} flip scale={0.8} />
          <WirePineCluster x={210} y={12} scale={0.85} />
          <WirePineCluster x={295} y={29} scale={0.8} />
          <WirePineCluster x={356} y={25} flip scale={0.8} />
          {MOBILE_BULBS.map((b, idx) => (
            <BulbGlyph key={idx} bulb={b} scale={1.05} />
          ))}
        </svg>
      </div>

      {/* Quiet centered seasonal greeting (exact EN / MY text, WCAG AA contrast) */}
      <div className="max-w-[1200px] mx-auto px-5 sm:px-8 pb-2.5 pt-0.5 text-center">
        <p className="text-xs sm:text-[13px] font-medium text-[#1F5B45] dark:text-[#E8DFD1] leading-relaxed">
          {greetingText}
        </p>
      </div>
    </div>
  );
};

/**
 * Compact scalloped bulb string under the sidebar logo (Student, Teacher, and Owner).
 */
export const SidebarBulbGarland: React.FC<{ className?: string }> = ({ className = '' }) => {
  useSeasonalTabVisibilityPause();
  const state = getSeasonalThemeState();
  if (!state.isActive) return null;

  return (
    <div
      aria-hidden="true"
      className={`px-3 pb-1.5 -mt-1 pointer-events-none select-none print:hidden ${className}`}
    >
      <svg viewBox="0 0 220 38" width="220" height="38" className="w-full h-8 overflow-visible">
        <path
          d="M2 5 Q110 34 218 5"
          fill="none"
          stroke="#1F5B45"
          strokeWidth="1.6"
          strokeLinecap="round"
          className="dark:stroke-[#4E9B6E]"
        />
        <WirePineCluster x={44} y={16} scale={0.62} />
        <WirePineCluster x={110} y={21} flip scale={0.65} />
        <WirePineCluster x={176} y={16} scale={0.62} />
        {SIDEBAR_BULBS.map((b, idx) => (
          <BulbGlyph key={idx} bulb={b} scale={0.78} />
        ))}
      </svg>
    </div>
  );
};

/**
 * Small hand-drawn pine tree on a snow mound for empty bottom space of the Student sidebar.
 */
export const SidebarPineTree: React.FC<{ className?: string }> = ({ className = '' }) => {
  const state = getSeasonalThemeState();
  if (!state.isActive) return null;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none print:hidden flex justify-center pt-3 pb-1 ${className}`}
    >
      <svg viewBox="0 0 110 74" width="110" height="74" className="w-24 h-16">
        {/* Soft snow hill */}
        <path
          d="M8 70 Q55 56 102 70 Z"
          fill="#F5EFE6"
          className="dark:fill-[#263B59]"
        />
        <path
          d="M16 70 Q55 61 94 70 Z"
          fill="#FFFDF8"
          className="dark:fill-[#334E75]"
        />
        {/* Trunk */}
        <path d="M51 56 L59 56 L58 66 L52 66 Z" fill="#6F442B" />
        {/* Organic uneven tiered pine boughs */}
        <path d="M55 34 L31 58 Q45 55 55 58 Q66 55 80 57 Z" fill="#1F5B45" />
        <path d="M55 21 L36 43 Q48 41 55 43 Q64 40 74 42 Z" fill="#2A6F55" />
        <path d="M55 10 L42 29 Q50 27 55 29 Q62 27 68 28 Z" fill="#4E9B6E" />
        {/* Tiny snow tufts on boughs */}
        <path d="M44 27 Q51 24 58 26" stroke="#FFFDF8" strokeWidth="2" strokeLinecap="round" fill="none" />
        <path d="M38 41 Q47 38 54 40" stroke="#FFFDF8" strokeWidth="2" strokeLinecap="round" fill="none" />
        {/* 4 small colourful storybook baubles */}
        <circle cx="49" cy="36" r="2.6" fill="#C8323F" />
        <circle cx="62" cy="48" r="2.6" fill="#F2B441" />
        <circle cx="45" cy="51" r="2.3" fill="#1E3354" className="dark:fill-[#6898D6]" />
        <circle cx="58" cy="24" r="2.1" fill="#C8323F" />
        {/* Small flat gold star */}
        <path
          d="M55 4 L56.6 8 L60.8 8.3 L57.5 11 L58.6 15 L55 12.7 L51.4 15 L52.5 11 L49.2 8.3 L53.4 8 Z"
          fill="#F2B441"
        />
      </svg>
    </div>
  );
};

/**
 * Small hand-drawn pine wreath with 3 red berries around the OUTSIDE of Teacher Hein's
 * circular photo. Leaves the entire interior open so his face is never covered. No Santa hat.
 */
export const PineWreathRing: React.FC<{ className?: string }> = ({ className = '' }) => {
  const state = getSeasonalThemeState();
  if (!state.isActive) return null;

  return (
    <svg
      viewBox="0 0 100 100"
      width="100"
      height="100"
      aria-hidden="true"
      className={`pointer-events-none select-none print:hidden ${className}`}
      fill="none"
    >
      {/* Base outer wreath ring (radius 44, completely outside the ~38px inner avatar circle) */}
      <circle
        cx="50"
        cy="50"
        r="43.5"
        stroke="#1F5B45"
        strokeWidth="3.8"
        strokeDasharray="10 4 13 3"
        strokeLinecap="round"
        className="dark:stroke-[#3A7F58]"
      />
      {/* Natural pine needle tufts around the outside perimeter */}
      {[0, 30, 62, 95, 128, 160, 192, 224, 256, 288, 322].map((deg, idx) => (
        <g key={deg} transform={`rotate(${deg} 50 50)`}>
          <path
            d="M49 5.5 C46 2.5 42 3.2 40 5.5 C43.5 6.8 46.8 7 49 5.5 Z"
            fill={idx % 2 === 0 ? '#1F5B45' : '#4E9B6E'}
          />
          <path
            d="M51 5.5 C54.5 2.2 58.2 3.4 60 5.8 C56.5 6.8 53.2 7 51 5.5 Z"
            fill={idx % 2 === 0 ? '#4E9B6E' : '#1F5B45'}
          />
        </g>
      ))}
      {/* Exactly 3 berry red berries clustered cleanly on the outer bottom-right rim */}
      <circle cx="79.5" cy="76.5" r="4.1" fill="#C8323F" />
      <circle cx="85" cy="69.5" r="3.6" fill="#C8323F" />
      <circle cx="72" cy="82.5" r="3.5" fill="#A62531" />
      {/* Tiny matte specular dots on the 3 berries */}
      <circle cx="78.4" cy="75.3" r="1.1" fill="#FFF2EC" opacity="0.8" />
      <circle cx="84.1" cy="68.5" r="1" fill="#FFF2EC" opacity="0.8" />
      <circle cx="71.1" cy="81.6" r="0.9" fill="#FFF2EC" opacity="0.75" />
    </svg>
  );
};

/**
 * Small sculpted snow cap perched lightly along the top edge of main homepage buttons.
 */
export const ButtonSnowCap: React.FC<{ className?: string }> = ({ className = '' }) => {
  const state = getSeasonalThemeState();
  if (!state.isActive) return null;

  return (
    <svg
      viewBox="0 0 120 14"
      width="120"
      height="14"
      aria-hidden="true"
      preserveAspectRatio="none"
      className={`pointer-events-none select-none print:hidden absolute -top-[4px] left-2 right-2 h-[9px] w-[calc(100%-1rem)] ${className}`}
    >
      <path
        d="M2 7 C12 2 24 2 35 5.5 C46 9 54 3 68 3.2 C82 3.4 90 8.5 102 5 C110 2.8 115 3.8 118 7 C115 9.8 106 10.5 96 8.5 C86 6.8 78 12.2 65 9.8 C54 7.8 45 12 33 9.2 C22 6.8 12 10.2 2 7 Z"
        fill="#EAE1D5"
        className="dark:fill-[#CBD6E6]"
      />
      <path
        d="M3 6 C13 1.2 25 1.4 36 4.8 C47 8 55 2 69 2.2 C82 2.4 91 7.4 103 4 C110 2 115 3 117 6 C113 8 105 8.5 96 6.8 C85 5.2 77 10 65 8 C54 6 45 9.6 33 7.2 C22 5.2 12 8.2 3 6 Z"
        fill="#FFFDF8"
      />
    </svg>
  );
};

/**
 * Hanging storybook ornament on the corner of each homepage course card.
 * 4 distinct colours & flat geometric patterns; swings gently once on laptop card hover.
 */
export const CourseCardOrnament: React.FC<{ variant: number }> = ({ variant }) => {
  const state = getSeasonalThemeState();
  if (!state.isActive) return null;

  const styleIdx = Math.abs(variant) % 4;

  return (
    <span
      aria-hidden="true"
      className="hq-card-ornament pointer-events-none select-none print:hidden absolute -top-2 right-3.5 z-10 block origin-top"
    >
      <svg viewBox="0 0 32 42" width="32" height="42" className="w-7 h-9 overflow-visible">
        {/* Short warm gold hanging thread */}
        <line x1="16" y1="0" x2="16" y2="11" stroke="#D49526" strokeWidth="1.4" strokeLinecap="round" />
        {/* Tiny pine leaf accent at the cap */}
        <path d="M16 11 C11 8 7 9 5 11.5 C9 12.5 12.5 12.5 16 11 Z" fill="#1F5B45" />
        <path d="M16 11 C21 8 25 9 27 11.5 C23 12.5 19.5 12.5 16 11 Z" fill="#4E9B6E" />
        {/* Gold cap */}
        <rect x="12.5" y="10.2" width="7" height="3.6" rx="1.2" fill="#F2B441" />

        {styleIdx === 0 && (
          <>
            {/* Berry red round ornament with gold band and snow dots */}
            <circle cx="16" cy="24.5" r="10.8" fill="#C8323F" />
            <path d="M21 15.2 A10.8 10.8 0 0 1 21 33.8 A8.5 10.8 0 0 0 21 15.2 Z" fill="#A1222E" opacity="0.5" />
            <rect x="5.6" y="22.3" width="20.8" height="4.4" rx="2" fill="#F2B441" />
            <circle cx="10.5" cy="24.5" r="1.2" fill="#FFFDF8" />
            <circle cx="16" cy="24.5" r="1.2" fill="#FFFDF8" />
            <circle cx="21.5" cy="24.5" r="1.2" fill="#FFFDF8" />
            <circle cx="12" cy="18.8" r="1.5" fill="#FFF2EC" opacity="0.65" />
          </>
        )}

        {styleIdx === 1 && (
          <>
            {/* Pine green plump oval ornament with snow chevron */}
            <ellipse cx="16" cy="25.2" rx="9.8" ry="11.4" fill="#1F5B45" />
            <ellipse cx="18.2" cy="25.2" rx="6.6" ry="10.4" fill="#174534" opacity="0.35" />
            <path
              d="M7.5 24 L11.5 21 L16 25 L20.5 21 L24.5 24"
              fill="none"
              stroke="#FFFDF8"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="16" cy="29.8" r="1.6" fill="#F2B441" />
            <circle cx="12" cy="18.5" r="1.4" fill="#A6D9B8" opacity="0.7" />
          </>
        )}

        {styleIdx === 2 && (
          <>
            {/* Warm gold bauble with crimson stripes */}
            <circle cx="16" cy="24.5" r="10.6" fill="#F2B441" />
            <path d="M12.2 14.7 Q10 24.5 12.2 34.3" fill="none" stroke="#8A1F31" strokeWidth="2.1" />
            <path d="M19.8 14.7 Q22 24.5 19.8 34.3" fill="none" stroke="#8A1F31" strokeWidth="2.1" />
            <path
              d="M16 21 L17 23.5 L19.6 24.5 L17 25.5 L16 28 L15 25.5 L12.4 24.5 L15 23.5 Z"
              fill="#FFFDF8"
            />
          </>
        )}

        {styleIdx === 3 && (
          <>
            {/* Night blue storybook teardrop ornament with snow & gold stars */}
            <path
              d="M16 13.6 C22.5 14 26 20 24.8 26.8 C23.8 32.5 19.5 36.6 16 37.6 C12.5 36.6 8.2 32.5 7.2 26.8 C6 20 9.5 14 16 13.6 Z"
              fill="#1E3354"
              className="dark:fill-[#2C4B78]"
            />
            <circle cx="12.5" cy="22" r="1.4" fill="#FFD23F" />
            <circle cx="19.5" cy="24" r="1.2" fill="#FFFDF8" />
            <circle cx="15.5" cy="29.5" r="1.4" fill="#FFD23F" />
            <circle cx="19" cy="18.5" r="1" fill="#FFFDF8" opacity="0.8" />
          </>
        )}
      </svg>
    </span>
  );
};

/**
 * Soft storybook snow drift divider used in 2 places only on the homepage.
 */
export const SnowSectionDivider: React.FC<{ variant?: 'a' | 'b' }> = ({ variant = 'a' }) => {
  const state = getSeasonalThemeState();
  if (!state.isActive) return null;

  const backPath =
    variant === 'a'
      ? 'M0 20 Q220 2 460 15 T920 11 T1200 18 L1200 28 L0 28 Z'
      : 'M0 16 Q260 26 540 10 T1020 19 L1200 13 L1200 28 L0 28 Z';
  const frontPath =
    variant === 'a'
      ? 'M0 24 Q280 9 580 20 T1200 16 L1200 28 L0 28 Z'
      : 'M0 22 Q320 6 660 19 T1200 19 L1200 28 L0 28 Z';

  return (
    <div aria-hidden="true" className="w-full overflow-hidden pointer-events-none select-none print:hidden -mb-1">
      <svg
        viewBox="0 0 1200 28"
        width="1200"
        height="28"
        preserveAspectRatio="none"
        className="w-full h-5 sm:h-6 block"
      >
        <path d={backPath} fill="#EFE5DC" className="dark:fill-[#232D3E]" />
        <path d={frontPath} fill="#FFFDF8" className="dark:fill-[#1A2230]" />
      </svg>
    </div>
  );
};

/**
 * Small hand-drawn pine sprig with 2 tiny berries next to page titles on allowed Student pages.
 */
export const PageTitleSprig: React.FC<{ className?: string }> = ({ className = '' }) => {
  const state = getSeasonalThemeState();
  if (!state.isActive) return null;

  return (
    <svg
      viewBox="0 0 46 22"
      width="46"
      height="22"
      aria-hidden="true"
      className={`inline-block shrink-0 pointer-events-none select-none print:hidden ${className}`}
      fill="none"
    >
      <path
        d="M3 14 C13 11 26 9.5 41 11.5"
        stroke="#1F5B45"
        strokeWidth="1.8"
        strokeLinecap="round"
        className="dark:stroke-[#4E9B6E]"
      />
      <path d="M12 12 L7 5.5 M18 11 L13 4 M25 10.5 L21 4 M32 10.5 L29 5 M38 11 L36 6.5" stroke="#1F5B45" strokeWidth="1.5" strokeLinecap="round" className="dark:stroke-[#4E9B6E]" />
      <path d="M11 12.5 L8 18.5 M18 11.5 L16 18 M26 11 L25 17.5 M34 11.5 L34 17" stroke="#4E9B6E" strokeWidth="1.4" strokeLinecap="round" className="dark:stroke-[#68B286]" />
      <circle cx="21.5" cy="11.2" r="2.3" fill="#C8323F" />
      <circle cx="25.5" cy="13.2" r="2" fill="#C8323F" />
      <circle cx="21" cy="10.5" r="0.6" fill="#FFFDF8" opacity="0.85" />
    </svg>
  );
};

interface SnowFlakeSpec {
  left: string;
  size: number;
  duration: string;
  delay: string;
  opacity: number;
  mobileVisible: boolean;
}

/**
 * 22 gentle snowflakes on desktop (<= 25 cap), 10 on phone (390px).
 * Kept strictly in the hero background layer (z-0, pointer-events-none) so snow never crosses over forms.
 */
const HERO_SNOWFLAKES: SnowFlakeSpec[] = [
  { left: '4%', size: 4, duration: '14s', delay: '-2s', opacity: 0.72, mobileVisible: true },
  { left: '11%', size: 6, duration: '17s', delay: '-8s', opacity: 0.6, mobileVisible: false },
  { left: '17%', size: 3.5, duration: '12.5s', delay: '-4s', opacity: 0.78, mobileVisible: true },
  { left: '23%', size: 5, duration: '16s', delay: '-11s', opacity: 0.65, mobileVisible: false },
  { left: '29%', size: 4, duration: '13.5s', delay: '-1s', opacity: 0.7, mobileVisible: true },
  { left: '35%', size: 5.5, duration: '18.5s', delay: '-9s', opacity: 0.55, mobileVisible: false },
  { left: '41%', size: 3.5, duration: '15s', delay: '-6s', opacity: 0.72, mobileVisible: true },
  { left: '47%', size: 6, duration: '19s', delay: '-13s', opacity: 0.58, mobileVisible: false },
  { left: '52%', size: 4, duration: '13s', delay: '-3s', opacity: 0.74, mobileVisible: true },
  { left: '58%', size: 5, duration: '16.5s', delay: '-10s', opacity: 0.62, mobileVisible: false },
  { left: '63%', size: 3.5, duration: '14.5s', delay: '-5s', opacity: 0.75, mobileVisible: true },
  { left: '68%', size: 6, duration: '18s', delay: '-14s', opacity: 0.58, mobileVisible: false },
  { left: '73%', size: 4.5, duration: '12.8s', delay: '-2.5s', opacity: 0.76, mobileVisible: true },
  { left: '78%', size: 3.5, duration: '15.5s', delay: '-7.5s', opacity: 0.66, mobileVisible: false },
  { left: '83%', size: 5.5, duration: '17.5s', delay: '-12s', opacity: 0.64, mobileVisible: true },
  { left: '88%', size: 4, duration: '13.8s', delay: '-4.2s', opacity: 0.74, mobileVisible: false },
  { left: '92%', size: 5, duration: '16.2s', delay: '-9.4s', opacity: 0.68, mobileVisible: true },
  { left: '96%', size: 3.5, duration: '14.2s', delay: '-1.8s', opacity: 0.72, mobileVisible: true },
  { left: '8%', size: 4.5, duration: '15.8s', delay: '-6.5s', opacity: 0.56, mobileVisible: false },
  { left: '44%', size: 4, duration: '17.2s', delay: '-11.5s', opacity: 0.55, mobileVisible: false },
  { left: '66%', size: 4.5, duration: '14.8s', delay: '-3.5s', opacity: 0.6, mobileVisible: false },
  { left: '85%', size: 3.5, duration: '18.2s', delay: '-8.2s', opacity: 0.58, mobileVisible: false },
];

export const HeroSnowfall: React.FC = () => {
  useSeasonalTabVisibilityPause();
  const state = getSeasonalThemeState();
  if (!state.isActive) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none print:hidden absolute inset-0 z-0 overflow-hidden"
    >
      {HERO_SNOWFLAKES.map((flake, idx) => (
        <span
          key={idx}
          className={`hq-seasonal-flake absolute -top-3 rounded-full bg-[#FFFDF8] dark:bg-[#E7EEF8] shadow-[0_0_0_1px_rgba(200,185,175,0.28)] dark:shadow-none ${
            flake.mobileVisible ? 'block' : 'hidden sm:block'
          }`}
          style={{
            left: flake.left,
            width: `${flake.size}px`,
            height: `${flake.size}px`,
            opacity: flake.opacity,
            animationDuration: flake.duration,
            animationDelay: flake.delay,
          }}
        />
      ))}
    </div>
  );
};
