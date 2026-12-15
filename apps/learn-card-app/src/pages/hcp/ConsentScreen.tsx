import React from 'react';

import * as m from '../../paraglide/messages.js';
import type { AccessRequest, Duration, OAuthTemporaryDuration } from './consentLink';
import { categoryName } from './hcpModel';
import { Spinner } from './HcpStates';

export const durationText = (duration: Duration): string => {
    switch (duration) {
        case '1h':
            return m['hcp.connect.for1h']();
        case '4h':
            return m['hcp.connect.for4h']();
        case '24h':
            return m['hcp.connect.for24h']();
        case 'ongoing':
            return m['hcp.connect.untilStopped']();
        default: {
            const _exhaustive: never = duration;
            return _exhaustive;
        }
    }
};

/**
 * LC-2464: the person picks how long an app signs in for. The temporary lengths are a
 * radio group (starting at the brain's default); "until I stop it" is a separate
 * checkbox, never pre-selected, because ongoing access is its own decision.
 */
export type DurationChoice = {
    options: readonly OAuthTemporaryDuration[];
    value: OAuthTemporaryDuration;
    onChange: (value: OAuthTemporaryDuration) => void;
    ongoing: boolean;
    onOngoingChange: (ongoing: boolean) => void;
};

const DurationPicker: React.FC<{ choice: DurationChoice; app: string; disabled: boolean }> = ({
    choice,
    app,
    disabled,
}) => (
    <div>
        <fieldset disabled={disabled || choice.ongoing}>
            <legend className="text-xs font-medium text-grayscale-500 mb-1">
                {m['hcp.connect.howLongLabel']()}
            </legend>
            <div className="flex flex-wrap gap-2">
                {choice.options.map(option => (
                    <label
                        key={option}
                        className="flex items-center gap-1.5 text-sm text-grayscale-900"
                    >
                        <input
                            type="radio"
                            name="hcp-duration"
                            value={option}
                            checked={!choice.ongoing && choice.value === option}
                            onChange={() => choice.onChange(option)}
                        />
                        {durationText(option)}
                    </label>
                ))}
            </div>
        </fieldset>
        <label className="mt-2 flex items-center gap-1.5 text-sm text-grayscale-900">
            <input
                type="checkbox"
                checked={choice.ongoing}
                disabled={disabled}
                onChange={event => choice.onOngoingChange(event.target.checked)}
            />
            {m['hcp.connect.ongoingOptIn']()}
        </label>
        {choice.ongoing && (
            <p className="mt-1 text-xs text-grayscale-600">
                {m['hcp.connect.ongoingNote']({ app })}
            </p>
        )}
    </div>
);

/**
 * Presentational: what the app asks for, and Allow / Don't allow. An OAuth sign-in
 * (an MCP host) also shows the app's DID and the exact scopes it asked for, and for a
 * CIMD client the client_id host (the only verified part; the name is self-asserted).
 */
