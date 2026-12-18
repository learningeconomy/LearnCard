import React from 'react';
import type { Updater } from 'use-immer';
import type { ConsentFlowContractDetails, ConsentFlowTerms } from '@learncard/types';

import * as m from '../../paraglide/messages.js';
import type { GrantDuration } from 'learn-card-base/hcp/grantDuration';

import { categoryName } from '../hcp/hcpModel';
import GrantDurationPicker, {
    grantDurationLabel,
    grantUntilText,
} from '../hcp/GrantDurationPicker';
import {
    chosenHcpCategories,
    contractHcpCategories,
    hasHcpSection,
    needsHcpChoice,
    toggleHcpCategory,
} from './hcpTerms';

/** LC-2462 review: each live grant's own end, or why it can't be shown. */
export type GrantedHcpAccess =
    | { status: 'loading' }
    | { status: 'error' }
    | { status: 'grants'; grants: { clientId: string; name: string; expiresAt: string | null }[] };

type ConsentFlowHcpAccessProps = {
    contractDetails: ConsentFlowContractDetails;
    terms: ConsentFlowTerms;
    setTerms: Updater<ConsentFlowTerms>;
    /** Show the choice without letting it change. */
    readOnly?: boolean;
    /**
     * LC-2462: how long the person allows it. With `onDurationChange`, they pick any length
     * up to the contract's; without, the contract's length is shown as text.
     */
    duration?: GrantDuration;
    onDurationChange?: (duration: GrantDuration) => void;
    /**
     * LC-2462: how long each app's live grant under this contract lasts. Shown in place of
     * the contract's length, which is only the most it offers. Loading and error say so
     * rather than showing a length, and no live grant says no app can see the info.
     */
    grantedAccess?: GrantedHcpAccess;
};

/**
 * LC-2421: which of the contract's HCP categories the person allows. The choice is
 * `terms.hcp.categories`, so it is saved with the rest of their ConsentFlow terms and
 * the HCP grant follows it. Why comes from the contract; for how long is the person's pick
 * (LC-2462) when `onDurationChange` is given, else the contract's.
 */
const ConsentFlowHcpAccess: React.FC<ConsentFlowHcpAccessProps> = ({
    contractDetails,
    terms,
    setTerms,
    readOnly = false,
    duration,
    onDurationChange,
    grantedAccess,
}) => {
    const { contract } = contractDetails;
    if (!hasHcpSection(contract) || !contract.hcp) return null;

    const chosen = new Set(chosenHcpCategories(terms, contract));
    const purposes = [...new Set(contract.hcp.purposes.map(purpose => purpose.description))];
    const app = contractDetails.name;
    const picking = !!onDurationChange && duration !== undefined;

    return (
        <section
            data-testid="consent-hcp-access"
            aria-labelledby="consent-hcp-access-title"
            className="text-sm leading-relaxed text-grayscale-600 rounded-2xl border border-grayscale-200 bg-white w-full p-4 flex flex-col gap-4"
        >
            <div className="flex flex-col gap-1">
                <h4
                    id="consent-hcp-access-title"
                    className="text-grayscale-900 text-sm font-medium leading-relaxed"
                >
                    {m['hcp.access.title']()}
                </h4>
                <p className="text-grayscale-600 text-sm">{m['hcp.access.intro']({ app })}</p>
                <p className="text-grayscale-600 text-xs">{m['hcp.connect.readOnly']()}</p>
            </div>

            <fieldset className="flex flex-col gap-2">
                <legend className="sr-only">{m['hcp.access.groupLabel']({ app })}</legend>
                {contractHcpCategories(contract).map(category => {
                    const name = categoryName(category);
                    return (
                        <label
                            key={category}
                            className="flex items-center justify-between gap-3 py-1"
                        >
                            <span className="text-grayscale-900 text-sm font-medium">{name}</span>
                            <input
                                type="checkbox"
                                role="switch"
                                className="h-5 w-5 accent-emerald-700 disabled:opacity-60"
                                checked={chosen.has(category)}
                                disabled={readOnly}
                                aria-label={name}
                                onChange={event =>
                                    setTerms(current =>
                                        toggleHcpCategory(
                                            current,
                                            contract,
                                            category,
                                            event.target.checked
                                        )
                                    )
                                }
                            />
                        </label>
                    );
                })}
            </fieldset>

            {!readOnly && needsHcpChoice(terms, contract) && (
                <p role="alert" className="text-xs text-amber-700">
                    {m['hcp.access.chooseOne']()}
                </p>
            )}

            <dl className="flex flex-col gap-2">
                <div>
                    <dt className="text-xs font-medium text-grayscale-700">
                        {m['hcp.connect.whyLabel']()}
                    </dt>
                    <dd className="text-sm text-grayscale-900">{purposes.join(' · ')}</dd>
                </div>
                {!picking && (
                    <div>
                        <dt className="text-xs font-medium text-grayscale-700">
                            {m['hcp.connect.howLongLabel']()}
                        </dt>
                        <dd className="text-sm text-grayscale-900">
                            <GrantedLength
                                granted={grantedAccess}
                                fallback={contract.hcp.duration}
                            />
                        </dd>
                    </div>
                )}
            </dl>

            {picking && (
                <GrantDurationPicker
                    value={duration}
                    onChange={onDurationChange}
                    max={contract.hcp.duration}
                />
            )}
        </section>
    );
};

/**
 * One live grant reads as its end. Several (a contract can name several apps, each with its
 * own grant) read one line per app, so no app's end stands for the others.
 */
const GrantedLength: React.FC<{ granted?: GrantedHcpAccess; fallback: GrantDuration }> = ({
    granted,
    fallback,
}) => {
    if (!granted) return <>{grantDurationLabel(fallback)}</>;
    if (granted.status === 'grants' && granted.grants.length === 0) {
        return <>{m['hcp.apps.emptyTitle']()}</>;
    }
    if (granted.status === 'loading') return <>{m['common.loading']()}</>;
    if (granted.status === 'error') return <>{m['common.unknown']()}</>;
    if (granted.grants.length === 1) return <>{grantUntilText(granted.grants[0]!.expiresAt)}</>;
    return (
        <ul className="flex flex-col gap-1">
            {granted.grants.map(grant => (
                <li key={grant.clientId}>
                    {grant.name}: {grantUntilText(grant.expiresAt)}
                </li>
            ))}
        </ul>
    );
};

export default ConsentFlowHcpAccess;
