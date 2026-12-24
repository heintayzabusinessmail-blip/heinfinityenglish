import React, { Suspense } from 'react';
import { getSeasonalThemeState } from '../../config/seasonalTheme';

const LazyHeroVillageInner = React.lazy(() =>
  import('./ChristmasVillage').then((m) => ({ default: m.HeroChristmasVillage }))
);
const LazyEveningSignInVillageInner = React.lazy(() =>
  import('./ChristmasVillage').then((m) => ({ default: m.EveningSignInVillage }))
);
const LazyStudentHomeVillageCardInner = React.lazy(() =>
  import('./ChristmasVillage').then((m) => ({ default: m.StudentHomeVillageCard }))
);
const LazyFooterPineRowInner = React.lazy(() =>
  import('./ChristmasVillage').then((m) => ({ default: m.FooterPineRow }))
);

export const LazyHeroChristmasVillage: React.FC = () => {
  if (!getSeasonalThemeState().isActive) return null;
  return (
    <Suspense fallback={null}>
      <LazyHeroVillageInner />
    </Suspense>
  );
};

export const LazyEveningSignInVillage: React.FC<{ className?: string }> = ({ className }) => {
  if (!getSeasonalThemeState().isActive) return null;
  return (
    <Suspense fallback={null}>
      <LazyEveningSignInVillageInner className={className} />
    </Suspense>
  );
};

export const LazyStudentHomeVillageCard: React.FC<{ language?: string }> = ({ language }) => {
  if (!getSeasonalThemeState().isActive) return null;
  return (
    <Suspense fallback={null}>
      <LazyStudentHomeVillageCardInner language={language} />
    </Suspense>
  );
};

export const LazyFooterPineRow: React.FC = () => {
  if (!getSeasonalThemeState().isActive) return null;
  return (
    <Suspense fallback={null}>
      <LazyFooterPineRowInner />
    </Suspense>
  );
};
