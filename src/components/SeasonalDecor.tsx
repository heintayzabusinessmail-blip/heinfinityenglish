import React, { useState } from 'react';
import { X } from 'lucide-react';
import { getSeasonalGreetingText, getSeasonalThemeState } from '../config/seasonalTheme';

const STUDENT_GREETING_DISMISSED_KEY = 'heinfinity_seasonal_greeting_dismissed_2026';

/**
 * Natural hand-drawn pine sprig with small red berries for the Hero top-right corner.
 * Sits behind content (pointer-events: none, aria-hidden) and never covers text or photos.
 */
export const PineSprigHeroTopRight: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 220 145"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    focusable="false"
    className={`pointer-events-none select-none print:hidden ${className}`}
  >
    {/* Main curved branch stem (slightly uneven organic stroke) */}
    <path
      d="M214 14 C178 22, 136 39, 96 63 C68 80, 44 96, 18 118"
      className="stroke-[#2F4A3A] dark:stroke-[#6C8C78]"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    {/* Secondary lower fork */}
    <path
      d="M148 36 C138 56, 126 78, 118 104"
      className="stroke-[#2F4A3A] dark:stroke-[#6C8C78]"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    {/* Secondary upper twig */}
    <path
      d="M174 26 C158 18, 140 14, 120 16"
      className="stroke-[#2F4A3A] dark:stroke-[#6C8C78]"
      strokeWidth="1.35"
      strokeLinecap="round"
    />

    {/* Uneven pine needle clusters along main branch */}
    <g className="stroke-[#2F4A3A] dark:stroke-[#6C8C78]" strokeLinecap="round" strokeWidth="1.35">
      {/* Near tip (left) */}
      <path d="M24 113 L12 103 M28 110 L21 94 M33 106 L15 119 M38 102 L32 121" />
      <path d="M46 95 L34 80 M50 92 L46 73 M54 90 L38 106 M58 86 L55 107" />
      <path d="M68 80 L55 64 M73 77 L68 57 M76 75 L61 93 M81 72 L79 92" />
      {/* Mid branch */}
      <path d="M92 65 L79 48 M98 61 L93 42 M100 60 L86 78 M106 56 L104 76" />
      <path d="M118 50 L106 33 M124 47 L121 29 M126 46 L114 63" />
      <path d="M142 38 L131 22 M152 34 L145 18 M164 29 L158 13 M182 22 L175 7 M196 18 L192 5" />
      <path d="M164 29 L158 47 M176 25 L172 44 M188 21 L186 39 M200 17 L199 34" />
    </g>

    {/* Softer secondary needles on forks */}
    <g
      className="stroke-[#2F4A3A]/80 dark:stroke-[#6C8C78]/80"
      strokeLinecap="round"
      strokeWidth="1.15"
    >
      {/* Lower fork needles */}
      <path d="M142 48 L127 49 M139 56 L154 61 M135 64 L119 66 M132 72 L147 78 M128 80 L113 84 M125 88 L139 95 M122 96 L109 102 M119 102 L128 113" />
      {/* Upper twig needles */}
      <path d="M158 20 L149 8 M148 17 L138 6 M136 16 L126 7 M128 16 L114 11 M145 17 L136 27 M133 16 L123 25" />
    </g>

    {/* Tiny berry stems */}
    <path
      d="M114 52 C110 58, 108 62, 105 65 M114 52 C116 59, 117 64, 118 68 M154 34 C150 40, 148 44, 146 47"
      className="stroke-[#2F4A3A] dark:stroke-[#6C8C78]"
      strokeWidth="1.1"
      strokeLinecap="round"
    />

    {/* Small crimson berries with subtle warm-cream highlight */}
    <g>
      <circle cx="104" cy="67" r="4.1" className="fill-[#8A1F31] dark:fill-[#C75066]" />
      <circle cx="102.7" cy="65.6" r="1.05" className="fill-[#F6E7D2]/80 dark:fill-[#F6E7D2]/55" />

      <circle cx="118" cy="70" r="3.6" className="fill-[#8A1F31] dark:fill-[#C75066]" />
      <circle cx="116.9" cy="68.8" r="0.95" className="fill-[#F6E7D2]/80 dark:fill-[#F6E7D2]/55" />

      <circle cx="112" cy="75" r="3.2" className="fill-[#8A1F31]/90 dark:fill-[#C75066]/90" />
      <circle cx="111.1" cy="74" r="0.85" className="fill-[#F6E7D2]/75 dark:fill-[#F6E7D2]/50" />

      <circle cx="145" cy="49" r="3.4" className="fill-[#8A1F31] dark:fill-[#C75066]" />
      <circle cx="143.9" cy="47.9" r="0.9" className="fill-[#F6E7D2]/80 dark:fill-[#F6E7D2]/55" />

      <circle cx="152" cy="54" r="2.8" className="fill-[#8A1F31]/90 dark:fill-[#C75066]/90" />
    </g>
  </svg>
);

