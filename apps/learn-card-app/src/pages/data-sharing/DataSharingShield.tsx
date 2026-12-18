import React from 'react';

export const DataSharingShield: React.FC<{ className?: string }> = ({
    className = 'w-20 h-[68px] shrink-0',
}) => (
    <svg viewBox="0 0 200 170" aria-hidden="true" className={className}>
        <defs>
            <linearGradient id="lc-ds-shield-a" x2=".9" y2="1">
                <stop stopColor="#72f4cb" />
                <stop offset=".52" stopColor="#13c5ae" />
                <stop offset="1" stopColor="#0094ba" />
            </linearGradient>
            <linearGradient id="lc-ds-shield-b" x2=".8" y2="1">
                <stop stopColor="#fff" />
                <stop offset="1" stopColor="#c4f9ff" />
            </linearGradient>
            <filter id="lc-ds-shield-sh" x="-50%" width="200%" y="-50%" height="200%">
                <feDropShadow
                    dx="2"
                    dy="7"
                    stdDeviation="6"
                    floodColor="#006b91"
                    floodOpacity=".21"
                />
            </filter>
            <path
                id="lc-ds-shield-s"
                d="M100 19 Q125 36 151 40 Q155 41 155 46 V81 Q154 123 100 150 Q46 123 45 81 V46 Q45 41 49 40 Q75 36 100 19Z"
            />
            <path id="lc-ds-shield-star" d="M0 -12 Q1 -1 10 0 Q1 1 0 12 Q-1 1 -10 0 Q-1 -1 0 -12" />
        </defs>
        <circle cx="99" cy="84" r="74" fill="#ffffff42" />
        <circle cx="99" cy="84" r="81" stroke="#fff" strokeDasharray="3 6" fill="none" />
        <g transform="rotate(10 100 85)" filter="url(#lc-ds-shield-sh)">
            <use href="#lc-ds-shield-s" fill="#139ab2" y="4" x="3" />
            <use
                href="#lc-ds-shield-s"
                fill="url(#lc-ds-shield-a)"
                stroke="#edffff"
                strokeWidth="3"
            />
            <use
                href="#lc-ds-shield-s"
                transform="translate(15 13) scale(.85)"
                fill="none"
                stroke="#afffe7"
                strokeWidth="1.6"
            />
            <path d="M100 32 L100 136 Q55 112 55 81V49Q80 44 100 32" fill="#fff" opacity=".14" />
            <g filter="url(#lc-ds-shield-sh)">
                <path
                    d="M85 79V68a15 15 0 0 1 30 0V79"
                    stroke="white"
                    strokeWidth="8"
                    fill="none"
                />
                <rect x="75" y="74" width="50" height="39" rx="10" fill="url(#lc-ds-shield-b)" />
                <circle cx="100" cy="90" r="5" fill="#127b93" />
                <path d="M100 90v10" stroke="#127b93" strokeWidth="5" strokeLinecap="round" />
            </g>
        </g>
        <use href="#lc-ds-shield-star" x="36" y="38" fill="#00ba9a" />
        <use href="#lc-ds-shield-star" x="164" y="114" fill="#fff" />
        <use href="#lc-ds-shield-star" x="173" y="32" fill="#59abfa" />
        <circle cx="23" cy="101" r="5" fill="#fff" />
        <circle cx="140" cy="145" r="3" fill="#36cdb6" />
    </svg>
);
