import { ShareCredentialVisual } from './ShareCredentialVisual';
import { ShareCredentialThumbnail } from './ShareCredentialThumbnail';
import { ShareCredentialMetadata } from './ShareCredentialMetadata';
import { CredentialPreviewButton } from './CredentialPreviewButton';
import React from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import { alertCircleOutline, checkmarkCircleOutline } from 'learn-card-base/icons/ionicons';
import type { SharePayload, VC } from '@learncard/types';
import { getShareCredentialCategories } from 'learn-card-base/helpers/share-links';
import * as m from '../../paraglide/messages.js';
import { credentialText, type ProofState } from './shareLinkFlow';
import { getCredentialName } from 'learn-card-base/helpers/credentialHelpers';

/**
 * Display-only projection of the published manifest, including the holder's
 * category snapshots. Legacy presentations without snapshots use credential inference.
 * Explicit props keep recipient rendering independent of the creation flow.
 *
 * `proofs` is optional and keyed by `credentialIndex`. A credential with no
 * entry never renders a badge, so the preview can never claim "verified".
 */
export interface ShareLinkPreviewProps {
    payload: Pick<SharePayload, 'presentation' | 'selection' | 'endorsements'>;
    title: string;
    note?: string;
    sharerName?: string;
    sharerAvatar?: string;
    sharedAt?: string;
    expiresAt?: string | null;
    proofs?: Readonly<Record<number, ProofState>>;
    /** Rendered above the collection when the host wants an explicit heading. */
    heading?: string;
    /** Extra summary content (for example the collection proof) below the metadata. */
    summaryExtra?: React.ReactNode;
    summaryIllustration?: React.ReactNode;
    /** Opt in to the raw original credential disclosure for each selected member. */
    showOriginal?: boolean;
    /** Saved collections are durable records rather than expiring public links. */
    showExpiry?: boolean;
    /** Overrides the default "N credentials selected" summary (e.g. for received collections). */
    countLabel?: string;
    className?: string;
    /** Optional local-only credential surface (for an exact protected resume PDF). */
    renderCredential?: (
        credential: VC,
        index: number,
        proof?: ProofState
    ) => React.ReactNode | undefined;
    /** Include shared endorsements and original JSON after this custom surface. */
    showCustomCredentialDetails?: (credential: VC, index: number) => boolean;
}

export const proofLabel = (state: ProofState): string =>
    ({
        checking: m['shareLinks.checking'](),
        verified: m['shareLinks.verified'](),
        failed: m['shareLinks.failed'](),
        unavailable: m['shareLinks.unavailable'](),
    })[state];

