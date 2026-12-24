import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

vi.mock('learn-card-base', async () => {
    const actual = await vi.importActual<typeof import('learn-card-base')>('learn-card-base');
    return { ...actual, useWallet: () => ({ initWallet: vi.fn() }) };
});

import {
    buildConnectedApps,
    type ConnectedApp,
    type ConsentedContractRecord,
} from './dataSharingModel';
import {
    buildUpdatedContractTerms,
    initialDraftForApp,
    isDraftDirty,
} from './useAppPermissionsMutations';
import { AppPermissionsEditor } from './AppPermissionsEditor';

const LONG_A = 'Professional development and continuing education credentials';
const LONG_B = 'SehrLangeZusammengesetzteBezeichnungFürBeruflicheWeiterbildungsnachweise';
const WRITE_KEYS = [
    'Achievement',
    'Course',
    'Portfolio',
    'Assistance',
    'WorkHistory',
    'Membership',
    LONG_A,
    LONG_B,
];

const makeContract = (): ConsentedContractRecord =>
    ({
        uri: 'lc:terms:layout',
        status: 'live',
        terms: {
            read: {
                credentials: {
                    categories: {
                        Membership: { sharing: true, shareAll: true },
                        [LONG_A]: { sharing: false },
                    },
                },
                personal: {},
            },
            write: {
                credentials: {
                    categories: Object.fromEntries(WRITE_KEYS.map(key => [key, true])),
                    canWrite: Object.fromEntries(WRITE_KEYS.map(key => [key, true])),
                },
                personal: {},
            },
        },
        contract: {
            uri: 'lc:contract:layout',
            name: 'Layout fixture',
            contract: {
                read: {
                    credentials: {
                        categories: {
                            Membership: { required: false },
                            [LONG_A]: { required: false },
                        },
                    },
                    personal: {},
                },
                write: {
                    credentials: {
                        categories: Object.fromEntries(
                            WRITE_KEYS.map(key => [key, { required: false, canWrite: true }])
                        ),
                    },
                    personal: {},
                },
            },
        },
    }) as unknown as ConsentedContractRecord;

const renderEditor = (app: ConnectedApp) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
        <QueryClientProvider client={qc}>
            <AppPermissionsEditor app={app} onDone={vi.fn()} onCancel={vi.fn()} />
        </QueryClientProvider>
    );
};

const makeApp = (): ConnectedApp =>
    buildConnectedApps({ contracts: [makeContract()], grants: [] })[0];

describe('contract credential categories outside the Passport map', () => {
    it('keeps every offered category, including standard-but-unmapped and custom keys', () => {
        const app = makeApp();
        expect(app.credentialCategories.map(c => c.key).sort()).toEqual([...WRITE_KEYS].sort());
        const membership = app.credentialCategories.find(c => c.key === 'Membership')!;
        expect(membership).toMatchObject({
            readOffered: true,
            readEnabled: true,
            writeOffered: true,
            writeMode: 'direct',
        });
        expect(app.credentialCategories.find(c => c.key === LONG_A)).toMatchObject({
            readOffered: true,
            readEnabled: false,
        });
    });

    it('saves unmapped and custom categories faithfully and leaves untouched ones as they were', () => {
        const app = makeApp();
        const draft = initialDraftForApp(app);
        expect(isDraftDirty(app, draft)).toBe(false);

        const edited = {
            ...draft,
            credentialRead: { ...draft.credentialRead, [LONG_A]: true },
            credentialWrite: {
                ...draft.credentialWrite,
                WorkHistory: 'suggest' as const,
                [LONG_B]: 'off' as const,
            },
        };
        expect(isDraftDirty(app, edited)).toBe(true);

        const updated = buildUpdatedContractTerms(app, edited);
        expect(updated.read.credentials.categories[LONG_A]?.sharing).toBe(true);
        expect(updated.read.credentials.categories.Membership?.sharing).toBe(true);
        expect(updated.write.credentials.categories.WorkHistory).toBe(true);
        expect(updated.write.credentials.canWrite?.WorkHistory).toBe(false);
        expect(updated.write.credentials.categories[LONG_B]).toBe(false);
        for (const key of [
            'Achievement',
            'Course',
            'Portfolio',
            'Assistance',
            'Membership',
            LONG_A,
        ]) {
            expect(updated.write.credentials.categories[key]).toBe(true);
            expect(updated.write.credentials.canWrite?.[key]).toBe(true);
        }
    });

    it('renders every write category as a labelled radiogroup of radios', () => {
        const app = makeApp();
        renderEditor(app);
        fireEvent.click(screen.getByTestId('permissions-tab-write'));

        const groups = screen.getAllByRole('radiogroup');
        expect(groups).toHaveLength(WRITE_KEYS.length);
        for (const group of groups) {
            expect(group).toHaveAccessibleName();
            expect(group.closest('li')?.querySelector('h4')).not.toBeNull();
            const radios = within(group).getAllByRole('radio');
            expect(radios.length).toBeGreaterThanOrEqual(2);
            expect(radios.filter(r => r.getAttribute('aria-checked') === 'true')).toHaveLength(1);
        }
        for (const key of ['WorkHistory', 'Membership', LONG_A, LONG_B]) {
            expect(screen.getByRole('heading', { level: 4, name: key })).toBeInTheDocument();
        }

        const workHistory = groups.find(
            g => g.closest('li')?.querySelector('h4')?.textContent === 'WorkHistory'
        )!;
        fireEvent.click(within(workHistory).getByRole('radio', { name: 'Suggest only' }));
        expect(within(workHistory).getByRole('radio', { name: 'Suggest only' })).toHaveAttribute(
            'aria-checked',
            'true'
        );
    });

    it('renders unmapped and custom read categories as switches', () => {
        const app = makeApp();
        renderEditor(app);
        const membership = screen.getByRole('switch', { name: /Membership/ });
        expect(membership).toHaveAttribute('aria-checked', 'true');
        const long = screen.getByRole('switch', { name: new RegExp(LONG_A) });
        expect(long).toHaveAttribute('aria-checked', 'false');
        fireEvent.click(long);
        expect(long).toHaveAttribute('aria-checked', 'true');
    });
});