/**
 * Smaller counter-balanced pine sprig for the opposite lower corner of the Hero.
 */
export const PineSprigHeroBottomLeft: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 165 105"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    focusable="false"
    className={`pointer-events-none select-none print:hidden ${className}`}
  >
    <path
      d="M8 94 C36 84, 68 70, 98 52 C118 40, 134 28, 152 14"
      className="stroke-[#2F4A3A] dark:stroke-[#6C8C78]"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
    <path
      d="M58 74 C66 56, 75 40, 84 22"
      className="stroke-[#2F4A3A] dark:stroke-[#6C8C78]"
      strokeWidth="1.35"
      strokeLinecap="round"
    />
    <g className="stroke-[#2F4A3A] dark:stroke-[#6C8C78]" strokeLinecap="round" strokeWidth="1.25">
      <path d="M145 20 L156 26 M140 24 L145 38 M134 28 L149 12 M127 33 L132 16" />
      <path d="M115 41 L126 52 M108 46 L111 62 M104 49 L115 32 M96 53 L100 36" />
      <path d="M82 61 L93 74 M74 66 L77 82 M46 79 L54 94 M34 84 L40 97 M22 88 L26 100" />
      <path d="M44 79 L36 65 M32 85 L23 72 M20 90 L12 79" />
    </g>
    <g
      className="stroke-[#2F4A3A]/80 dark:stroke-[#6C8C78]/80"
      strokeLinecap="round"
      strokeWidth="1.1"
    >
      <path d="M64 60 L51 55 M68 52 L80 51 M72 44 L59 38 M76 36 L88 34 M80 28 L71 19 M83 24 L92 17" />
    </g>
    <g>
      <circle cx="88" cy="56" r="3.5" className="fill-[#8A1F31] dark:fill-[#C75066]" />
      <circle cx="86.9" cy="54.8" r="0.9" className="fill-[#F6E7D2]/80 dark:fill-[#F6E7D2]/55" />

      <circle cx="95" cy="61" r="2.9" className="fill-[#8A1F31]/90 dark:fill-[#C75066]/90" />
      <circle cx="81" cy="62" r="2.7" className="fill-[#8A1F31]/90 dark:fill-[#C75066]/90" />
    </g>
  </svg>
);

/**
 * Small horizontal pine sprig with two red berries.
 * Used above the Sign-in card and inside the Student Home greeting card.
 */
export const PineSprigSmall: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 112 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    focusable="false"
    className={`pointer-events-none select-none print:hidden ${className}`}
  >
    {/* Slightly uneven horizontal curved stem */}
    <path
      d="M8 17 C28 14, 45 13, 56 14 C70 15, 86 13, 104 11"
      className="stroke-[#2F4A3A] dark:stroke-[#6C8C78]"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    {/* Natural uneven pine needles left side */}
    <g className="stroke-[#2F4A3A] dark:stroke-[#6C8C78]" strokeLinecap="round" strokeWidth="1.15">
      <path d="M14 16 L7 10 M16 16 L10 23 M23 15 L15 8 M25 15 L19 23 M33 14 L25 7 M35 14 L29 22 M44 14 L37 7 M45 14 L40 22" />
      {/* Right side */}
      <path d="M67 14 L74 7 M68 14 L73 22 M77 14 L85 7 M78 14 L84 22 M87 13 L95 6 M89 13 L95 20 M97 12 L105 6 M98 12 L105 18" />
    </g>
    {/* Three small clustered crimson berries in the center */}
    <circle cx="53.5" cy="13.5" r="3" className="fill-[#8A1F31] dark:fill-[#C75066]" />
    <circle cx="52.6" cy="12.5" r="0.8" className="fill-[#F6E7D2]/85 dark:fill-[#F6E7D2]/55" />

    <circle cx="59.5" cy="15.2" r="2.7" className="fill-[#8A1F31] dark:fill-[#C75066]" />
    <circle cx="58.7" cy="14.4" r="0.7" className="fill-[#F6E7D2]/80 dark:fill-[#F6E7D2]/50" />

    <circle cx="57.8" cy="10.2" r="2.2" className="fill-[#8A1F31]/90 dark:fill-[#C75066]/90" />
  </svg>
);