export const ProofBadge = ({ state }: { state: ProofState }) => (
    <span
        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
            state === 'verified'
                ? 'text-emerald-700'
                : state === 'failed'
                  ? 'text-red-700'
                  : 'text-grayscale-600'
        }`}
    >
        {state === 'checking' ? (
            <span
                aria-hidden
                className="h-3 w-3 rounded-full border-2 border-current border-t-transparent animate-spin"
            />
        ) : (
            <AppIcon icon={state === 'verified' ? checkmarkCircleOutline : alertCircleOutline} />
        )}
        {proofLabel(state)}
    </span>
);

const SharedCredentialDetails = ({
    credential,
    endorsements,
    presentation,
    proofs,
    showOriginal,
}: {
    credential: VC;
    endorsements: SharePayload['endorsements'];
    presentation: SharePayload['presentation'];
    proofs?: Readonly<Record<number, ProofState>>;
    showOriginal: boolean;
}) => (
    <>
        {endorsements.length > 0 && (
            <div className="pt-4 border-t border-grayscale-100 space-y-v3-2">
                <h3 className="text-xs font-medium text-grayscale-700">
                    {m['shareLinks.endorsements']()}
                </h3>
                {endorsements.map(item => {
                    const text = credentialText(
                        presentation.verifiableCredential[item.credentialIndex]
                    );
                    const proof = proofs?.[item.credentialIndex];
                    return (
                        <div key={item.credentialIndex} className="space-y-v3-1">
                            {text.name && (
                                <p className="text-sm text-grayscale-700 wrap-break-word">
                                    {text.name}
                                </p>
                            )}
                            {proof && <ProofBadge state={proof} />}
                        </div>
                    );
                })}
            </div>
        )}
        {showOriginal && (
            <details className="text-xs text-grayscale-600">
                <summary className="cursor-pointer py-2">{m['shareLinks.original']()}</summary>
                <pre className="mt-2 p-4 bg-grayscale-100 rounded-xl overflow-auto max-h-80 text-xs whitespace-pre-wrap break-all">
                    {JSON.stringify(credential, null, 2)}
                </pre>
            </details>
        )}
    </>
);

export const ShareLinkPreview = ({
    payload,
    title,
    note,
    sharerName,
    sharerAvatar,
    sharedAt,
    expiresAt,
    proofs,
    heading,
    summaryExtra,
    summaryIllustration,
    showOriginal = false,
    showExpiry = true,
    countLabel,
    className = '',
    renderCredential,
    showCustomCredentialDetails,
}: ShareLinkPreviewProps) => {
    const credentialCategories = getShareCredentialCategories(payload.presentation);
    return (
        <div className={`space-y-v3-5 ${className}`} data-testid="share-link-preview">
            {heading && (
                <p className="text-xs font-medium text-grayscale-500 uppercase tracking-wide">
                    {heading}
                </p>
            )}
            <section className="bg-white rounded-[20px] p-6 md:p-8 space-y-v3-4 border border-grayscale-200">
                <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-v3-3">
                        {sharerName &&
                            (showOriginal ? (
                                <div className="flex items-center gap-3">
                                    <span
                                        aria-hidden="true"
                                        className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-emerald-100 text-lg font-semibold text-grayscale-900"
                                    >
                                        {sharerName.trim().charAt(0).toUpperCase()}
                                        {sharerAvatar && (
                                            <img
                                                key={sharerAvatar}
                                                src={sharerAvatar}
                                                alt=""
                                                referrerPolicy="no-referrer"
                                                className="absolute inset-0 h-full w-full object-cover"
                                                onError={event => {
                                                    event.currentTarget.hidden = true;
                                                }}
                                            />
                                        )}
                                    </span>
                                    <div className="min-w-0">
                                        <p className="text-sm font-medium text-grayscale-900 wrap-break-word">
                                            {sharerName}
                                        </p>
                                        <p className="text-xs text-grayscale-600">
                                            {m['shareLinks.sharedWithYou']({
                                                count: String(payload.selection.length),
                                            })}
                                        </p>
                                        {sharedAt && (
                                            <time
                                                dateTime={sharedAt}
                                                className="mt-1 block text-xs text-grayscale-500"
                                            >
                                                {new Date(sharedAt).toLocaleDateString(undefined, {
                                                    year: 'numeric',
                                                    month: 'long',
                                                    day: 'numeric',
                                                })}
                                            </time>
                                        )}
                                    </div>
                                </div>
                            ) : (
                                <p className="text-xs text-grayscale-500">
                                    {m['shareLinks.sharedBy']({ name: sharerName })}
                                </p>
                            ))}
                        <h1 className="wrap-break-word text-2xl font-semibold text-grayscale-900 md:text-3xl">
                            {title}
                        </h1>
                    </div>
                    {summaryIllustration && (
                        <div className="shrink-0 [&>svg]:h-16 [&>svg]:w-16 sm:[&>svg]:h-20 sm:[&>svg]:w-20">
                            {summaryIllustration}
                        </div>
                    )}
                </div>
                {note && (
                    <p className="text-sm text-grayscale-600 leading-relaxed whitespace-pre-wrap wrap-break-word">
                        {note}
                    </p>
                )}
                <div className="flex flex-wrap gap-3 text-xs text-grayscale-500">
                    <span>
                        {countLabel ??
                            (showOriginal ? m['shareLinks.sharedCount'] : m['shareLinks.selected'])(
                                {
                                    count: String(payload.selection.length),
                                }
                            )}
                    </span>
                    {showExpiry &&
                        (expiresAt ? (
                            <span>
                                {m['shareLinks.expires']({
                                    date: new Date(expiresAt).toLocaleDateString(),
                                })}
                            </span>
                        ) : (
                            <span>{m['shareLinks.neverExpires']()}</span>
                        ))}
                </div>
                {summaryExtra}
            </section>
            <div className="space-y-v3-4">
                {payload.selection.map(({ credentialIndex }) => {
                    const credential = payload.presentation.verifiableCredential[credentialIndex];
                    const category = credentialCategories?.[credentialIndex] ?? undefined;
                    const custom = renderCredential?.(
                        credential,
                        credentialIndex,
                        proofs?.[credentialIndex]
                    );
                    const endorsements = payload.endorsements.filter(
                        item => item.targetCredentialIndex === credentialIndex
                    );
                    if (custom !== undefined) {
                        return (
                            <React.Fragment key={credentialIndex}>
                                {custom}
                                {showCustomCredentialDetails?.(credential, credentialIndex) && (
                                    <section className="bg-white rounded-[20px] p-6 md:p-8 space-y-v3-4 border border-grayscale-200">
                                        <SharedCredentialDetails
                                            credential={credential}
                                            endorsements={endorsements}
                                            presentation={payload.presentation}
                                            proofs={proofs}
                                            showOriginal={showOriginal}
                                        />
                                    </section>
                                )}
                            </React.Fragment>
                        );
                    }
                    const text = credentialText(credential);
                    const proof = proofs?.[credentialIndex];

                    const credentialTitle =
                        text.name || getCredentialName(credential) || m['shareLinks.credential']();

                    return (
                        <article
                            key={credentialIndex}
                            className="bg-white rounded-[20px] p-6 md:p-8 space-y-v3-4 border border-grayscale-200"
                        >
                            <div className="flex items-center gap-4">
                                <ShareCredentialThumbnail
                                    credential={credential}
                                    category={category}
                                />
                                <div className="min-w-0 flex-1">
                                    <h2 className="break-words text-lg font-semibold text-grayscale-900">
                                        {credentialTitle}
                                    </h2>
                                    <ShareCredentialMetadata
                                        credential={credential}
                                        category={category}
                                    />
                                </div>
                                {!showOriginal && (
                                    <CredentialPreviewButton
                                        credential={credential}
                                        category={category}
                                        sharedOriginal
                                    />
                                )}
                            </div>
                            {text.description && (
                                <p className="text-sm text-grayscale-600 leading-relaxed whitespace-pre-wrap wrap-break-word">
                                    {text.description}
                                </p>
                            )}
                            {proof && (
                                <div aria-live="polite">
                                    <ProofBadge state={proof} />
                                </div>
                            )}
                            <SharedCredentialDetails
                                credential={credential}
                                endorsements={endorsements}
                                presentation={payload.presentation}
                                proofs={proofs}
                                showOriginal={false}
                            />
                            {showOriginal && (
                                <ShareCredentialVisual
                                    credential={credential}
                                    category={category}
                                    proof={proof}
                                    endorsements={endorsements.map(
                                        item =>
                                            payload.presentation.verifiableCredential[
                                                item.credentialIndex
                                            ]
                                    )}
                                />
                            )}
                            {showOriginal && (
                                <SharedCredentialDetails
                                    credential={credential}
                                    endorsements={[]}
                                    presentation={payload.presentation}
                                    proofs={proofs}
                                    showOriginal
                                />
                            )}
                        </article>
                    );
                })}
            </div>
        </div>
    );
};

export default ShareLinkPreview;
