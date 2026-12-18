import React from 'react';
import { History, Lightbulb } from 'lucide-react';
import type { PassportCategoryId } from './dataSharingModel';

const svgProps = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
};

/**
 * Passport category icons matching Amy's Data Sharing reference (demo/passport/*.svg),
 * plus Lucide Lightbulb for Skills and History for Learning History.
 */
export const PassportCategoryIcon: React.FC<{
    id: PassportCategoryId;
    className?: string;
}> = ({ id, className = 'w-4 h-4 shrink-0' }) => {
    switch (id) {
        case 'badges':
            return (
                <svg {...svgProps} className={className}>
                    <path d="M12 2l2.4 4.86L20 7.7l-4 3.9.94 5.5L12 14.5l-4.94 2.6.94-5.5-4-3.9 5.6-.84L12 2z" />
                </svg>
            );
        case 'achievements':
            return (
                <svg {...svgProps} className={className}>
                    <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
                    <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
                    <path d="M4 22h16" />
                    <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
                    <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
                    <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
                </svg>
            );
        case 'studies':
            return (
                <svg {...svgProps} className={className}>
                    <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                    <path d="M6 12v5c3 3 9 3 12 0v-5" />
                </svg>
            );
        case 'portfolio':
            return (
                <svg {...svgProps} className={className}>
                    <path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                    <rect width="20" height="14" x="2" y="6" rx="2" />
                </svg>
            );
        case 'assistance':
            return (
                <svg {...svgProps} className={className}>
                    <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
                </svg>
            );
        case 'experiences':
            return (
                <svg {...svgProps} className={className}>
                    <path d="m8 3 4 8 5-5 5 15H2L8 3z" />
                </svg>
            );
        case 'ids':
            return (
                <svg {...svgProps} className={className}>
                    <rect width="20" height="14" x="2" y="5" rx="2" />
                    <circle cx="8" cy="12" r="2" />
                    <path d="M14 10h4" />
                    <path d="M14 14h4" />
                </svg>
            );
        case 'skills':
            return <Lightbulb className={className} aria-hidden="true" />;
        case 'learningHistory':
            return <History className={className} aria-hidden="true" />;
        case 'qualifications':
            return (
                <svg {...svgProps} className={className}>
                    <circle cx="12" cy="8" r="6" />
                    <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
                </svg>
            );
    }
};
