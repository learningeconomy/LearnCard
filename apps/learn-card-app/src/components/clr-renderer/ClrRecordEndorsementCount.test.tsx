// @vitest-environment jsdom
import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ClrNormalizedRecord } from 'learn-card-base/helpers/credentials/clr/types';
import { setLocale } from '../../paraglide/runtime.js';
import { ClrRecordEndorsementCount, ClrRecordEndorsementCounts } from './ClrRecordEndorsementCount';
import type { ClrEndorsementView } from './ClrChildEndorsements';

const wallet = vi.hoisted(() => ({ get: vi.fn(), read: vi.fn(), shared: vi.fn(), did: '' }));
vi.mock('learn-card-base', () => ({
    useGetCurrentLCNUser: () => ({ currentLCNUser: { did: wallet.did } }),
    useWallet: () => ({
        initWallet: async () => ({
            index: { LearnCloud: { get: wallet.get } },
            read: { get: wallet.read },
        }),
    }),
}));
vi.mock('learn-card-base/helpers/walletHelpers', () => ({ getBespokeLearnCard: async () => ({}) }));
vi.mock('./clrChildEndorsementTarget', () => ({
    getClrRecordEndorsementTarget: async (record: ClrNormalizedRecord) =>
        record.id === 'unsigned' ? undefined : { id: `signed:${record.id}` },
}));
vi.mock('./clrChildEndorsementSharing', () => ({
    isEndorsementOfClrChild: (subject: string, target: string) => subject === target,
    readSharedClrEndorsementCounts: wallet.shared,
}));

const records = ['course', 'project', 'field', 'assessment', 'award', 'lab', 'unsigned'].map(
    id => ({ id }) as ClrNormalizedRecord
);
const owner: ClrEndorsementView = { kind: 'owner' };
const learnerDid = 'did:web:example.com:users:learner';
const overview = (view: ClrEndorsementView, revision = 0) => (
    <ClrRecordEndorsementCounts
        records={records}
        learnerDid={learnerDid}
        view={view}
        revision={revision}
    >
        {records.map(({ id }) => (
            <section key={id} aria-label={id}>
                <ClrRecordEndorsementCount recordId={id} />
            </section>
        ))}
    </ClrRecordEndorsementCounts>
);
const item = (name: string) => within(screen.getByRole('region', { name }));

beforeEach(() => {
    wallet.get.mockReset();
    wallet.read.mockReset();
    wallet.shared.mockReset();
    wallet.did = learnerDid;
    setLocale('en', { reload: false });
});

it('counts only matching indexed endorsements per child and updates after deletion', async () => {
    const courseRow = { id: 'endorsed', uri: 'course-vc', originalCredentialId: 'signed:course' };
    wallet.get.mockResolvedValueOnce([
        courseRow,
        { ...courseRow, id: 'wrong-subject', uri: 'wrong-vc' },
        { ...courseRow, id: 'second', uri: 'second-vc' },
        { ...courseRow, id: 'outside', originalCredentialId: 'signed:unsigned' },
    ]);
    wallet.read.mockImplementation(async uri =>
        uri === 'wrong-vc' ? 'signed:project' : 'signed:course'
    );
    const ui = render(overview(owner));
    expect(await item('course').findByTitle('Endorsements: 2')).toBeVisible();
    expect(item('project').queryByTitle(/Endorsements/)).not.toBeInTheDocument();
    expect(item('unsigned').queryByTitle(/Endorsements/)).not.toBeInTheDocument();
    wallet.get.mockResolvedValueOnce([courseRow]);
    ui.rerender(overview(owner, 1));
    expect(await item('course').findByTitle('Endorsements: 1')).toBeVisible();

    wallet.did = 'did:web:example.com:users:someone-else';
    ui.rerender(overview(owner, 1));
    expect(item('course').queryByTitle(/Endorsements/)).not.toBeInTheDocument();
    expect(wallet.get).toHaveBeenCalledTimes(2);
});

it('requests one batch for a protected CLR and clears counts when its snapshot changes', async () => {
    const firstIv = 'A'.repeat(16);
    const secondIv = 'B'.repeat(16);
    const getAccessToken = async () => 'receipt';
    wallet.shared.mockImplementation(async (_wallet, _targets, access) =>
        access.share.envelopeIv === firstIv ? [{ targetId: 'signed:project', count: 1 }] : []
    );
    const view = (envelopeIv: string): ClrEndorsementView => ({
        kind: 'shared',
        access: {
            share: { kind: 'managed', id: 'link', contentVersion: 1, envelopeIv },
            linkSecret: 'secret',
            passcode: 'password',
            getAccessToken,
        },
    });
    const ui = render(overview(view(firstIv)));
    expect(await item('project').findByTitle('Endorsements: 1')).toBeVisible();
    expect(item('course').queryByTitle(/Endorsements/)).not.toBeInTheDocument();
    expect(wallet.shared).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        [
            'signed:course',
            'signed:project',
            'signed:field',
            'signed:assessment',
            'signed:award',
            'signed:lab',
        ],
        expect.objectContaining({ passcode: 'password', getAccessToken: expect.any(Function) }),
        learnerDid
    );
    ui.rerender(overview(view(secondIv)));
    expect(item('project').queryByTitle(/Endorsements/)).not.toBeInTheDocument();
    await waitFor(() => expect(wallet.shared).toHaveBeenCalledTimes(2));
    expect(wallet.get).not.toHaveBeenCalled();
});

it('shows counts on both sides of the grant boundary in a large shared CLR', async () => {
    const largeRecords = Array.from(
        { length: 251 },
        (_, index) => ({ id: String(index) }) as ClrNormalizedRecord
    );
    wallet.shared.mockImplementation(async (_wallet, ids: string[]) =>
        ids
            .filter(id => id === 'signed:249' || id === 'signed:250')
            .map(targetId => ({ targetId, count: 1 }))
    );
    const view: ClrEndorsementView = {
        kind: 'shared',
        access: { share: { kind: 'legacy', id: 'link' }, linkSecret: 'secret' },
    };
    render(
        <ClrRecordEndorsementCounts
            records={largeRecords}
            learnerDid={learnerDid}
            view={view}
            revision={0}
        >
            <ClrRecordEndorsementCount recordId="249" />
            <ClrRecordEndorsementCount recordId="250" />
        </ClrRecordEndorsementCounts>
    );
    expect(await screen.findAllByTitle('Endorsements: 1')).toHaveLength(2);
});