const ConsentScreen: React.FC<{
    request: AccessRequest;
    pending: boolean;
    failed: boolean;
    onAllow: () => void;
    onDeny: () => void;
    oauth?: {
        scopes: string[];
        clientIdHost?: string;
        redirectHost?: string;
        localhostOnly?: boolean;
    };
    durationChoice?: DurationChoice;
}> = ({ request, pending, failed, onAllow, onDeny, oauth, durationChoice }) => (
    <div className="space-y-5">
        <div>
            <h2 className="text-[20px] font-semibold text-grayscale-900 mb-1">
                {m['hcp.connect.title']({ app: request.client.name })}
            </h2>
            <p className="text-sm text-grayscale-600">
                {request.canSuggest ? m['hcp.connect.canSuggest']() : m['hcp.connect.readOnly']()}
            </p>
        </div>
        <section className="p-4 bg-white rounded-2xl border border-grayscale-200 space-y-3">
            <div>
                <p className="text-xs font-medium text-grayscale-500 mb-1">
                    {m['hcp.connect.whatLabel']()}
                </p>
                <ul className="list-disc pl-5 text-sm text-grayscale-900">
                    {request.categories.map(id => (
                        <li key={id}>{categoryName(id)}</li>
                    ))}
                </ul>
            </div>
            <div>
                <p className="text-xs font-medium text-grayscale-500 mb-1">
                    {m['hcp.connect.whyLabel']()}
                </p>
                <p className="text-sm text-grayscale-900">{request.purpose.description}</p>
            </div>
            {durationChoice ? (
                <DurationPicker
                    choice={durationChoice}
                    app={request.client.name}
                    disabled={pending}
                />
            ) : (
                <div>
                    <p className="text-xs font-medium text-grayscale-500 mb-1">
                        {m['hcp.connect.howLongLabel']()}
                    </p>
                    <p className="text-sm text-grayscale-900">{durationText(request.duration)}</p>
                </div>
            )}
            {oauth && (
                <>
                    {oauth.clientIdHost && (
                        <div>
                            <p className="text-xs font-medium text-grayscale-500 mb-1">
                                {m['hcp.connect.clientHostLabel']()}
                            </p>
                            <p className="text-sm text-grayscale-900 font-mono break-all">
                                {oauth.clientIdHost}
                            </p>
                        </div>
                    )}
                    {oauth.redirectHost && (
                        <div>
                            <p className="text-xs font-medium text-grayscale-500 mb-1">
                                {m['hcp.connect.redirectHostLabel']()}
                            </p>
                            <p className="text-sm text-grayscale-900 font-mono break-all">
                                {oauth.redirectHost}
                            </p>
                        </div>
                    )}
                    <div>
                        <p className="text-xs font-medium text-grayscale-500 mb-1">
                            {m['hcp.connect.appIdLabel']()}
                        </p>
                        <p className="text-xs text-grayscale-900 font-mono break-all">
                            {request.client.id}
                        </p>
                    </div>
                    <div>
                        <p className="text-xs font-medium text-grayscale-500 mb-1">
                            {m['hcp.connect.scopesLabel']()}
                        </p>
                        <ul className="text-xs text-grayscale-900 font-mono break-all">
                            {oauth.scopes.map(scope => (
                                <li key={scope}>{scope}</li>
                            ))}
                        </ul>
                    </div>
                </>
            )}
        </section>
        {oauth?.localhostOnly && (
            <p
                role="note"
                className="p-3 bg-amber-50 border border-amber-100 rounded-2xl text-xs text-amber-800"
            >
                {m['hcp.connect.localhostWarning']()}
            </p>
        )}
        <p className="text-xs text-grayscale-500">{m['hcp.connect.stopAnytime']()}</p>
        <p className="text-xs text-grayscale-500">
            {request.offeredBy
                ? m['hcp.connect.offeredBy']({ owner: request.offeredBy })
                : m['hcp.connect.unverified']()}
        </p>
        {failed && (
            <div
                role="alert"
                className="p-3 bg-red-50 border border-red-100 rounded-2xl text-sm text-red-700"
            >
                {m['hcp.error.allow']()}
            </div>
        )}
        <div className="flex flex-col gap-2">
            <button
                type="button"
                onClick={onAllow}
                disabled={pending}
                className="w-full py-3 rounded-[20px] bg-grayscale-900 text-white text-sm font-medium disabled:opacity-50"
            >
                {pending ? (
                    <span className="flex items-center justify-center gap-2">
                        <Spinner />
                        {m['hcp.connect.allowing']()}
                    </span>
                ) : (
                    m['hcp.connect.allow']()
                )}
            </button>
            <button
                type="button"
                onClick={onDeny}
                disabled={pending}
                className="w-full py-3 rounded-[20px] border border-grayscale-300 text-sm text-grayscale-700"
            >
                {m['hcp.connect.deny']()}
            </button>
        </div>
    </div>
);

export default ConsentScreen;
