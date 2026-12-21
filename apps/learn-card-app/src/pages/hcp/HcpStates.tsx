import React from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import { alertCircleOutline } from 'learn-card-base/icons/ionicons';

import * as m from '../../paraglide/messages.js';

export const HcpLoading: React.FC = () => (
    <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 py-10">
        <span className="w-4 h-4 border-2 border-grayscale-300 border-t-grayscale-900 rounded-full animate-spin" />
        <span className="text-sm text-grayscale-600">{m['common.loading']()}</span>
    </div>
);

/** LC-2462: the danger-soft error card (Figma 23:224). Body text is grayscale-700 for AA on red-50. */
export const HcpError: React.FC<{ onRetry: () => void }> = ({ onRetry }) => (
    <div className="p-6 bg-red-50 border border-red-100 rounded-[20px] flex flex-col items-start gap-3">
        <div className="flex items-start gap-2.5">
            <AppIcon
                icon={alertCircleOutline}
                className="text-red-700 text-lg mt-0.5 shrink-0"
                aria-hidden="true"
            />
            <div>
                <p className="text-[15px] font-semibold text-grayscale-900">
                    {m['hcp.error.title']()}
                </p>
                <p className="text-xs text-grayscale-700 leading-normal">{m['hcp.error.body']()}</p>
            </div>
        </div>
        <button
            type="button"
            onClick={onRetry}
            className="min-h-11 py-3 px-4 rounded-[20px] bg-white border border-grayscale-300 text-sm font-medium text-grayscale-700"
        >
            {m['common.tryAgain']()}
        </button>
    </div>
);

export const HcpEmpty: React.FC<{ title: string; body: string }> = ({ title, body }) => (
    <div className="py-10 px-6 text-center">
        <p className="text-[15px] font-semibold text-grayscale-900 mb-1">{title}</p>
        <p className="text-sm text-grayscale-600">{body}</p>
    </div>
);

export const Spinner: React.FC = () => (
    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
);

export const formatWhen = (iso: string): string =>
    new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(iso)
    );

/** A consent link that cannot be read (expired, tampered with, or not ours). */
export const HcpBadLink: React.FC = () => (
    <div role="alert" className="p-4 bg-red-50 border border-red-100 rounded-2xl">
        <p className="text-sm font-medium text-red-700">{m['hcp.connect.badTitle']()}</p>
        <p className="text-sm text-red-700">{m['hcp.connect.badBody']()}</p>
    </div>
);
