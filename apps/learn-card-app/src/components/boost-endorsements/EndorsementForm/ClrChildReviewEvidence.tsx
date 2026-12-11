import React, { useMemo } from 'react';
import type { UnsignedVC } from '@learncard/types';
import { normalizeClrCredential } from 'learn-card-base/helpers/credentials/clr/normalize';
import {
    openAttachmentUrl,
    toSafeFileName,
} from 'learn-card-base/helpers/credentials/clr/evidence';
import * as m from '../../../paraglide/messages.js';

const getWebResource = (id?: string): string | undefined => {
    if (!id) return undefined;
    try {
        const url = new URL(id);
        return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
    } catch {
        return undefined;
    }
};

export const ClrChildReviewEvidence = ({ credential }: { credential: UnsignedVC }) => {
    const evidence = useMemo(
        // The input is the independently verified child. Read only its own credential/subject
        // evidence, not the aggregate transcript display model (which includes other records).
        () => normalizeClrCredential(credential).collection.evidence,
        [credential]
    );
    if (!evidence.length) return null;

    const actionClass =
        'wrap-anywhere rounded-sm text-start text-sm font-medium text-grayscale-900 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-emerald-600';

    return (
        <section className="grid w-full gap-2 border-t border-grayscale-100 px-4 py-4">
            <h3 className="text-sm font-semibold text-grayscale-900">
                {m['endorsement.child.supportingEvidence']()}
            </h3>
            <ul className="grid gap-3">
                {evidence.map((item, index) => {
                    const name = item.name?.value ?? m['clrRenderer.evidence']();
                    const description = item.description?.value;
                    const narrative = item.narrative?.value;
                    const id = item.id?.value;
                    const href = getWebResource(id);
                    const inline = id?.match(
                        /^data:(application\/pdf|image\/(?:png|jpeg|gif|webp));base64,/
                    );
                    return (
                        <li key={index} className="grid justify-items-start gap-1">
                            {href ? (
                                <a
                                    href={href}
                                    target="_blank"
                                    rel="noreferrer"
                                    className={actionClass}
                                >
                                    {name}
                                </a>
                            ) : inline ? (
                                <button
                                    type="button"
                                    className={actionClass}
                                    onClick={() =>
                                        void openAttachmentUrl(id, toSafeFileName(name, inline[1]))
                                    }
                                >
                                    {name}
                                </button>
                            ) : (
                                <p className="wrap-anywhere text-sm font-medium text-grayscale-900">
                                    {name}
                                </p>
                            )}
                            {description && (
                                <p className="wrap-anywhere text-sm whitespace-pre-wrap text-grayscale-700">
                                    {description}
                                </p>
                            )}
                            {narrative && narrative !== description && (
                                <p className="wrap-anywhere text-sm whitespace-pre-wrap text-grayscale-700">
                                    {narrative}
                                </p>
                            )}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
};
