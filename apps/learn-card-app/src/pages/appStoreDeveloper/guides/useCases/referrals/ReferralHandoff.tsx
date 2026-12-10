import { useId, useState, type ReactNode } from 'react';
import { Clipboard } from '@capacitor/clipboard';
import { IonIcon, IonSpinner } from '@ionic/react';
import {
    chevronDownOutline,
    closeOutline,
    copyOutline,
    downloadOutline,
    informationCircleOutline,
    keyOutline,
    lockClosedOutline,
    openOutline,
    refreshOutline,
} from 'ionicons/icons';

import * as m from '../../../../../paraglide/messages.js';
import { REFERRAL_INPUT, REFERRAL_PRIMARY, REFERRAL_SECONDARY } from './ReferralGuideFields';
import {
    isReferralWebhookUrl,
    useReferralHandoff,
    type ReferralHandoffCredentials,
    type ReferralHandoffOptions,
} from './useReferralHandoff';

const secondary = `inline-flex items-center justify-center gap-2 border-solid bg-white ${REFERRAL_SECONDARY}`;

const DataRow = ({ label, children }: { label: string; children: ReactNode }) => (
    <div className="flex min-w-0 flex-col gap-1.5">
        <dt className="text-xs font-medium leading-5 text-grayscale-700">{label}</dt>
        <dd className="m-0 rounded-xl bg-grayscale-100 px-3 py-2.5 text-xs leading-5 text-grayscale-900 [overflow-wrap:anywhere]">
            {children}
        </dd>
    </div>
);

const Value = ({ value }: { value: string }) => (
    <code className="block text-start font-mono leading-5" dir="ltr">
        {value}
    </code>
);

const serialize = (credentials: ReferralHandoffCredentials): string =>
    `${JSON.stringify(credentials, null, 2)}\n`;

