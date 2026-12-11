import type { ReactNode } from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import { peopleOutline } from 'learn-card-base/icons/ionicons';

import * as m from '../../paraglide/messages.js';
import { getLocale } from '../../paraglide/runtime.js';

const primary =
    'min-h-11 py-3 px-4 rounded-[20px] bg-grayscale-900 text-white font-medium text-sm leading-5 hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2';
export const CONTRACT_REQUEST_SECONDARY_CLASS =
    'min-h-11 py-3 px-4 rounded-[20px] border border-solid border-grayscale-300 bg-white text-grayscale-700 font-medium text-sm leading-5 hover:bg-grayscale-10 transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2';

export const contractRequestTitle = (owner: string, referrer?: string): string =>
    referrer
        ? m['contractRequests.referred']({ referrer, owner })
        : m['contractRequests.invitation']({ owner });

export const ContractRequestHeader = ({
    image,
    label,
    details,
    children,
}: {
    image?: string;
    label?: string;
    details?: boolean;
    children?: ReactNode;
}) => (
    <header
        className={`flex items-center gap-3 ${details ? 'shrink-0 px-6 py-5 border-b border-grayscale-200' : 'mb-4'}`}
    >
        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-emerald-50 text-emerald-700">
            {image ? (
                <img src={image} alt="" className="h-full w-full object-cover" />
            ) : (
                <AppIcon icon={peopleOutline} aria-hidden="true" className="text-xl" />
            )}
        </div>
        <p className="flex-1 text-xs font-medium text-grayscale-700">
            {label || m['contractRequests.label']()}
        </p>
        {children}
    </header>
);

export const ContractRequestHeading = ({ children }: { children: ReactNode }) => (
    <h3 className="text-lg font-semibold leading-snug text-grayscale-900 wrap-break-word">
        {children}
    </h3>
);

const formatLabels = (labels: readonly string[]) =>
    labels.length
        ? new Intl.ListFormat(getLocale(), { style: 'long', type: 'conjunction' }).format(labels)
        : m['contractRequests.none']();

export const ContractRequestDataSummary = ({
    requested,
    outcomes,
}: {
    requested: readonly string[];
    outcomes: readonly string[];
}) => (
    <dl className="space-y-v3-4 rounded-2xl border border-grayscale-200 p-4 text-sm leading-relaxed wrap-break-word">
        <div>
            <dt className="font-medium text-grayscale-900">
                {m['contractRequests.dataRequested']()}
            </dt>
            <dd className="mt-1 text-grayscale-600">{formatLabels(requested)}</dd>
        </div>
        <div className="border-t border-grayscale-100 pt-4">
            <dt className="font-medium text-grayscale-900">{m['contractRequests.outcomes']()}</dt>
            <dd className="mt-1 text-grayscale-600">{formatLabels(outcomes)}</dd>
        </div>
    </dl>
);

export const ContractRequestActions = ({
    details = false,
    referralOnly,
    busy = false,
    accepting,
    declining,
    onAccept,
    onSecondary,
}: {
    details?: boolean;
    referralOnly?: boolean;
    busy?: boolean;
    accepting?: boolean;
    declining?: boolean;
    onAccept?: () => void;
    onSecondary?: () => void;
}) => (
    <div className="flex flex-col sm:flex-row gap-2.5">
        <button
            type="button"
            className={`${primary} ${details ? 'flex-1' : ''}`}
            disabled={busy || !onAccept}
            onClick={onAccept}
        >
            {accepting ? (
                <span className="flex items-center justify-center gap-2">
                    <span
                        aria-hidden="true"
                        className="w-4 h-4 shrink-0 border-2 border-white/30 border-t-white rounded-full animate-spin"
                    />
                    {m['contractRequests.working']()}
                </span>
            ) : referralOnly ? (
                m['contractRequests.acceptReferral']()
            ) : (
                m['contractRequests.accept']()
            )}
        </button>
        <button
            type="button"
            className={`${CONTRACT_REQUEST_SECONDARY_CLASS} ${details ? 'flex-1' : ''}`}
            disabled={busy || !onSecondary}
            onClick={onSecondary}
        >
            {details
                ? declining
                    ? m['contractRequests.working']()
                    : m['contractRequests.decline']()
                : m['contractRequests.details']()}
        </button>
    </div>
);
