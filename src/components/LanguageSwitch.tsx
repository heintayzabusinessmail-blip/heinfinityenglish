import React from 'react';
import { useAuth } from '../context/AuthContext';

interface LanguageSwitchProps {
  compact?: boolean;
  className?: string;
}

export const LanguageSwitch: React.FC<LanguageSwitchProps> = ({ compact = false, className = '' }) => {
  const { language, setLanguage } = useAuth();

  return (
    <div
      role="group"
      aria-label="Language switch"
      className={`inline-flex items-center rounded-full border border-[#EFE5E3] dark:border-[#342C30] bg-[#FAF5F4] dark:bg-[#241E21] p-0.5 shrink-0 ${className}`}
    >
      <button
        type="button"
        onClick={() => void setLanguage('en')}
        aria-pressed={language === 'en'}
        style={{ minHeight: compact ? '28px' : '32px' }}
        className={`rounded-full font-semibold transition-all cursor-pointer leading-none ${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
        } ${
          language === 'en'
            ? 'bg-[#8A1F31] text-white shadow-xs'
            : 'text-[#6E6468] dark:text-[#C5B8BC] hover:text-[#1F1A1C] dark:hover:text-white'
        }`}
      >
        EN
      </button>
      <span className="text-[#D4C7C4] dark:text-[#443A3F] text-[10px] select-none px-0.5" aria-hidden="true">
        |
      </span>
      <button
        type="button"
        onClick={() => void setLanguage('my')}
        aria-pressed={language === 'my'}
        style={{ minHeight: compact ? '28px' : '32px' }}
        className={`rounded-full font-semibold transition-all cursor-pointer ${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
        } ${
          language === 'my'
            ? 'bg-[#8A1F31] text-white shadow-xs'
            : 'text-[#6E6468] dark:text-[#C5B8BC] hover:text-[#1F1A1C] dark:hover:text-white'
        }`}
      >
        မြန်မာ
      </button>
    </div>
  );
};