const download = (credentials: ReferralHandoffCredentials): void => {
    const url = URL.createObjectURL(
        new Blob([serialize(credentials)], { type: 'application/json' })
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `referral-handoff-${credentials.referrerId}.json`;
    try {
        link.click();
    } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
};

export const ReferralHandoff = ({
    program,
    contractUri,
    disabled = false,
    defaultWebhookUrl = '',
    onWebhookChanged,
}: ReferralHandoffOptions & { disabled?: boolean; defaultWebhookUrl?: string }) => {
    const id = useId();
    const [selection, setSelection] = useState('');
    const [confirmedRotation, setConfirmedRotation] = useState(false);
    const [webhookInput, setWebhookInput] = useState<{
        network: string;
        referrer: string;
        url: string;
    }>();
    const [invalidWebhook, setInvalidWebhook] = useState(false);
    const [copying, setCopying] = useState(false);
    const [copyStatus, setCopyStatus] = useState<'copied' | 'failed'>();
    const handoff = useReferralHandoff({ program, contractUri, onWebhookChanged });
    const credentials = handoff.credentials;
    const referrerId = program.referrers.includes(selection)
        ? selection
        : (program.referrers[0] ?? '');
    const environment = {
        local: m['developerPortal.guides.referrals.live.local'](),
        staging: m['developerPortal.guides.referrals.live.staging'](),
        production: m['developerPortal.guides.referrals.live.production'](),
        custom: m['developerPortal.guides.referrals.handoff.customNetwork'](),
    }[handoff.environment];
    const busy = disabled || Boolean(handoff.operation) || copying;
    const webhookUrl =
        webhookInput?.network === handoff.network && webhookInput.referrer === referrerId
            ? webhookInput.url
            : defaultWebhookUrl;
    const pausedWebhook =
        handoff.webhook?.kind === 'configured' && !handoff.webhook.enabledAt
            ? handoff.webhook
            : undefined;
    const showWebhook = !!(
        credentials?.integrationId ||
        program.delivery?.webhook ||
        program.delivery?.webhookEnv ||
        handoff.webhook?.kind === 'failed'
    );

    const resetTransientState = (): void => {
        setConfirmedRotation(false);
        setInvalidWebhook(false);
        setCopyStatus(undefined);
    };

    const copy = async (): Promise<void> => {
        if (!credentials || busy) return;
        setCopyStatus(undefined);
        setCopying(true);
        try {
            await Clipboard.write({ string: serialize(credentials) });
            setCopyStatus('copied');
        } catch {
            setCopyStatus('failed');
        } finally {
            setCopying(false);
        }
    };

    return (
        <section
            aria-labelledby={`${id}-heading`}
            className="flex min-w-0 flex-col gap-5 rounded-[20px] border border-solid border-grayscale-200 bg-white p-4 sm:p-5"
        >
            <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <h3
                    id={`${id}-heading`}
                    className="flex min-w-0 items-center gap-2.5 text-base font-semibold leading-6 text-grayscale-900"
                >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-grayscale-100 text-grayscale-800">
                        <IonIcon icon={keyOutline} aria-hidden="true" className="size-5" />
                    </span>
                    {m['developerPortal.guides.referrals.handoff.title']()}
                </h3>
                <span className="rounded-full bg-grayscale-100 px-2.5 py-1 text-xs font-medium text-grayscale-700">
                    {environment}
                </span>
            </header>
            <div className="flex min-w-0 flex-col gap-1.5">
                <label
                    htmlFor={`${id}-referrer`}
                    className="block text-xs font-medium text-grayscale-700"
                >
                    {m['developerPortal.guides.referrals.handoff.recipient']()}
                </label>
                <select
                    id={`${id}-referrer`}
                    value={credentials?.referrerId ?? referrerId}
                    disabled={busy || Boolean(credentials) || Boolean(handoff.unresolvedGrant)}
                    onChange={event => {
                        resetTransientState();
                        handoff.clear();
                        setSelection(event.target.value);
                    }}
                    className={REFERRAL_INPUT}
                >
                    {program.referrers.map(referrer => (
                        <option key={referrer} value={referrer}>
                            {referrer}
                        </option>
                    ))}
                </select>
            </div>
            {!credentials && !handoff.unresolvedGrant && (
                <div className="flex min-w-0 flex-col items-start gap-4">
                    <div className="flex w-full min-w-0 flex-col gap-1.5">
                        <label
                            htmlFor={`${id}-webhook`}
                            className="block text-xs font-medium text-grayscale-700"
                        >
                            {m['developerPortal.guides.referrals.handoff.webhookUrl']()}
                        </label>
                        <input
                            id={`${id}-webhook`}
                            type="url"
                            dir="ltr"
                            autoComplete="off"
                            spellCheck={false}
                            disabled={busy}
                            aria-describedby={`${id}-webhook-hint`}
                            aria-invalid={invalidWebhook}
                            value={webhookUrl}
                            maxLength={2048}
                            onChange={event => {
                                setInvalidWebhook(false);
                                setWebhookInput({
                                    network: handoff.network,
                                    referrer: referrerId,
                                    url: event.currentTarget.value,
                                });
                            }}
                            className={`${REFERRAL_INPUT} ph-no-capture sentry-block`}
                            data-sentry-block
                        />
                        <p
                            id={`${id}-webhook-hint`}
                            className="text-xs leading-relaxed text-grayscale-600"
                        >
                            {m['developerPortal.guides.referrals.handoff.webhookUrlHint']()}
                        </p>
                        {invalidWebhook && (
                            <p role="alert" className="text-sm text-red-700">
                                {m['developerPortal.guides.referrals.handoff.webhookUrlInvalid']()}
                            </p>
                        )}
                    </div>
                    <button
                        type="button"
                        disabled={busy || !referrerId || !contractUri}
                        onClick={() => {
                            resetTransientState();
                            const requested = webhookUrl.trim();
                            if (requested && !isReferralWebhookUrl(requested)) {
                                setInvalidWebhook(true);
                                return;
                            }
                            void handoff.generate(referrerId, requested);
                        }}
                        className={`inline-flex items-center justify-center gap-2 ${REFERRAL_PRIMARY}`}
                    >
                        {handoff.operation === 'create' ? (
                            <>
                                <IonSpinner name="crescent" className="size-4" aria-hidden="true" />
                                {m['developerPortal.guides.referrals.handoff.generating']()}
                            </>
                        ) : (
                            <>
                                <IonIcon
                                    icon={keyOutline}
                                    aria-hidden="true"
                                    className="size-4 shrink-0"
                                />
                                {m['developerPortal.guides.referrals.handoff.generate']()}
                            </>
                        )}
                    </button>
                </div>
            )}
            {handoff.unresolvedGrant && (
                <div
                    role="alert"
                    className="flex min-w-0 flex-col items-start gap-3 rounded-xl border border-solid border-amber-100 bg-amber-50 p-3 text-sm text-amber-900"
                >
                    <p>{m['developerPortal.guides.referrals.handoff.cleanupFailed']()}</p>
                    <p className="break-all">
                        <Value value={handoff.unresolvedGrant} />
                    </p>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={handoff.clear}
                        className={secondary}
                    >
                        {m['developerPortal.guides.referrals.handoff.dismiss']()}
                    </button>
                </div>
            )}
            {handoff.error === 'create' && !handoff.unresolvedGrant && (
                <p
                    role="alert"
                    className="rounded-xl border border-solid border-red-100 bg-red-50 p-3 text-sm text-red-700"
                >
                    {m['developerPortal.guides.referrals.handoff.createFailed']()}
                </p>
            )}
            {credentials && (
                <div className="flex min-w-0 flex-col gap-4">
                    <p className="flex items-start gap-2.5 rounded-xl bg-amber-50 p-3 text-sm leading-relaxed text-amber-900">
                        <IonIcon
                            icon={lockClosedOutline}
                            aria-hidden="true"
                            className="mt-0.5 size-4 shrink-0"
                        />
                        {m['developerPortal.guides.referrals.handoff.once']()}
                    </p>
                    <dl
                        className="ph-no-capture sentry-block m-0 flex min-w-0 flex-col gap-3"
                        data-sentry-block
                    >
                        <DataRow label={m['developerPortal.guides.referrals.handoff.token']()}>
                            <Value value={credentials.apiToken} />
                        </DataRow>
                        {credentials.webhookSecret && (
                            <DataRow
                                label={m[
                                    'developerPortal.guides.referrals.handoff.webhookSecret'
                                ]()}
                            >
                                <Value value={credentials.webhookSecret} />
                            </DataRow>
                        )}
                    </dl>
                    {showWebhook && (pausedWebhook || !credentials.webhookSecret) && (
                        <div className="flex min-w-0 flex-col items-start gap-3 rounded-xl border border-solid border-grayscale-200 p-3 text-sm leading-relaxed text-grayscale-700">
                            {pausedWebhook ? (
                                <>
                                    <p>
                                        {m[
                                            'developerPortal.guides.referrals.handoff.webhookPaused'
                                        ]()}
                                    </p>
                                    <details
                                        className="ph-no-capture sentry-block w-full min-w-0 text-xs"
                                        data-sentry-block
                                    >
                                        <summary className="cursor-pointer py-1 font-medium text-grayscale-900">
                                            {m[
                                                'developerPortal.guides.referrals.handoff.webhookReceiver'
                                            ]()}
                                        </summary>
                                        <div className="rounded-lg bg-grayscale-100 p-2 [overflow-wrap:anywhere]">
                                            <Value value={pausedWebhook.url} />
                                        </div>
                                    </details>
                                    <button
                                        type="button"
                                        disabled={busy}
                                        className={secondary}
                                        onClick={() => {
                                            setCopyStatus(undefined);
                                            void handoff.enableWebhook();
                                        }}
                                    >
                                        {handoff.operation === 'enable-webhook' ? (
                                            <>
                                                <IonSpinner
                                                    name="crescent"
                                                    className="size-4"
                                                    aria-hidden="true"
                                                />
                                                {m[
                                                    'developerPortal.guides.referrals.handoff.enablingWebhook'
                                                ]()}
                                            </>
                                        ) : (
                                            <>
                                                <IonIcon
                                                    icon={refreshOutline}
                                                    aria-hidden="true"
                                                    className="size-4 shrink-0"
                                                />
                                                {m[
                                                    'developerPortal.guides.referrals.handoff.enableWebhook'
                                                ]()}
                                            </>
                                        )}
                                    </button>
                                </>
                            ) : handoff.webhook?.kind === 'configured' &&
                              handoff.webhook.hasSecret ? (
                                <>
                                    <p>
                                        {m[
                                            'developerPortal.guides.referrals.handoff.webhookExisting'
                                        ]()}
                                    </p>
                                    <label className="flex items-start gap-2 text-xs text-grayscale-700">
                                        <input
                                            type="checkbox"
                                            checked={confirmedRotation}
                                            disabled={busy}
                                            className="mt-0.5 size-4 shrink-0 accent-emerald-600"
                                            onChange={event =>
                                                setConfirmedRotation(event.target.checked)
                                            }
                                        />
                                        {m[
                                            'developerPortal.guides.referrals.handoff.rotateConfirm'
                                        ]()}
                                    </label>
                                    <button
                                        type="button"
                                        disabled={busy || !confirmedRotation}
                                        className={secondary}
                                        onClick={() => {
                                            setCopyStatus(undefined);
                                            void handoff.rotateWebhook(confirmedRotation);
                                            setConfirmedRotation(false);
                                        }}
                                    >
                                        {handoff.operation === 'rotate' ? (
                                            <>
                                                <IonSpinner
                                                    name="crescent"
                                                    className="size-4"
                                                    aria-hidden="true"
                                                />
                                                {m[
                                                    'developerPortal.guides.referrals.handoff.rotating'
                                                ]()}
                                            </>
                                        ) : (
                                            <>
                                                <IonIcon
                                                    icon={keyOutline}
                                                    aria-hidden="true"
                                                    className="size-4 shrink-0"
                                                />
                                                {m[
                                                    'developerPortal.guides.referrals.handoff.rotate'
                                                ]()}
                                            </>
                                        )}
                                    </button>
                                </>
                            ) : (
                                <>
                                    <p>
                                        {handoff.webhook?.kind === 'missing'
                                            ? m[
                                                  'developerPortal.guides.referrals.handoff.webhookMissing'
                                              ]()
                                            : m[
                                                  'developerPortal.guides.referrals.handoff.webhookFailed'
                                              ]()}
                                    </p>
                                    <button
                                        type="button"
                                        disabled={busy}
                                        className={secondary}
                                        onClick={() => void handoff.checkWebhook()}
                                    >
                                        {handoff.operation === 'check-webhook' ? (
                                            <>
                                                <IonSpinner
                                                    name="crescent"
                                                    className="size-4"
                                                    aria-hidden="true"
                                                />
                                                {m[
                                                    'developerPortal.guides.referrals.handoff.checkingWebhook'
                                                ]()}
                                            </>
                                        ) : (
                                            <>
                                                <IonIcon
                                                    icon={refreshOutline}
                                                    aria-hidden="true"
                                                    className="size-4 shrink-0"
                                                />
                                                {m[
                                                    'developerPortal.guides.referrals.handoff.retryWebhook'
                                                ]()}
                                            </>
                                        )}
                                    </button>
                                </>
                            )}
                            {handoff.error === 'rotation' && (
                                <p role="alert" className="text-red-700">
                                    {m['developerPortal.guides.referrals.handoff.rotationFailed']()}
                                </p>
                            )}
                        </div>
                    )}
                    {handoff.error === 'enable-webhook' && (
                        <p role="alert" className="text-sm text-red-700">
                            {m['developerPortal.guides.referrals.handoff.enableWebhookFailed']()}
                        </p>
                    )}
                    <div className="flex flex-wrap gap-2.5 border-t border-solid border-grayscale-200 pt-4">
                        <button
                            type="button"
                            className={`inline-flex items-center justify-center gap-2 ${REFERRAL_PRIMARY}`}
                            disabled={busy}
                            onClick={() => void copy()}
                        >
                            {copying ? (
                                <>
                                    <IonSpinner
                                        name="crescent"
                                        className="size-4"
                                        aria-hidden="true"
                                    />
                                    {m['developerPortal.guides.referrals.handoff.copying']()}
                                </>
                            ) : (
                                <>
                                    <IonIcon
                                        icon={copyOutline}
                                        aria-hidden="true"
                                        className="size-4 shrink-0"
                                    />
                                    {m['developerPortal.guides.referrals.handoff.copy']()}
                                </>
                            )}
                        </button>
                        <button
                            type="button"
                            className={secondary}
                            disabled={busy}
                            onClick={() => download(credentials)}
                        >
                            <IonIcon
                                icon={downloadOutline}
                                aria-hidden="true"
                                className="size-4 shrink-0"
                            />
                            {m['developerPortal.guides.referrals.handoff.download']()}
                        </button>
                    </div>
                    {copyStatus === 'copied' && (
                        <p role="status" className="text-sm text-emerald-800">
                            {m['developerPortal.guides.referrals.handoff.copied']()}
                        </p>
                    )}
                    {copyStatus === 'failed' && (
                        <p role="alert" className="text-sm text-red-700">
                            {m['developerPortal.guides.referrals.handoff.copyFailed']()}
                        </p>
                    )}
                    <button
                        type="button"
                        className="inline-flex items-center gap-2 self-start rounded-[20px] px-3 py-2.5 text-start text-sm font-medium text-grayscale-700 transition-colors hover:bg-grayscale-100 disabled:opacity-40"
                        disabled={busy}
                        onClick={() => {
                            resetTransientState();
                            setWebhookInput(undefined);
                            handoff.clear();
                        }}
                    >
                        <IonIcon
                            icon={closeOutline}
                            aria-hidden="true"
                            className="size-4 shrink-0"
                        />
                        {m['developerPortal.guides.referrals.handoff.dismiss']()}
                    </button>
                </div>
            )}
            <details className="group rounded-xl border border-solid border-grayscale-200">
                <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-xl px-3 py-3 text-sm font-medium text-grayscale-800 hover:bg-grayscale-10 focus-visible:outline-2 focus-visible:outline-emerald-500 [&::-webkit-details-marker]:hidden">
                    <IonIcon
                        icon={informationCircleOutline}
                        aria-hidden="true"
                        className="size-4 shrink-0 text-grayscale-600"
                    />
                    <span className="min-w-0 flex-1">
                        {m['developerPortal.guides.referrals.handoff.connectionDetails']()}
                    </span>
                    <IonIcon
                        icon={chevronDownOutline}
                        aria-hidden="true"
                        className="size-4 shrink-0 text-grayscale-600 group-open:rotate-180"
                    />
                </summary>
                <dl className="m-0 flex min-w-0 flex-col gap-4 px-3 pb-4 pt-2">
                    <DataRow label={m['developerPortal.guides.referrals.live.handoff']()}>
                        <Value value={contractUri} />
                    </DataRow>
                    <DataRow label={m['developerPortal.guides.referrals.handoff.network']()}>
                        <Value value={handoff.network} />
                    </DataRow>
                </dl>
            </details>
            <a
                href={handoff.documentationUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 self-start text-xs font-medium text-grayscale-900 underline underline-offset-4"
            >
                <IonIcon icon={openOutline} aria-hidden="true" className="size-4 shrink-0" />
                {m['developerPortal.guides.referrals.launch.integrationGuide']()}
            </a>
        </section>
    );
};
