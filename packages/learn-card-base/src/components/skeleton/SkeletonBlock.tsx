import React from 'react';

type SkeletonBlockProps = {
    /** Size and shape, e.g. `h-5 w-32 rounded-md` or `h-[60px] w-[60px] rounded-full`. */
    className?: string;
};

/** A pulsing placeholder for a value that is still loading. Decorative, so hidden from assistive tech. */
export const SkeletonBlock: React.FC<SkeletonBlockProps> = ({ className = '' }) => (
    <span
        aria-hidden="true"
        data-testid="skeleton-block"
        className={`block animate-pulse motion-reduce:animate-none bg-grayscale-200 ${className}`}
    />
);

export default SkeletonBlock;
