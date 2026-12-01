import React from 'react';

import { SkeletonBlock } from 'learn-card-base/components/skeleton/SkeletonBlock';

/**
 * Stands in for the dashboard hero (the "Get started" checklist or the current-goal card) while
 * what it depends on is still loading, so neither card shows up and then swaps.
 */
const HeroCardSkeleton: React.FC = () => (
    <section
        aria-busy="true"
        data-testid="hero-skeleton"
        className="relative overflow-hidden rounded-[20px] p-6 desktop:p-8 bg-white border border-grayscale-200 shadow-soft-bottom"
    >
        <SkeletonBlock className="h-[12px] w-24 rounded-md" />
        <SkeletonBlock className="mt-3 h-[28px] w-3/4 max-w-[320px] rounded-md" />
        <SkeletonBlock className="mt-3 h-[14px] w-full max-w-[420px] rounded-md" />
        <SkeletonBlock className="mt-2 h-[14px] w-2/3 max-w-[300px] rounded-md" />
        <SkeletonBlock className="mt-5 h-[44px] w-full desktop:w-40 rounded-[20px]" />
    </section>
);

export default HeroCardSkeleton;
