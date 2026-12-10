import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as m from '../../../../../paraglide/messages.js';
import { setLocale } from '../../../../../paraglide/runtime.js';
import { ReferralDelivery, ReferralParticipants, ReferralSharing } from './ReferralGuideFields';
import { ReferralLearnerPreview } from './ReferralLearnerPreview';
import { createReferralProgramDraft } from './referralProgramDraft';

vi.mock('@ionic/react', () => ({ IonIcon: () => null, IonSpinner: () => null }));
vi.mock('@learncard/react', () => ({
    BoostGenericCard: ({ title }: { title: string }) => <p>{title}</p>,
}));
vi.mock('learn-card-base', () => ({
    useGetProfile: () => ({ data: { profileId: 'my-profile', displayName: 'My profile' } }),
    useGetSearchProfiles: () => ({ data: [], isFetching: false }),
}));

const draft = createReferralProgramDraft();

const previewProps = {
    programName: 'Career Pathways',
    partner: { id: 'partner-one', label: 'Shared Organization' },
    referrers: [{ id: 'referrer-one', label: 'Shared Organization' }],
    personalFields: [{ label: 'Email address', required: true }],
    verifiableDataFields: [{ label: 'Service number', required: true }],
    outcomeCategory: 'Work History',
    outcomeRequired: true,
    outcomeIssuer: 'Regional Training Center',
};

describe('Referral wizard presentation', () => {
    beforeEach(() => {
        setLocale('en', { reload: false });
    });

    it('keeps same-named organizations distinct and reflects each required choice', () => {
        const { rerender } = render(<ReferralLearnerPreview {...previewProps} />);
        fireEvent.click(screen.getByRole('tab', { name: 'Consent' }));
        const panel = screen.getByRole('tabpanel');

        expect(within(panel).getAllByText('Shared Organization')).toHaveLength(2);
        expect(panel).toHaveTextContent('Email address (Required)');
        expect(panel).toHaveTextContent('Service number (Required)');
        expect(panel).toHaveTextContent('Work History (Required)');

        rerender(
            <ReferralLearnerPreview
                {...previewProps}
                personalFields={[{ label: 'Email address', required: false }]}
            />
        );
        expect(panel).toHaveTextContent('Email address');
        expect(panel).not.toHaveTextContent('Email address (Required)');
        fireEvent.click(screen.getByRole('tab', { name: 'Outcome' }));
        expect(screen.getByRole('tabpanel')).toHaveTextContent('Required');
    });

    it('uses distinct canonical outcome labels in Arabic without changing the submitted values', () => {
        setLocale('ar', { reload: false });
        render(
            <>
                <ReferralSharing
                    draft={{ ...draft, outcomeCategory: 'Work History' }}
                    onChange={vi.fn()}
                    profileFields={[]}
                    outcomeIssuerLocked={false}
                    existingContract={false}
                />
                <ReferralLearnerPreview {...previewProps} />
            </>
        );
        const label = m['consentFlow.credentialType.workHistory']();
        expect(screen.getByRole('option', { name: label })).toHaveValue('Work History');
        expect(
            screen.getByRole('option', { name: m['wallet.categories.experiences']() })
        ).toHaveValue('Experiences');
        fireEvent.click(
            screen.getByRole('tab', {
                name: m['developerPortal.guides.referrals.preview.outcome'](),
            })
        );
        expect(screen.getByRole('tabpanel')).toHaveTextContent(label);
    });

    it('explains the partner prerequisite for a personal account', () => {
        render(
            <ReferralParticipants
                draft={draft}
                onChange={vi.fn()}
                recipientsLocked={false}
                isOrganizationOwner={false}
            />
        );
        expect(screen.queryByRole('button', { name: 'Use my profile' })).not.toBeInTheDocument();
        expect(screen.getByText(/Switch to the partner organization/)).toBeInTheDocument();
    });

    it('adds a referrer only after the explicit creation form is submitted', async () => {
        const created = { profileId: 'regional-referrer', displayName: 'Regional Referral' };
        const createReferrer = vi.fn().mockResolvedValue(created);
        const Participants = () => {
            const [value, setValue] = useState(draft);
            return (
                <ReferralParticipants
                    draft={value}
                    onChange={setValue}
                    recipientsLocked={false}
                    isOrganizationOwner
                    createReferrer={createReferrer}
                />
            );
        };

        render(<Participants />);
        const disclosure = screen.getByText('Create referring organization');
        disclosure.closest('details')!.open = true;
        fireEvent.change(screen.getByLabelText('Organization Name'), {
            target: { value: created.displayName },
        });
        fireEvent.change(screen.getByLabelText('Profile ID'), {
            target: { value: created.profileId },
        });
        expect(createReferrer).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Create and add referrer' }));
        await waitFor(() =>
            expect(screen.getByLabelText('Referrer 1')).toHaveValue(created.profileId)
        );
        expect(createReferrer).toHaveBeenCalledExactlyOnceWith(
            created.profileId,
            created.displayName
        );
    });

    it('recognizes a literal imported webhook and clears it when a variable replaces it', () => {
        const onChange = vi.fn();
        const imported = { ...draft, webhookUrl: 'https://receiver.example/referrals' };
        render(<ReferralDelivery draft={imported} onChange={onChange} />);
        for (const detail of document.querySelectorAll('details')) detail.open = true;

        const enabled = screen.getByRole('checkbox', { name: 'Enable webhook delivery' });
        expect(enabled).toBeChecked();
        fireEvent.change(screen.getByLabelText('Webhook environment variable'), {
            target: { value: 'TEST_RECEIVER_URL' },
        });
        expect(onChange).toHaveBeenLastCalledWith({
            ...imported,
            webhookUrl: undefined,
            webhookEnv: 'TEST_RECEIVER_URL',
        });

        fireEvent.click(enabled);
        expect(onChange).toHaveBeenLastCalledWith({
            ...imported,
            webhookUrl: undefined,
            webhookEnv: '',
        });
    });
});
