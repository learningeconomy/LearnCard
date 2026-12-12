import React from 'react';
import { useFlags } from 'launchdarkly-react-client-sdk';
import ShareLinkCreate from '../../share-links/ShareLinkCreate';

import * as m from '../../../paraglide/messages.js';
import TrashBin from '../../svgs/TrashBin';
import Settings from '../../svgs/Settings';
import CirclePlus from '../../svgs/CirclePlus';
import ShareBoostLink from './ShareBoostLink';
import JsonPreviewModal from './JsonPreviewModal';
import BracketsIcon from '../../svgs/BracketsIcon';
import ReplyIcon from 'learn-card-base/svgs/ReplyIcon';
import TimeCircle from 'learn-card-base/svgs/TimeCircle';

import { ModalTypes, useModal, useConfirmation, useGetRecordForUri } from 'learn-card-base';

import { VC, UnsignedVC } from '@learncard/types';
import { BoostMenuType } from '../hooks/useBoostMenu';
import { LCR } from 'learn-card-base/types/credential-records';
import { useHcpHeldCredentialsEnabled } from '../../../pages/hcp/useHcpHeldCredentialsEnabled';
import {
    canAddToMyInfo,
    useAddCredentialToMyInfo,
} from '../../../pages/hcp/useAddCredentialToMyInfo';

type BoostOptionsMenuProps = {
    handleCloseModal: () => void;
    handleDelete: () => Promise<void>;
    boost: VC | UnsignedVC;
    boostUri?: string;
    record?: Partial<LCR>;
    menuType?: BoostMenuType;
    categoryType?: string;
    handleManageIssuances?: () => void;
    /**
     * Earned credentials only: opens the previous-version history sheet. Provided by the
     * caller only when encrypted local history exists on the record.
     */
    onViewHistory?: () => void;
    /**
     * For managed boosts: whether the boost is a DRAFT. Deleting is only offered for drafts
     * (a LIVE managed boost has issued credentials). When omitted, delete is left enabled to
     * preserve existing behavior for non-status-aware callers.
     */
    isDraft?: boolean;
};

const BoostOptionsMenu: React.FC<BoostOptionsMenuProps> = ({
    handleCloseModal,
    handleDelete,
    boost,
    boostUri,
    record: _record,
    menuType,
    categoryType,
    handleManageIssuances,
    onViewHistory,
    isDraft,
}) => {
    const confirm = useConfirmation();
    const flags = useFlags();
    const heldCredentialsEnabled = useHcpHeldCredentialsEnabled();
    const addToMyInfo = useAddCredentialToMyInfo();

    const { newModal, closeModal, closeAllModals } = useModal({
        desktop: ModalTypes.Center,
        mobile: ModalTypes.Center,
    });

    const { data: retrievedRecord } = useGetRecordForUri(
        _record?.uri,
        Boolean(menuType === BoostMenuType.earned && !_record?.id && _record?.uri)
    );

    const record = retrievedRecord || _record;

    const presentShareBoostLink = () => {
        newModal(
            <ShareBoostLink
                handleClose={closeModal}
                boost={boost}
                boostUri={boostUri || record?.uri}
                credentialRecordUri={record?.uri}
                categoryType={categoryType!}
                onShareWithOtherCredentials={
                    flags?.shareMultipleEnabled === true &&
                    menuType === BoostMenuType.earned &&
                    record?.uri
                        ? () =>
                              newModal(
                                  <ShareLinkCreate
                                      initialSelectedUri={record.uri}
                                      onDismiss={closeModal}
                                  />,
                                  {},
                                  { mobile: ModalTypes.FullScreen, desktop: ModalTypes.FullScreen }
                              )
                        : undefined
                }
            />,
            {},
            { mobile: ModalTypes.FullScreen, desktop: ModalTypes.FullScreen }
        );
    };

    const handleShare = async () => {
        handleCloseModal?.();
        presentShareBoostLink();
    };

    const selfBoostConfirmationAlert = async () => {
        await confirm({
            text: m['boost.confirmDelete'](),
            onConfirm: async () => {
                await handleDelete();
                closeAllModals();
            },
            cancelButtonClassName:
                'cancel-btn text-grayscale-900 bg-grayscale-200 py-2 rounded-[40px] font-bold px-2 w-[100px]',
            confirmButtonClassName:
                'confirm-btn bg-grayscale-900 text-white py-2 rounded-[40px] font-bold px-2 w-[100px]',
        });
    };

    const presentViewJsonModal = () => {
        newModal(
            <JsonPreviewModal boost={boost} />,
            {},
            { desktop: ModalTypes.FullScreen, mobile: ModalTypes.FullScreen }
        );
    };

    const boostMenuOptions: {
        id?: number;
        title?: string;
        icon?: React.ReactNode;
        onClick?: () => void;
    }[] = [];

    if (menuType === BoostMenuType.managed && handleManageIssuances) {
        boostMenuOptions.push({
            id: 0,
            title: m['boost.menu.manageIssuances'](),
            icon: <Settings className="text-grayscale-900 w-5 h-5" />,
            onClick: () => handleManageIssuances(),
        });
    }

    // Managed boosts: only offer Delete on DRAFTs (a LIVE managed boost has issued
    // credentials). `isDraft === undefined` preserves prior always-on behavior for callers
    // that don't pass status. Other menu types fall back to "has a record" as before.
    const canDelete = menuType === BoostMenuType.managed ? isDraft !== false : Boolean(record?.id);

    if (canDelete) {
        boostMenuOptions.push({
            id: 1,
            title: m['common.delete'](),
            icon: <TrashBin className="text-grayscale-900" />,
            onClick: () => selfBoostConfirmationAlert(),
        });
    }

    if (menuType === BoostMenuType.earned) {
        boostMenuOptions.push({
            id: 2,
            title: m['common.share'](),
            icon: <ReplyIcon version="2" className="text-grayscale-900" />,
            onClick: () => handleShare(),
        });

        // LC-2419: a person can add a credential they hold to My info (HCP).
        const heldUri = record?.uri || boostUri;
        if (heldCredentialsEnabled && heldUri && canAddToMyInfo(boost, heldUri)) {
            boostMenuOptions.push({
                id: 5,
                title: m['hcp.credentials.addToMyInfo'](),
                icon: <CirclePlus className="text-grayscale-900 w-5 h-5" />,
                onClick: () => {
                    handleCloseModal();
                    void addToMyInfo(boost as VC, heldUri);
                },
            });
        }

        if (onViewHistory) {
            boostMenuOptions.push({
                id: 4,
                title: m['boost.menu.viewPreviousVersions'](),
                icon: <TimeCircle className="text-grayscale-900 w-5 h-5" />,
                onClick: () => {
                    handleCloseModal();
                    onViewHistory();
                },
            });
        }
    }

    boostMenuOptions.push({
        id: 3,
        title: m['boost.menu.viewData'](),
        icon: <BracketsIcon className="text-grayscale-900" />,
        onClick: () => presentViewJsonModal(),
    });

    return (
        <ul className="w-full flex flex-col items-center justify-center ion-padding">
            {boostMenuOptions?.map(action => {
                const { id, title, icon, onClick } = action;
                return (
                    <li
                        key={id}
                        className="w-full border-b-grayscale-100 border-b-solid border-b-2 last:border-0"
                    >
                        <button
                            className="text-[17px] font-poppins w-full flex items-center justify-between py-3 px-2"
                            type="button"
                            onClick={onClick}
                        >
                            <p className="text-grayscale-900">{title}</p>
                            {icon}
                        </button>
                    </li>
                );
            })}
        </ul>
    );
};

export default BoostOptionsMenu;
