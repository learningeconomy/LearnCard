import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import * as m from '../../paraglide/messages.js';
import { AiFeatureGate } from './AiFeatureGate';
import PrivacySettingsModal from '../../pages/privacy-settings/PrivacySettingsModal';

const state = vi.hoisted(() => ({
    preferences: {} as { locked?: boolean; aiEnabled?: boolean },
    toggle: vi.fn(),
    dob: undefined as string | undefined,
}));

vi.mock('learn-card-base', async () => ({
    useAiFeatureGate: (await import('learn-card-base/hooks/useAiFeatureGate')).useAiFeatureGate,
    useGetPreferencesForDid: () => ({ data: state.preferences }),
    useGetCurrentLCNUser: () => ({ currentLCNUser: { dob: state.dob } }),
    usePrivacyConsent: () => ({}),
    useUpdatePreferences: () => ({}),
    useConsentedContracts: () => ({}),
    useWallet: () => ({}),
    useToast: () => ({}),
    useModal: () => ({}),
    useBrandingConfig: () => ({ name: 'LearnCard' }),
    RadioGroup: () => null,
}));
vi.mock('learn-card-base/react-query/queries/preferences', () => ({
    useGetPreferencesForDid: () => ({ data: state.preferences, isLoading: false }),
}));
vi.mock('learn-card-base/stores/walletStore', () => ({
    switchedProfileStore: { use: { profileType: () => undefined } },
}));
vi.mock('learn-card-base/hooks/useGetCurrentLCNUser', () => ({
    useGetCurrentLCNUser: () => ({ currentLCNUser: { dob: state.dob } }),
}));
vi.mock('../../hooks/useAiConsentToggle', () => ({
    useAiConsentToggle: () => ({ handleAiToggle: state.toggle }),
}));
vi.mock('../../i18n', () => ({ useLocale: () => 'en' }));
vi.mock('@ionic/react', () => ({
    IonToggle: (props: {
        checked: boolean;
        disabled?: boolean;
        'aria-label': string;
        onIonChange: (e: { detail: { checked: boolean } }) => void;
    }) => (
        <input
            type="checkbox"
            aria-label={props['aria-label']}
            checked={props.checked}
            disabled={props.disabled}
            onChange={e => props.onIonChange({ detail: { checked: e.target.checked } })}
        />
    ),
}));

afterEach(() => {
    cleanup();
    state.dob = undefined;
    vi.clearAllMocks();
});

describe('AI privacy policy', () => {
    it.each([undefined, '2020-01-01'])('honors the account lock with DOB %s', dob => {
        state.dob = dob;
        state.preferences = { locked: true, aiEnabled: true };
        render(
            <MemoryRouter>
                <AiFeatureGate>AI content</AiFeatureGate>
                <PrivacySettingsModal />
            </MemoryRouter>
        );
        expect(screen.queryByText('AI content')).toBeNull();
        expect(screen.getAllByText(m['launchpad.aiDisabledLocked']())).toHaveLength(2);
        expect(screen.queryByText(m['launchpad.aiDisabledPrivacy']())).toBeNull();
        expect(screen.queryByRole('alert')).toBeNull();
        const toggle = screen.getByRole('checkbox', { name: m['settings.aiFeatures']() });
        expect(toggle).toBeDisabled();
        expect(toggle).not.toBeChecked();
        fireEvent.click(toggle);
        expect(state.toggle).not.toHaveBeenCalled();
    });

    it('retains the age restriction without an account lock', () => {
        state.dob = '2020-01-01';
        state.preferences = { aiEnabled: true };
        render(
            <MemoryRouter>
                <AiFeatureGate>AI content</AiFeatureGate>
            </MemoryRouter>
        );
        expect(screen.getByText(m['launchpad.aiDisabledMinor']())).toBeInTheDocument();
    });

    it('shows AI content for existing adult accounts without a stored preference', () => {
        state.preferences = {};
        render(
            <MemoryRouter>
                <AiFeatureGate>AI content</AiFeatureGate>
            </MemoryRouter>
        );
        expect(screen.getByText('AI content')).toBeInTheDocument();
    });

    it('keeps personal opt-out editable for an unlocked adult', () => {
        state.preferences = { aiEnabled: false };
        render(
            <MemoryRouter>
                <AiFeatureGate>AI content</AiFeatureGate>
                <PrivacySettingsModal />
            </MemoryRouter>
        );
        expect(screen.getByText(m['launchpad.aiDisabledPrivacy']())).toBeInTheDocument();
        expect(screen.getByRole('checkbox', { name: m['settings.aiFeatures']() })).toBeEnabled();
    });
});
