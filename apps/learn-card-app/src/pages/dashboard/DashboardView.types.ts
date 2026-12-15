import type React from 'react';

import type { AppStoreListing, InstalledApp } from '@learncard/types';
import type { NotificationType } from 'packages/plugins/lca-api-plugin/src/types';

import type { ResolvedAction } from './quickActions/types';
import type { PathwayNode } from '../pathways/types';
import type { RecoverySetupType } from '../../components/recovery';

export type DashboardGoalSummary = {
    title: string;
    goal: string;
    total: number;
    completed: number;
    nextNode: PathwayNode | null;
    pathwayId: string;
    goals?: string[];
} | null;

export type DashboardChecklistItem = {
    key: string;
    label: string;
    done: boolean;
    onClick: () => void;
};

export type DashboardActivityRecord = {
    id: string;
    uri: string;
    title?: string;
    from?: string;
    date?: string;
    category?: string;
};

export type DashboardLcnVisibleProfile = {
    profileId?: string;
    displayName?: string;
    image?: string;
};

export type DashboardPendingContractRequest = {
    profile?: DashboardLcnVisibleProfile;
    contract?: { name?: string };
};

export type DashboardEmptyTip = {
    key: string;
    title: string;
    subtitle: string;
    Icon?: React.FC<{ className?: string; shadeColor?: string }>;
    onClick: () => void;
};

export type DashboardSlots = Record<'collect' | 'understand' | 'navigate', ResolvedAction | null>;

export type DashboardHeaderViewModel = {
    displayName: string;
    profileImage: string;
    heroImage?: string;
    profileRole?: string;
    shortBio?: string;
    professionalTitle?: string;
    onAvatarClick: () => void;
    /** Hover, focus, or press start on the avatar, before the click: a chance to prefetch. */
    onAvatarIntent?: () => void;
    onScanQrTopRight: () => void;
    onNotificationsClick: () => void;
    unreadCount: number;
    roleSwitcher?: React.ReactNode;
    /** The signed-in user's profile hasn't loaded yet; name and avatar render as placeholders. */
    profileLoading?: boolean;
};

export type DashboardActivityViewModel = {
    notifications: NotificationType[];
    pendingContractRequests: DashboardPendingContractRequest[];
    pendingConnections: DashboardLcnVisibleProfile[];
    records: DashboardActivityRecord[];
    isLoading: boolean;
    emptyTips: DashboardEmptyTip[];
};

export type DashboardAppsViewModel = {
    installedApps: InstalledApp[];
    suggestedApps: AppStoreListing[];
    unreadByListing: Map<string, number>;
    onInstallSuccess: () => void;
};

export type DashboardSkillCategory =
    | 'durable'
    | 'stem'
    | 'athletic'
    | 'creative'
    | 'business'
    | 'trade'
    | 'social'
    | 'digital'
    | 'medical';

export type DashboardLearningProfileState = 'empty' | 'early' | 'rich';

export type DashboardProfileSkill = {
    name: string;
    title: string;
    category: DashboardSkillCategory | null;
    strengthTier: 'strongest' | 'strong' | 'growing';
};

export type DashboardLearningProfileViewModel = {
    state: DashboardLearningProfileState;
    strength?: { title: string; summary?: string } | null;
    verifiedRecords: number | null;
    skills: DashboardProfileSkill[];
    updatedAt?: string;
    onViewInsights: () => void;
};

export type DashboardDataTrustProofItem = {
    uri: string;
    name: string;
    image?: string;
};

export type DashboardDataTrustViewModel = {
    places: number;
    canRead: number;
    canWrite: number;
    proof: DashboardDataTrustProofItem[];
    onManage: () => void;
};

export type DashboardHeroSlot = 'getStarted' | 'goal';

export type DashboardRecoveryPromptViewModel = {
    recoverySupported: boolean;
    recoveryMethodCount: number | null;
    activationPending: boolean;
    totalCredentialCount: number | null;
    protectStepOffered?: boolean;
    escrowEnrolled?: boolean;
    pinEnabled?: boolean | null;
    /** The sealed school address became shared (LC-2485). */
    contactShared?: boolean;
    onSetupPin?: () => void;
    onSetup: (options: {
        initialMethod: RecoverySetupType;
        onCompleted: (method: RecoverySetupType) => void;
        onClosed: () => void;
    }) => void;
};

/** The ClassLink "keep your account" banner; present only while it should show. */
export type DashboardKeepAccountViewModel = {
    /**
     * What is left: a personal email; then a PIN (escrow accounts), the current PIN once so
     * the backup follows the new sign-in email (`confirmPin`; `confirmEmail` without a PIN:
     * type the sign-in email), or a passkey or recovery phrase (`method`: accounts that
     * cannot have escrow here).
     */
    step: 'email' | 'pin' | 'confirmPin' | 'confirmEmail' | 'method';
    /** `pin` only: the PIN is locked, so the ask is for a new one. */
    pinLocked?: boolean;
    /** `method` only: a recovery phrase, where this device cannot make a passkey. */
    phrase?: boolean;
    /** "Keep your account after school" for a student, else "Keep your account". */
    title: string;
    onStart: () => void;
    onSnooze: () => void;
};

export type DashboardViewModel = {
    brandName: string;
    collection?: {
        isError: boolean;
        isFetching: boolean;
        retry: () => unknown;
    };
    header: DashboardHeaderViewModel;
    heroSlot: DashboardHeroSlot;
    /**
     * What the hero shows depends on data that hasn't loaded yet (the profile, the credential
     * count, or the saved goals), so neither card is right yet. It renders a skeleton instead.
     */
    heroLoading?: boolean;
    checklistItems: DashboardChecklistItem[];
    onDismissGetStarted: () => void;
    goalSummary: DashboardGoalSummary;
    pathwaysEnabled: boolean;
    reviewsDueToday: number;
    onContinueGoal: () => void;
    onReviewGoal: () => void;
    primaryButtonClass?: string;
    slots: DashboardSlots;
    recoveryPrompt: DashboardRecoveryPromptViewModel;
    /** When true, the guardian approval banner replaces the recovery banner. */
    pendingGuardianApproval?: boolean;
    /** When set (and no guardian approval is pending), replaces the recovery banner. */
    keepAccount?: DashboardKeepAccountViewModel;
    /** True while the keep-account check is loading: the banner slot stays empty. */
    keepAccountPending?: boolean;
    dataTrust: DashboardDataTrustViewModel;
    activity: DashboardActivityViewModel;
    learningProfile: DashboardLearningProfileViewModel;
    apps: DashboardAppsViewModel;
};