/**
 * Tiny corner pine sprig for the edge of Teacher Hein's circular sidebar photo.
 * Designed to rest on the outer corner rim and never overlap the face.
 */
export const PineSprigTiny: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 26 26"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    focusable="false"
    className={`pointer-events-none select-none print:hidden ${className}`}
  >
    <path
      d="M4 15 C9 11, 15 9, 22 9"
      className="stroke-[#2F4A3A] dark:stroke-[#7CA089]"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    <path
      d="M12 11 C15 14, 17 17, 19 22"
      className="stroke-[#2F4A3A] dark:stroke-[#7CA089]"
      strokeWidth="1.35"
      strokeLinecap="round"
    />
    <g className="stroke-[#2F4A3A] dark:stroke-[#7CA089]" strokeLinecap="round" strokeWidth="1.15">
      <path d="M7 13 L6 7 M11 10 L11 4 M16 9 L18 4 M20 9 L23 6" />
      <path d="M14 14 L20 14 M16 17 L22 18 M17 20 L13 22" />
    </g>
    <circle cx="12.5" cy="11.5" r="2.3" className="fill-[#8A1F31] dark:fill-[#D45B72]" />
    <circle cx="11.8" cy="10.8" r="0.6" className="fill-[#F6E7D2]/90" />
    <circle cx="16.2" cy="13.2" r="1.9" className="fill-[#8A1F31]/90 dark:fill-[#D45B72]/90" />
  </svg>
);

interface WarmLightDot {
  leftPct: number;
  topPx: number;
  sizePx: number;
  durationSec: number;
  delaySec: number;
  mobileVisible: boolean;
}

const WARM_LIGHTS: WarmLightDot[] = [
  { leftPct: 4, topPx: 10, sizePx: 5, durationSec: 5.2, delaySec: 0.0, mobileVisible: true },
  { leftPct: 11, topPx: 13, sizePx: 4, durationSec: 6.1, delaySec: 1.4, mobileVisible: false },
  { leftPct: 18, topPx: 10, sizePx: 5, durationSec: 4.8, delaySec: 0.6, mobileVisible: true },
  { leftPct: 25, topPx: 12, sizePx: 4, durationSec: 5.9, delaySec: 2.1, mobileVisible: false },
  { leftPct: 33, topPx: 10, sizePx: 5, durationSec: 5.4, delaySec: 0.9, mobileVisible: true },
  { leftPct: 41, topPx: 13, sizePx: 4, durationSec: 6.4, delaySec: 2.8, mobileVisible: false },
  { leftPct: 49, topPx: 10, sizePx: 5, durationSec: 4.9, delaySec: 1.7, mobileVisible: true },
  { leftPct: 57, topPx: 12, sizePx: 4, durationSec: 5.7, delaySec: 0.3, mobileVisible: false },
  { leftPct: 65, topPx: 10, sizePx: 5, durationSec: 6.0, delaySec: 2.3, mobileVisible: true },
  { leftPct: 73, topPx: 13, sizePx: 4, durationSec: 5.1, delaySec: 1.1, mobileVisible: false },
  { leftPct: 81, topPx: 10, sizePx: 5, durationSec: 6.3, delaySec: 3.0, mobileVisible: true },
  { leftPct: 88, topPx: 12, sizePx: 4, durationSec: 4.7, delaySec: 0.8, mobileVisible: false },
  { leftPct: 95, topPx: 10, sizePx: 5, durationSec: 5.8, delaySec: 2.0, mobileVisible: true },
];

/**
 * Thin row of small warm light dots tucked calmly beneath the homepage menu bar.
 * Glows very slowly (>= 4.7s). Static when prefers-reduced-motion is enabled.
 * Shows fewer lights on 390px phone screens and never causes sideways scroll.
 */
