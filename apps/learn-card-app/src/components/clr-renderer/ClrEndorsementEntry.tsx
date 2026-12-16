import React, { useMemo, useState } from 'react';
import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react';
import { AppIcon } from 'learn-card-base/ui/icon';
import {
    ellipsisHorizontal,
    eyeOffOutline,
    eyeOutline,
    trashOutline,
} from 'learn-card-base/icons/ionicons';
import { useConfirmation, useGetVCInfo, UserProfilePicture } from 'learn-card-base';
import { getIssuanceDate } from 'learn-card-base/helpers/credentialHelpers';
import { normalizeClrCredential } from 'learn-card-base/helpers/credentials/clr/normalize';
import ClrTranscriptEvidenceList from '../clr-transcript/ClrTranscriptEvidenceList';
import { formatLocaleDate } from '../../i18n/formatters';
import * as m from '../../paraglide/messages.js';
import type { ClrChildSharedEndorsement } from './clrChildEndorsementSharing';

type EndorsementManagement = {
    visible: boolean;
    onVisibilityChange: (visible: boolean) => Promise<boolean>;
    onDelete: () => Promise<void>;
};

const actionClass =
    'flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-start text-sm font-medium data-focus:bg-grayscale-100';

export const ClrEndorsementEntry = ({
    endorsement,
    relationship,
    management,
}: ClrChildSharedEndorsement & { management?: EndorsementManagement }) => {
    const { issuerName, issuerProfileImageElement, endorsementComment } = useGetVCInfo(endorsement);
    const confirm = useConfirmation();
    const [working, setWorking] = useState(false);
    const name = issuerName?.trim() || m['endorsement.child.unknownEndorser']();
    const relation = relationship?.label?.trim();
    const statement = endorsement.description?.trim();
    const qualifications = endorsementComment?.trim();
    const issueDate = getIssuanceDate(endorsement);
    const date = issueDate ? new Date(issueDate) : undefined;
    const dateLabel =
        date && Number.isFinite(date.getTime())
            ? formatLocaleDate(date, {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                  timeZone: 'UTC',
              })
            : undefined;
    const hidden = management?.visible === false;
    const evidence = useMemo(
        () => normalizeClrCredential(endorsement).collection.evidence,
        [endorsement]
    );

    const runAction = async (action: () => Promise<unknown>) => {
        setWorking(true);
        try {
            await action();
        } finally {
            setWorking(false);
        }
    };

    return (
        <li className="grid min-w-0 gap-2.5 py-4 first:pt-0 last:pb-0">
            <div className="flex items-start gap-3">
                <div aria-hidden="true" className="size-10 shrink-0 overflow-hidden rounded-full">
                    {issuerProfileImageElement ?? (
                        <UserProfilePicture
                            user={{ name }}
                            customContainerClass="h-full w-full text-base"
                        />
                    )}
                </div>
                <div className="min-w-0 flex-1">
                    <p className="wrap-anywhere text-sm font-semibold text-grayscale-900">{name}</p>
                    {(relation || dateLabel || hidden) && (
                        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm leading-snug text-grayscale-600">
                            {relation && <span className="wrap-anywhere">{relation}</span>}
                            {dateLabel && (
                                <time className="whitespace-nowrap" dateTime={issueDate}>
                                    {dateLabel}
                                </time>
                            )}
                            {hidden && (
                                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                    <AppIcon
                                        aria-hidden="true"
                                        icon={eyeOffOutline}
                                        className="size-4"
                                    />
                                    {m['endorsement.fullview.hidden']()}
                                </span>
                            )}
                        </div>
                    )}
                </div>
                {management && (
                    <Menu as="div" className="relative shrink-0">
                        <MenuButton
                            type="button"
                            disabled={working}
                            aria-label={m['endorsement.child.entryActions']({ name })}
                            className="flex size-10 items-start justify-center rounded-xl pt-0.5 text-grayscale-700 hover:bg-grayscale-100 focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-50"
                        >
                            <AppIcon
                                aria-hidden="true"
                                icon={ellipsisHorizontal}
                                className="size-5"
                            />
                        </MenuButton>
                        <MenuItems
                            modal={false}
                            className="absolute end-0 top-full z-20 mt-1 w-max min-w-44 max-w-[calc(100vw-3rem)] rounded-2xl border border-grayscale-200 bg-white p-1 shadow-bottom-2-4 focus:outline-none"
                        >
                            <MenuItem
                                as="button"
                                type="button"
                                className={`${actionClass} text-grayscale-900`}
                                onClick={() =>
                                    void runAction(() =>
                                        management.onVisibilityChange(!management.visible)
                                    )
                                }
                            >
                                <AppIcon
                                    aria-hidden="true"
                                    icon={hidden ? eyeOutline : eyeOffOutline}
                                    className="size-4"
                                />
                                {hidden
                                    ? m['endorsement.child.show']()
                                    : m['endorsement.child.hide']()}
                            </MenuItem>
                            <MenuItem
                                as="button"
                                type="button"
                                className={`${actionClass} text-rose-600`}
                                onClick={() =>
                                    void runAction(async () => {
                                        if (
                                            await confirm({
                                                text: m['endorsement.child.confirmDelete']({
                                                    name,
                                                }),
                                                confirmText: m['endorsement.delete.confirm'](),
                                                cancelText: m['common.cancel'](),
                                                confirmButtonClassName: 'bg-rose-600 text-white',
                                            })
                                        )
                                            await management.onDelete();
                                    })
                                }
                            >
                                <AppIcon
                                    aria-hidden="true"
                                    icon={trashOutline}
                                    className="size-4"
                                />
                                {m['endorsement.child.delete']()}
                            </MenuItem>
                        </MenuItems>
                    </Menu>
                )}
            </div>
            {statement && (
                <p className="whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed text-grayscale-900">
                    {statement}
                </p>
            )}
            {qualifications && (
                <dl className="grid gap-0.5">
                    <dt className="text-xs font-medium text-grayscale-600">
                        {m['endorsement.fullview.qualifications']()}
                    </dt>
                    <dd className="whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed text-grayscale-700">
                        {qualifications}
                    </dd>
                </dl>
            )}
            <ClrTranscriptEvidenceList evidence={evidence} inline />
        </li>
    );
};
