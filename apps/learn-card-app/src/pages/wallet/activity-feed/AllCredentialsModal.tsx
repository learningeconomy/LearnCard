import React, { useEffect, useMemo, useRef } from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import { closeOutline } from 'learn-card-base/icons/ionicons';
import { useCredentialCollection, useTenantConfig } from 'learn-card-base';
import { getCredentialSubjectAchievement } from 'learn-card-base/helpers/credentialHelpers';
import useOnScreen from 'learn-card-base/hooks/useOnScreen';
import PassportCredentialCard from './PassportCredentialCard';
import { groupByRelativeTime } from './activityFeed.helpers';
import * as m from '../../../paraglide/messages.js';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';

// The student persona seed preserves this achievement ID when it issues a new copy.
const capstoneAchievementId = 'urn:uuid:c03a96dd-79b0-408d-9a8b-472466f19719';
const getStagingOpenButtonAttributes: NonNullable<
    React.ComponentProps<typeof PassportCredentialCard>['getOpenButtonAttributes']
> = (credential, { instanceId, title, issuerName }) => {
    if (getCredentialSubjectAchievement(credential)?.id !== capstoneAchievementId || !title) {
        return undefined;
    }

    return {
        id: `wallet-open-capstone-project-${instanceId}`,
        'aria-label': issuerName ? `Open ${title}, ${issuerName}` : `Open ${title}`,
    };
};

export const AllCredentialsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const { stage } = useTenantConfig();
    const collection = useCredentialCollection();
    const {
        records,
        isPending,
        isFetching,
        isComplete,
        isError,
        hasNextPage,
        fetchNextPage,
        retry,
    } = collection;
    const sentinelRef = useRef<HTMLDivElement>(null);
    const onScreen = useOnScreen(sentinelRef, '300px', [records.length]);

    useEffect(() => {
        if (onScreen && hasNextPage && !isFetching && !isError) void fetchNextPage();
    }, [onScreen, hasNextPage, isFetching, isError, fetchNextPage]);

    const groups = useMemo(
        () =>
            groupByRelativeTime(
                [...records].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')),
                record => record.date
            ),
        [records]
    );
    const isEmpty = isComplete && records.length === 0;

    return (
        <section className="h-full w-full bg-white flex flex-col font-poppins">
            <div className="flex items-center justify-between px-5 py-4 border-b border-grayscale-100 shrink-0">
                <h2 className="text-xl font-semibold text-grayscale-900">
                    {m['passport.activity.allCreds']()}
                </h2>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label={m['common.close']()}
                    className="w-8 h-8 flex items-center justify-center bg-grayscale-100 hover:bg-grayscale-200 rounded-full text-grayscale-700 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                    <AppIcon icon={closeOutline} className="text-xl" />
                </button>
            </div>

            <div
                id="wallet-all-credentials"
                role="region"
                aria-label={m['passport.activity.allCreds']()}
                // Keyboard users need a tab stop to scroll records outside the viewport.
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
                tabIndex={0}
                className="overflow-y-auto flex-1 px-5 py-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
            >
                <p
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                    className={
                        isError
                            ? 'text-sm mb-4 rounded-2xl border border-red-100 bg-red-50 p-3 text-red-700'
                            : isPending || isEmpty
                              ? 'text-sm mb-4 text-grayscale-600'
                              : 'sr-only'
                    }
                >
                    {isError
                        ? records.length > 0
                            ? m['credentialCollection.loadError']({ count: records.length })
                            : m['credentialCollection.initialError']()
                        : isPending
                          ? m['credentialCollection.loadingCredentials']()
                          : isEmpty
                            ? m['passport.activity.emptyAll']()
                            : ''}
                </p>
                {groups.map(group => (
                    <div key={group.label} className="mb-6">
                        <p className="text-[12px] tracking-[1px] text-grayscale-600 uppercase py-2">
                            {group.label}
                        </p>
                        <div className="flex flex-wrap gap-3 justify-center sm:justify-start">
                            {group.items.map(record => (
                                <PassportCredentialCard
                                    key={record.uri}
                                    record={record}
                                    getOpenButtonAttributes={
                                        stage === 'staging'
                                            ? getStagingOpenButtonAttributes
                                            : undefined
                                    }
                                />
                            ))}
                        </div>
                    </div>
                ))}
                <div
                    id="wallet-credentials-end"
                    role="presentation"
                    className="h-px"
                    ref={sentinelRef}
                />
                {isFetching && !isPending && !isError && (
                    <div
                        role="status"
                        aria-label={m['credentialCollection.loadingCredentials']()}
                        className="flex justify-center py-4"
                    >
                        <AppSpinner name="crescent" />
                    </div>
                )}
                {isError && (
                    <button
                        type="button"
                        onClick={() => {
                            if (!isFetching) void retry();
                        }}
                        aria-disabled={isFetching}
                        className="py-3 px-4 rounded-[20px] border border-grayscale-300 text-sm text-grayscale-700 hover:bg-grayscale-10 focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-40"
                    >
                        {isFetching
                            ? m['credentialCollection.retrying']()
                            : m['credentialCollection.retry']()}
                    </button>
                )}
            </div>
        </section>
    );
};

export default AllCredentialsModal;