export const SeasonalWarmLightsRow: React.FC<{ language?: string }> = ({ language }) => {
  const { isActive, phase } = getSeasonalThemeState();
  if (!isActive) return null;

  const greetingText = getSeasonalGreetingText(language, phase);

  return (
    <div className="w-full overflow-hidden print:hidden">
      <div className="max-w-[1200px] mx-auto px-3 sm:px-6 lg:px-8">
        <div
          aria-hidden="true"
          className="relative w-full h-5 sm:h-6 pointer-events-none select-none overflow-hidden"
        >
          {/* Thin natural gently draped hairline wire */}
          <svg
            viewBox="0 0 1200 22"
            preserveAspectRatio="none"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            focusable="false"
            className="absolute inset-0 w-full h-full"
          >
            <path
              d="M0 6 Q150 15 300 8 T600 9 T900 8 T1200 6"
              className="stroke-[#2F4A3A]/28 dark:stroke-[#6C8C78]/28"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
              strokeLinecap="round"
            />
          </svg>

          {/* Perfectly round warm light dots along the wire */}
          {WARM_LIGHTS.map((light, idx) => (
            <span
              key={idx}
              className={`${light.mobileVisible ? 'inline-flex' : 'hidden sm:inline-flex'} hq-seasonal-light absolute -translate-x-1/2 items-center justify-center`}
              style={{
                left: `${light.leftPct}%`,
                top: `${light.topPx}px`,
                width: `${light.sizePx + 6}px`,
                height: `${light.sizePx + 6}px`,
                animationDuration: `${light.durationSec}s`,
                animationDelay: `${light.delaySec}s`,
              }}
            >
              {/* Soft outer warm halo (no gradients, calm translucent ring) */}
              <span
                className="absolute inset-0 rounded-full bg-[#FFD23F]/28 dark:bg-[#DFB84F]/16"
              />
              {/* Crisp small warm yellow dot with subtle warm cream center */}
              <span
                className="relative rounded-full bg-[#FFD23F] dark:bg-[#DFB84F] flex items-center justify-center"
                style={{ width: `${light.sizePx}px`, height: `${light.sizePx}px` }}
              >
                <span className="w-[2px] h-[2px] rounded-full bg-[#F6E7D2]" />
              </span>
            </span>
          ))}
        </div>

        {/* Quiet seasonal greeting line (follows EN / MY toggle, exact wording, no slogans) */}
        <p className="text-center text-xs sm:text-[13px] text-[#2F4A3A] dark:text-[#C4D4CA] pb-2 pt-0.5 leading-relaxed">
          {greetingText}
        </p>
      </div>
    </div>
  );
};

/**
 * Small dismissible greeting card for Student Home only.
 * Stays closed on the device via localStorage. Uses zero Firestore calls.
 */
export const StudentSeasonalGreetingCard: React.FC<{ language?: string }> = ({ language }) => {
  const { isActive, phase } = getSeasonalThemeState();
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(STUDENT_GREETING_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (!isActive || dismissed) return null;

  const greetingText = getSeasonalGreetingText(language, phase);

  const handleClose = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(STUDENT_GREETING_DISMISSED_KEY, '1');
    } catch {
      // Ignore private-mode storage errors
    }
  };

  return (
    <div className="print:hidden rounded-2xl border border-[#E6D5BE] dark:border-[#38312C] bg-[#F6E7D2]/65 dark:bg-[#231E1C] px-4 py-3.5 sm:px-5 sm:py-4 flex items-start justify-between gap-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3.5 min-w-0">
        <PineSprigSmall className="w-20 h-5 sm:w-24 sm:h-6 shrink-0" />
        <p className="text-[13px] sm:text-sm text-[#1F1A1C] dark:text-[#F4EDEF] leading-relaxed">
          {greetingText}
        </p>
      </div>
      <button
        type="button"
        onClick={handleClose}
        aria-label="Close seasonal greeting"
        title="Close"
        className="w-9 h-9 -mr-1 -mt-1 rounded-xl flex items-center justify-center text-[#5E5450] dark:text-[#B4A9AD] hover:bg-[#2F4A3A]/10 dark:hover:bg-white/10 hover:text-[#1F1A1C] dark:hover:text-white transition-colors shrink-0 cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
