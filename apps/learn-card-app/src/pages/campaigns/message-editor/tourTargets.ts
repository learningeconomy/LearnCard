interface TourTarget {
    anchor: string;
    label: string;
    route: string;
    pageLabel: string;
}

// Keep these choices aligned with the LearnCard App anchor inventory in the in-app messages README.
export const TOUR_TARGET_GROUPS: readonly { label: string; targets: readonly TourTarget[] }[] = [
    {
        label: 'Wallet',
        targets: [
            ['achievement', 'Achievements card'],
            ['accomplishment', 'Accomplishments card'],
            ['accommodation', 'Accommodations card'],
            ['id', 'IDs card'],
            ['learning-history', 'Learning History card'],
            ['qualifications', 'Qualifications card'],
            ['social-badge', 'Social Badges card'],
            ['work-history', 'Work History card'],
        ].map(([category, label]) => ({
            anchor: `wallet.category.${category}`,
            label,
            route: '/passport',
            pageLabel: 'Wallet',
        })),
    },
    {
        label: 'Navigation',
        targets: [
            {
                anchor: 'nav.apps',
                label: 'Apps navigation',
                route: '/launchpad',
                pageLabel: 'Apps',
            },
            {
                anchor: 'nav.pathways',
                label: 'Journeys / Pathways',
                route: '/launchpad',
                pageLabel: 'Apps',
            },
            {
                anchor: 'nav.notifications',
                label: 'Notifications button',
                route: '/passport',
                pageLabel: 'Wallet',
            },
        ],
    },
    {
        label: 'Learning History',
        targets: [
            {
                anchor: 'learning-history.detail',
                label: 'Transcript card',
                route: '/learninghistory',
                pageLabel: 'Learning History',
            },
        ],
    },
];

const targetsByAnchor = new Map(
    TOUR_TARGET_GROUPS.flatMap(group => group.targets.map(target => [target.anchor, target]))
);

export const getTourTarget = (anchor: unknown): TourTarget | undefined =>
    typeof anchor === 'string' ? targetsByAnchor.get(anchor) : undefined;
