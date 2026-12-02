import React from 'react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

type MockRecord = { uri: string; title?: string; date?: string; achievementId?: string };
type MockCredential = { credentialSubject: { achievement: { id?: string; name?: string } } };
type MockCardProps = {
    record: MockRecord;
    getOpenButtonAttributes?: (
        credential: MockCredential
    ) => Pick<React.ComponentPropsWithoutRef<'button'>, 'id' | 'aria-label'> | undefined;
};

const host = vi.hoisted(() => ({
    stage: 'production',
    collection: {
        records: [] as MockRecord[],
        isPending: false,
        isFetching: false,
        isComplete: false,
        isError: false,
        hasNextPage: false,
        fetchNextPage: vi.fn(),
        retry: vi.fn(),
    },
}));
vi.mock('learn-card-base', async () => ({
    ...(await (await import('../../../test-utils/mockLearnCardBase')).learnCardBaseEnumMock()),
    useCredentialCollection: () => host.collection,
    useTenantConfig: () => ({ stage: host.stage }),
}));
vi.mock('learn-card-base/helpers/credentialHelpers', () => ({
    getCredentialSubjectAchievement: (credential: MockCredential) =>
        credential.credentialSubject.achievement,
}));
vi.mock('learn-card-base/hooks/useOnScreen', () => ({ default: () => false }));
vi.mock('./PassportCredentialCard', () => ({
    default: ({ record, getOpenButtonAttributes }: MockCardProps) => (
        <article>
            <button
                type="button"
                {...getOpenButtonAttributes?.({
                    credentialSubject: {
                        achievement: { id: record.achievementId, name: record.title },
                    },
                })}
            >
                {record.title}
            </button>
        </article>
    ),
}));
import { AllCredentialsModal } from './AllCredentialsModal';

beforeEach(() => {
    host.stage = 'production';
    Object.assign(host.collection, {
        records: [],
        isPending: false,
        isFetching: false,
        isComplete: false,
        isError: false,
        hasNextPage: false,
    });
});
afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('All credentials states', () => {
    it('groups recent and historical records by their relative time', () => {
        host.collection.records = [
            { uri: 'a', title: 'Fresh', date: new Date().toISOString() },
            { uri: 'b', title: 'Old', date: '2019-06-15T12:00:00Z' },
        ];
        host.collection.isComplete = true;
        render(<AllCredentialsModal onClose={vi.fn()} />);
        expect(screen.getByText('Today')).toBeTruthy();
        expect(screen.getByText('2019')).toBeTruthy();
        expect(screen.getByText('Fresh')).toBeTruthy();
        expect(screen.getByText('Old')).toBeTruthy();
    });

    it('exposes the staging smoke locator for the fixture identity when a later page arrives', () => {
        host.stage = 'staging';
        host.collection.records = [
            {
                uri: 'newer',
                title: 'Capstone Project',
                date: new Date().toISOString(),
                achievementId: 'urn:uuid:a-different-project',
            },
        ];
        const onClose = vi.fn();
        const { rerender } = render(<AllCredentialsModal onClose={onClose} />);
        expect(screen.queryByRole('button', { name: 'Open Capstone Project' })).toBeNull();

        host.collection.records = [
            ...host.collection.records,
            {
                uri: 'older',
                title: 'Capstone Project',
                date: '2019-06-15T12:00:00Z',
                achievementId: 'urn:uuid:c03a96dd-79b0-408d-9a8b-472466f19719',
            },
        ];
        rerender(<AllCredentialsModal onClose={onClose} />);
        expect(screen.getByRole('button', { name: 'Open Capstone Project' }).id).toBe(
            'wallet-open-capstone-project'
        );
        expect(screen.getByRole('button', { name: 'Capstone Project', exact: true }).id).toBe('');

        host.stage = 'production';
        rerender(<AllCredentialsModal onClose={onClose} />);
        expect(screen.queryByRole('button', { name: 'Open Capstone Project' })).toBeNull();
        expect(
            screen
                .getAllByRole('button', { name: 'Capstone Project', exact: true })
                .map(button => button.id)
        ).toEqual(['', '']);
    });
});
