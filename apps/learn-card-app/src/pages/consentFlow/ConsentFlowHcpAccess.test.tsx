import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useImmer } from 'use-immer';
import type { GrantDuration } from 'learn-card-base/hcp/grantDuration';
import type {
    ConsentFlowContract,
    ConsentFlowContractDetails,
    ConsentFlowTerms,
} from '@learncard/types';

vi.mock('../../paraglide/messages.js', async () => {
    const catalog = (await import('../../../public/locales/en/translation.json')).default;
    const messages: Record<string, (params?: Record<string, string>) => string> = {};
    const flatten = (value: object, prefix = '') => {
        for (const [key, child] of Object.entries(value)) {
            const name = prefix ? `${prefix}.${key}` : key;
            if (typeof child === 'string')
                messages[name] = params =>
                    child.replace(/{{(\w+)}}/g, (_, name: string) => params?.[name] ?? '');
            else if (child && typeof child === 'object') flatten(child, name);
        }
    };
    flatten(catalog);
    return messages;
});

import ConsentFlowHcpAccess from './ConsentFlowHcpAccess';
import { getMinimumTermsForContract } from '../../helpers/contract.helpers';

vi.mock('learn-card-base', () => ({
    BoostCategoryOptionsEnum: {},
    CredentialCategoryEnum: {},
    boostCategoryMetadata: new Proxy({}, { get: () => ({}) }),
    categoryMetadata: new Proxy({}, { get: () => ({}) }),
    contractCategoryNameToCategoryMetadata: () => undefined,
    getBaseUrl: () => '',
}));
vi.mock('../wallet/constants', () => ({ walletPageData: [] }));
vi.mock('../../components/ai-passport-apps/aiPassport-apps.helpers', () => ({
    getAiAppBackgroundStylesForApp: () => ({}),
}));

const contract = {
    read: { personal: {} },
    write: { personal: {} },
    hcp: {
        agents: ['did:key:z6MkAgent'],
        categories: ['goals_and_constraints', 'health_context'],
        actions: ['read'],
        purposes: [
            { code: 'https://purpose.example/tutoring', description: 'Help you study' },
            { code: 'https://purpose.example/plan', description: 'Plan your week' },
        ],
        duration: '24h',
    },
} as ConsentFlowContract;
const details = { uri: 'lc:contract', name: 'Demo Tutor', contract } as ConsentFlowContractDetails;

let latest: ConsentFlowTerms;
let latestDuration: GrantDuration | undefined;
const Harness: React.FC<{
    readOnly?: boolean;
    initial?: ConsentFlowTerms;
    with?: ConsentFlowContractDetails;
    /** LC-2462: let the person pick how long, starting on this. */
    picking?: GrantDuration;
}> = ({ readOnly, initial, with: contractDetails = details, picking }) => {
    const [terms, setTerms] = useImmer<ConsentFlowTerms>(
        initial ?? getMinimumTermsForContract(contractDetails.contract)
    );
    const [duration, setDuration] = useState<GrantDuration | undefined>(picking);
    latest = terms;
    latestDuration = duration;
    return (
        <ConsentFlowHcpAccess
            contractDetails={contractDetails}
            terms={terms}
            setTerms={setTerms}
            readOnly={readOnly}
            {...(picking ? { duration, onDurationChange: setDuration } : {})}
        />
    );
};

describe('ConsentFlowHcpAccess (LC-2421)', () => {
    afterEach(cleanup);

    it('shows each offered category on, with why and for how long', () => {
        render(<Harness />);
        expect(
            screen.getByText(
                'Demo Tutor can see the kinds of info you choose here. You can change this anytime.'
            )
        ).toBeTruthy();
        expect(screen.getByRole('switch', { name: 'Goals' })).toBeChecked();
        expect(screen.getByRole('switch', { name: 'Health' })).toBeChecked();
        expect(screen.getByText('Help you study · Plan your week')).toBeTruthy();
        expect(screen.getByText('24 hours')).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('saves the choice into the terms as the person switches categories', () => {
        render(<Harness />);
        fireEvent.click(screen.getByRole('switch', { name: 'Health' }));
        expect(screen.getByRole('switch', { name: 'Health' })).not.toBeChecked();
        expect(latest.hcp).toEqual({ categories: ['goals_and_constraints'] });

        fireEvent.click(screen.getByRole('switch', { name: 'Health' }));
        expect(latest.hcp).toEqual({ categories: ['goals_and_constraints', 'health_context'] });
    });

    it('asks for at least one category when an HCP-only contract has none on', () => {
        render(<Harness />);
        fireEvent.click(screen.getByRole('switch', { name: 'Health' }));
        expect(screen.queryByRole('alert')).toBeNull();
        fireEvent.click(screen.getByRole('switch', { name: 'Goals' }));
        expect(screen.getByRole('alert').textContent).toBe(
            'Choose at least one kind of info to continue.'
        );
    });

    it('can show the choice without letting it change', () => {
        render(<Harness readOnly />);
        expect(screen.getByRole('switch', { name: 'Goals' })).toBeDisabled();
    });

    it('renders nothing for a contract with no HCP section', () => {
        const plain = {
            ...details,
            contract: { read: { personal: {} }, write: { personal: {} } },
        } as ConsentFlowContractDetails;
        render(<Harness with={plain} />);
        expect(screen.queryByTestId('consent-hcp-access')).toBeNull();
    });

    describe('for how long (LC-2462)', () => {
        it('lets the person pick up to the contract length instead of showing it as text', () => {
            render(<Harness picking="24h" />);
            const group = screen.getByRole('radiogroup', { name: 'For how long' });
            expect(
                Array.from(group.querySelectorAll('[role="radio"]')).map(node => node.textContent)
            ).toEqual(['1 hour', '4 hours', '24 hours']);
            expect(screen.getByRole('radio', { name: '24 hours' })).toHaveAttribute(
                'aria-checked',
                'true'
            );
            fireEvent.click(screen.getByRole('radio', { name: '1 hour' }));
            expect(latestDuration).toBe('1h');
            // Picking a length leaves the category choice alone.
            expect(latest.hcp).toEqual({ categories: ['goals_and_constraints', 'health_context'] });
        });

        it('keeps the length pickable while the categories are read-only (Continue)', () => {
            render(<Harness readOnly picking="1h" />);
            expect(screen.getByRole('switch', { name: 'Goals' })).toBeDisabled();
            fireEvent.click(screen.getByRole('radio', { name: '4 hours' }));
            expect(latestDuration).toBe('4h');
        });

        it('shows the contract length as text when nothing can be picked', () => {
            render(<Harness />);
            expect(screen.queryByRole('radiogroup')).toBeNull();
            expect(screen.getByText('24 hours')).toBeTruthy();
        });
    });
});
