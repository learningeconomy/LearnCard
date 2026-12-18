import React from 'react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

type MockRecord = {
    uri: string;
    title?: string;
    date?: string;
    achievementId?: string;
    issuerName?: string;
};
type MockCredential = { credentialSubject: { achievement: { id?: string; name?: string } } };
type MockCardProps = {
    record: MockRecord;
    getOpenButtonAttributes?: (
        credential: MockCredential,
        context: { instanceId: string; title: string; issuerName?: string }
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
                {...getOpenButtonAttributes?.(
                    {
                        credentialSubject: {
                            achievement: { id: record.achievementId, name: record.title },
                        },
                    },
                    {
                        instanceId: record.uri,
                        title: record.title ?? '',
                        issuerName: record.issuerName,
                    }
                )}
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

    it('exposes distinct staging smoke locators for copies of the fixture on a later page', () => {
        host.stage = 'staging';
        const title = 'Capstone Project';
        const issuerName = 'Hill Valley High School';
        const accessibleName = `Open ${title}, ${issuerName}`;
        host.collection.records = [
            {
                uri: 'newer',
                title,
                issuerName,
                date: new Date().toISOString(),
                achievementId: 'urn:uuid:a-different-project',
            },
        ];
        const onClose = vi.fn();
        const { rerender } = render(<AllCredentialsModal onClose={onClose} />);
        expect(screen.queryByRole('button', { name: accessibleName })).toBeNull();

        const fixture = {
            title,
            issuerName,
            date: '2019-06-15T12:00:00Z',
            achievementId: 'urn:uuid:c03a96dd-79b0-408d-9a8b-472466f19719',
        };
        host.collection.records = [
            ...host.collection.records,
            { ...fixture, uri: 'older' },
            { ...fixture, uri: 'older-copy' },
        ];
        rerender(<AllCredentialsModal onClose={onClose} />);
        expect(
            screen.getAllByRole('button', { name: accessibleName }).map(button => button.id)
        ).toEqual([
            'wallet-open-capstone-project-older',
            'wallet-open-capstone-project-older-copy',
        ]);
        expect(screen.getByRole('button', { name: title, exact: true }).id).toBe('');

        host.stage = 'production';
        rerender(<AllCredentialsModal onClose={onClose} />);
        expect(screen.queryByRole('button', { name: accessibleName })).toBeNull();
        expect(
            screen.getAllByRole('button', { name: title, exact: true }).map(button => button.id)
        ).toEqual(['', '', '']);
    });
});
