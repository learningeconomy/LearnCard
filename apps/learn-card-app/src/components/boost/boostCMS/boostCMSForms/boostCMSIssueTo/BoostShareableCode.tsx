import React, { useEffect, useLayoutEffect, useState } from 'react';
import moment from 'moment';
import base64url from 'base64url';
import { createPortal } from 'react-dom';
import { Clipboard } from '@capacitor/clipboard';
import { getLogger } from 'learn-card-base';
const log = getLogger('boost-shareable-code');

import useDebounce from 'apps/learn-card-app/src/hooks/useDebounce';
import { getAppBaseUrl } from 'apps/learn-card-app/src/config/bootstrapTenantConfig';
import { useAnalytics, AnalyticsEvents } from '@analytics';

import AppDatetime from 'learn-card-base/ui/datetime/AppDatetime';
import { useAppOverlayModal } from 'learn-card-base/ui/overlays/useAppOverlayModal';
import { AppCol, AppGrid, AppRow } from 'learn-card-base/ui/layout';
import { AppInput } from 'learn-card-base/ui/controls/AppInput';
import { AppToggle } from 'learn-card-base/ui/controls/AppToggle';

import {
    ModalTypes,
    useModal,
    useSigningAuthority,
    useWallet,
    walletStore,
    ToastTypeEnum,
    useToast,
} from 'learn-card-base';
import { BoostCMSState } from '../../../boost';

import CopyStack from 'apps/learn-card-app/src/components/svgs/CopyStack';
import Calendar from 'apps/learn-card-app/src/components/svgs/Calendar';
import QRCodeScanner from 'learn-card-base/svgs/QRCodeScanner';
import BoostShareableQRCode from './BoostShareableQRCode';

import useTheme from '../../../../../theme/hooks/useTheme';
import * as m from '../../../../../paraglide/messages.js';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';

type BoostShareableCodeProps = {
    state: BoostCMSState;
    boostUri: string;
    customClassName?: string;
    defaultGenerateLinkToggleState?: boolean;
    autoGenerateLinkOnOpen?: boolean;
    // This is used in the "Issue Boost" modals and also in the Boost CMS
    //   these props are differentiate the display and behavior between the two
    showTitle?: boolean;
    showGenerateClaimLinkToggle?: boolean;
    useIonModalDatePicker?: boolean;
    useExternalButtonForModal?: boolean;
    handleBackForModal?: () => void;
    handleSuccess?: () => void;
};

export const BoostShareableCode: React.FC<BoostShareableCodeProps> = ({
    state,
    boostUri,
    customClassName,
    defaultGenerateLinkToggleState = false,
    autoGenerateLinkOnOpen = false,
    showTitle = true,
    showGenerateClaimLinkToggle = true,
    useIonModalDatePicker = false,
    useExternalButtonForModal = false,
    handleBackForModal,
    handleSuccess,
}) => {
    const { newModal, closeModal } = useModal();
    const { initWallet } = useWallet();
    const { track } = useAnalytics();
    const { getRegisteredSigningAuthority, getRegisteredSigningAuthorities } =
        useSigningAuthority();

    const [toggle, setToggle] = useState<boolean>(defaultGenerateLinkToggleState ?? false);
    const [expirationDate, setExpirationDate] = useState<undefined | string>(undefined);

    const [claimLimitToggle, setClaimLimitToggle] = useState<boolean>(false);
    const [claimLimit, setClaimLimit] = useState<number | undefined>(undefined);

    const [interoperableToggle] = useState<boolean>(true);
    const [isManuallyChangingParameters, setIsManuallyChangingParameters] =
        useState<boolean>(false);
    const [isLinkLoading, setIsLinkLoading] = useState<boolean>(false);
    const [generateClaimLink, setGenerateClaimLink] = useState<boolean>(false);
    const [boostClaimLink, setBoostClaimLink] = useState<string>('');
    const [interoperableClaimLink, setInteroperableClaimLink] = useState<string>('');
    const [isPermissionsLoading, setIsPermissionsLoading] = useState<boolean>(true);
    const [isUpdatingPermissions, setIsUpdatingPermissions] = useState<boolean>(false);
    const [canViewEnabled, setCanViewEnabled] = useState<boolean>(true);
    const [templateDefaultPermissions, setTemplateDefaultPermissions] = useState<{
        canView?: boolean;
        canEdit?: boolean;
        canIssue?: boolean;
    }>({});

    const { presentToast } = useToast();

    const { colors } = useTheme();
    const primaryColor = colors?.defaults?.primaryColor;

    const [presentDatePicker] = useAppOverlayModal(
        <div className="w-full h-full transparent flex items-center justify-center">
            <AppDatetime
                onIonChange={e => {
                    clearBoostLink();
                    setExpirationDate(moment(e.detail.value).toISOString());
                }}
                value={
                    expirationDate ? moment(expirationDate).format('YYYY-MM-DDTHH:mm') : undefined
                }
                id="datetime"
                presentation="date-time"
                className="bg-white text-black rounded-[20px] z-50"
                showDefaultButtons
                showDefaultTimeLabel
                color={primaryColor}
                max="2050-12-31T23:59"
                min={moment().format('YYYY-MM-DDTHH:mm')}
            />
        </div>
    );

    const getExpirationInSeconds = () => {
        const today = moment(); // now
        const expiration = moment(expirationDate); // expiration date
        const differenceInSeconds = expiration.diff(today, 'seconds', true); // get difference between both dates in seconds
        return Math.floor(differenceInSeconds);
    };

    const clearBoostLink = () => {
        setBoostClaimLink('');
        setInteroperableClaimLink('');
    };

    const constructInteroperableLink = (boostUri: string, challenge: string) => {
        const data = {
            boostUri: boostUri,
            challenge: challenge,
        };
        const boostBase64Url = base64url.encode(JSON.stringify(data));
        return `${getAppBaseUrl()}/interactions/claim/${boostBase64Url}?iuv=1`;
    };

    const getCurrentClaimLink = () => {
        if (interoperableToggle && interoperableClaimLink) return interoperableClaimLink;
        return boostClaimLink;
    };

    const generateBoostClaimLink = useDebounce(async () => {
        if (!canViewEnabled) {
            setIsLinkLoading(false);
            return;
        }
        if (isLinkLoading) return;
        if (generateClaimLink) setIsLinkLoading(true);

        walletStore.set.wallet(null); // ! clear wallet store, to prevent stale challenges
        const wallet = await initWallet(); // re-init wallet after clearing wallet store

        try {
            const rsas = await getRegisteredSigningAuthorities();

            if (rsas?.length > 0) {
                const rsa = rsas?.[0];

                if (generateClaimLink) {
                    let _ttlSeconds = undefined;
                    if (expirationDate) {
                        _ttlSeconds = getExpirationInSeconds();
                    }
                    // generate claim link with existing rsa
                    const _boostClaimLink = await wallet?.invoke?.generateClaimLink(
                        boostUri,
                        {
                            name: rsa?.relationship?.name,
                            endpoint: rsa?.signingAuthority?.endpoint,
                        },
                        {
                            ttlSeconds: _ttlSeconds,
                            totalUses:
                                claimLimit !== undefined && claimLimit > 0
                                    ? Math.floor(Number(claimLimit))
                                    : undefined,
                        }
                    );

                    setBoostClaimLink(
                        `${getAppBaseUrl()}/claim/boost?claim=true&boostUri=${
                            _boostClaimLink?.boostUri
                        }&challenge=${_boostClaimLink?.challenge}`
                    );
                    setInteroperableClaimLink(
                        constructInteroperableLink(
                            _boostClaimLink?.boostUri,
                            _boostClaimLink?.challenge
                        )
                    );
                    track(AnalyticsEvents.GENERATE_CLAIM_LINK, {
                        category: state?.basicInfo?.type,
                        boostType: state?.basicInfo?.achievementType,
                        method: 'Claim Link',
                    });
                    setIsLinkLoading(false);
                }
            } else {
                const { registeredSigningAuthority: rsa, signingAuthority: sa } =
                    await getRegisteredSigningAuthority();

                if (rsa) {
                    if (generateClaimLink) {
                        let _ttlSeconds = undefined;
                        if (expirationDate) {
                            _ttlSeconds = getExpirationInSeconds();
                        }
                        const _boostClaimLink = await wallet?.invoke?.generateClaimLink(
                            boostUri,
                            {
                                name: sa?.name,
                                endpoint: sa?.endpoint,
                            },
                            {
                                ttlSeconds: _ttlSeconds,
                                totalUses:
                                    claimLimit !== undefined && claimLimit > 0
                                        ? Math.floor(Number(claimLimit))
                                        : undefined,
                            }
                        );

                        setBoostClaimLink(
                            `${getAppBaseUrl()}/claim/boost?claim=true&boostUri=${
                                _boostClaimLink?.boostUri
                            }&challenge=${_boostClaimLink?.challenge}`
                        );
                        setInteroperableClaimLink(
                            constructInteroperableLink(
                                _boostClaimLink?.boostUri,
                                _boostClaimLink?.challenge
                            )
                        );
                        track(AnalyticsEvents.GENERATE_CLAIM_LINK, {
                            category: state?.basicInfo?.type,
                            boostType: state?.basicInfo?.achievementType,
                            method: 'Claim Link',
                        });
                        setIsLinkLoading(false);
                    }
                }
            }
        } catch (error) {
            setIsLinkLoading(false);
            log.info('error:generateBoostClaimLink', error);
        }
    });

    const copyBoostLinkToClipBoard = async () => {
        try {
            await Clipboard.write({
                string: getCurrentClaimLink(),
            });
            presentToast(m['toasts.boost.boostLinkCopied'](), {
                hasDismissButton: true,
            });
        } catch (err) {
            presentToast(m['toasts.boost.boostLinkCopyFailed'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
        }
    };

    useEffect(() => {
        const loadTemplatePermissions = async () => {
            if (!boostUri) return;

            setIsPermissionsLoading(true);
            try {
                const wallet = await initWallet();
                // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
                const boost = (await wallet?.invoke?.getBoost(boostUri)) as any;
                const defaultPermissions = boost?.defaultPermissions ?? {};
                setTemplateDefaultPermissions(defaultPermissions);

                // Legacy boosts may not have canView set; treat as viewable
                if (typeof defaultPermissions?.canView === 'boolean') {
                    setCanViewEnabled(defaultPermissions.canView);
                } else {
                    setCanViewEnabled(true);
                }
            } catch (error) {
                log.error('Failed to load boost permissions for claim links', error);
                setCanViewEnabled(true);
            } finally {
                setIsPermissionsLoading(false);
            }
        };

        loadTemplatePermissions();
    }, [boostUri]);

    useEffect(() => {
        // registers signing authority on initial toggle
        if (toggle) {
            if (canViewEnabled) {
                generateBoostClaimLink(false);
            } else {
                setGenerateClaimLink(false);
                clearBoostLink();
            }
        } else {
            // clears state on toggle off
            setClaimLimit(undefined);
            setExpirationDate(undefined);
            setBoostClaimLink('');
            setInteroperableClaimLink('');
        }
    }, [toggle]);

    useEffect(() => {
        if (autoGenerateLinkOnOpen) {
            if (!canViewEnabled) return;
            setGenerateClaimLink(true);
            getCurrentClaimLink();
            generateBoostClaimLink();
        }
    }, [autoGenerateLinkOnOpen, canViewEnabled]);

    const generateLinkDisabled = (claimLimitToggle && !claimLimit) || isLinkLoading;
    const handleGenerateLink = () => {
        if (!canViewEnabled) {
            presentToast(
                'Claim links are disabled because viewing is not enabled for this template.',
                {
                    type: ToastTypeEnum.Error,
                    hasDismissButton: true,
                }
            );
            return;
        }
        setGenerateClaimLink(true);
        setIsManuallyChangingParameters(false);
        generateBoostClaimLink();
    };

    const handleCanViewToggle = async (checked: boolean) => {
        if (!checked) return;
        if (isUpdatingPermissions) return;

        setIsUpdatingPermissions(true);
        try {
            const wallet = await initWallet();
            await wallet?.invoke?.updateBoost(boostUri, {
                defaultPermissions: {
                    canView: true,
                    canEdit:
                        typeof templateDefaultPermissions?.canEdit === 'boolean'
                            ? templateDefaultPermissions.canEdit
                            : true,
                    canIssue:
                        typeof templateDefaultPermissions?.canIssue === 'boolean'
                            ? templateDefaultPermissions.canIssue
                            : true,
                },
            });

            setTemplateDefaultPermissions(prev => ({ ...prev, canView: true }));
            setCanViewEnabled(true);
            presentToast(m['toasts.boost.viewingEnabled'](), {
                hasDismissButton: true,
            });
        } catch (error) {
            log.error('Failed to update boost canView permission', error);
            presentToast(m['toasts.boost.permissionsUpdateFailed'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
        } finally {
            setIsUpdatingPermissions(false);
        }
    };

    const handleCloseModal = () => {
        handleSuccess?.();
        closeModal();
    };

    const [sectionPortal, setSectionPortal] = useState<HTMLElement | null>(null);
    useLayoutEffect(() => {
        setSectionPortal(document.getElementById('section-cancel-portal'));
    }, []);

    return (
        <>
            <AppGrid
                className={`flex flex-col gap-[20px] items-center justify-center bg-white w-full max-w-[600px] rounded-[20px] ion-padding  ${customClassName}`}
            >
                <div className="flex items-center justify-between w-full">
                    {showTitle && (
                        <>
                            <h1 className="text-grayscale-900 font-poppins text-[20px] leading-[130%] tracking-[-0.25px] py-[5px]">
                                {m['boost.cms.issueTo.claimLink']()}
                            </h1>

                            <button
                                onClick={handleGenerateLink}
                                className={`font-poppins text-white text-[17px] font-normal bg-${primaryColor} rounded-[30px] px-[24px] py-[10px] disabled:opacity-50`}
                                disabled={!isManuallyChangingParameters}
                            >
                                {m['common.update']()}
                            </button>
                        </>
                    )}
                </div>
                {showGenerateClaimLinkToggle && (
                    <div className="w-full flex items-center justify-between">
                        <p className="text-grayscale-900 font-medium w-10/12">
                            {m['boost.cms.issueTo.generateClaimLink']()}
                        </p>
                        <AppToggle
                            mode="ios"
                            color="emerald-700"
                            onCheckedChange={() => {
                                setToggle(!toggle);
                            }}
                            checked={toggle}
                        />
                    </div>
                )}

                {toggle && (
                    <>
                        {isPermissionsLoading && (
                            <AppRow className="flex items-center justify-center w-full bg-grayscale-100 rounded-[15px] p-4 mb-2">
                                <AppSpinner name="crescent" color="dark" className="mr-2" />
                                <p className="text-grayscale-700 font-medium text-sm m-0">
                                    Checking template permissions...
                                </p>
                            </AppRow>
                        )}

                        {!isPermissionsLoading && !canViewEnabled && (
                            <div className="w-full flex flex-col gap-[12px] bg-amber-50 border border-amber-200 rounded-[15px] p-[14px] mb-2">
                                <p className="text-amber-900 font-poppins text-[16px] font-[600] m-0">
                                    {m['boost.cms.issueTo.claimLinksUnavailable']()}
                                </p>
                                <p className="text-amber-800 text-sm m-0">
                                    {m['boost.cms.issueTo.cannotGenerateClaimLinks']()}
                                </p>
                                <p className="text-amber-800 text-sm m-0">
                                    {m['boost.cms.issueTo.enableViewing']()}
                                </p>
                                <div className="w-full flex items-center justify-between pt-1">
                                    <p className="text-amber-900 font-medium w-10/12 m-0">
                                        {m['boost.cms.issueTo.anyoneCanView']()}
                                    </p>
                                    <AppToggle
                                        mode="ios"
                                        color="emerald-700"
                                        checked={canViewEnabled}
                                        disabled={isUpdatingPermissions}
                                        onCheckedChange={checked =>
                                            handleCanViewToggle(Boolean(checked))
                                        }
                                    />
                                </div>
                            </div>
                        )}

                        {!isPermissionsLoading && canViewEnabled && (
                            <>
                                <div className="flex flex-col gap-[10px] w-full pb-[20px] border-b border-grayscale-200 border-solid">
                                    {((!isManuallyChangingParameters && autoGenerateLinkOnOpen) ||
                                        getCurrentClaimLink()) && (
                                        <>
                                            {/* <div className="flex items-center justify-center w-full divider-with-text" /> */}

                                            <AppRow className="flex items-center justify-center w-full bg-grayscale-100 rounded-[15px]">
                                                <AppCol className="w-full min-w-0 flex items-center gap-3 px-4 py-3 rounded-2xl">
                                                    <div className="min-w-0 flex flex-1 items-center text-left">
                                                        {isLinkLoading ||
                                                        getCurrentClaimLink().length === 0 ? (
                                                            <>
                                                                <AppSpinner
                                                                    name="crescent"
                                                                    color="dark"
                                                                    className="scale-[1] mr-1"
                                                                />{' '}
                                                                <p className="flex items-center justify-center text-left text-grayscale-500 font-medium text-sm line-clamp-1 ml-2">
                                                                    {getCurrentClaimLink()
                                                                        ? m[
                                                                              'boost.cms.issueTo.updatingLink'
                                                                          ]()
                                                                        : 'Generating Link...'}
                                                                </p>
                                                            </>
                                                        ) : (
                                                            <p
                                                                dir="ltr"
                                                                className="min-w-0 flex-1 truncate text-left text-grayscale-500 font-medium text-sm rtl:text-right"
                                                            >
                                                                {getCurrentClaimLink()}
                                                            </p>
                                                        )}
                                                    </div>
                                                    <div
                                                        onClick={() => {
                                                            if (getCurrentClaimLink()) {
                                                                copyBoostLinkToClipBoard();
                                                            }
                                                        }}
                                                        className={`flex shrink-0 items-center ${
                                                            !getCurrentClaimLink()
                                                                ? 'opacity-30 pointer-events-none'
                                                                : 'cursor-pointer'
                                                        }`}
                                                    >
                                                        <CopyStack className="w-[32px] h-[32px] text-grayscale-900" />
                                                    </div>
                                                </AppCol>
                                            </AppRow>
                                            <div className="w-full flex items-center justify-center">
                                                <button
                                                    onClick={() => {
                                                        newModal(
                                                            <BoostShareableQRCode
                                                                state={state}
                                                                showEditButton
                                                                boostClaimLink={getCurrentClaimLink()}
                                                            />,
                                                            {
                                                                sectionClassName:
                                                                    'bg-transparent! shadow-none! w-[400px]! max-h-[725px]!',
                                                            },
                                                            {
                                                                mobile: ModalTypes.Cancel,
                                                                desktop: ModalTypes.Cancel,
                                                            }
                                                        );
                                                    }}
                                                    disabled={
                                                        isLinkLoading || !getCurrentClaimLink()
                                                    }
                                                    className="flex items-center justify-center bg-grayscale-900 disabled:bg-grayscale-400 rounded-full px-[18px] py-[12px] text-white font-poppins text-xl w-full shadow-lg  normal tracking-wide"
                                                >
                                                    <QRCodeScanner className="ml-[5px] h-[30px] w-[30px] mr-2 " />{' '}
                                                    Show Code
                                                </button>
                                            </div>
                                        </>
                                    )}
                                    <span className="text-grayscale-900 font-poppins text-[17px] font-[600]">
                                        Expiration Date
                                    </span>
                                    <button
                                        className="w-full flex gap-[10px] items-center justify-between bg-grayscale-100 rounded-[15px] p-[15px] text-grayscale-500  font-notoSans text-[17px]"
                                        onClick={() => {
                                            if (useIonModalDatePicker) {
                                                presentDatePicker({
                                                    backdropDismiss: true,
                                                    showBackdrop: false,
                                                    cssClass: 'flex items-center justify-center',
                                                });
                                            } else {
                                                newModal(
                                                    <div className="w-full h-full transparent flex items-center justify-center">
                                                        <AppDatetime
                                                            onIonChange={e => {
                                                                clearBoostLink();
                                                                setExpirationDate(
                                                                    moment(
                                                                        e.detail.value
                                                                    ).toISOString()
                                                                );
                                                                setIsManuallyChangingParameters(
                                                                    true
                                                                );
                                                                closeModal();
                                                            }}
                                                            onIonCancel={() => {
                                                                closeModal();
                                                            }}
                                                            value={
                                                                expirationDate
                                                                    ? moment(expirationDate).format(
                                                                          'YYYY-MM-DDTHH:mm'
                                                                      )
                                                                    : undefined
                                                            }
                                                            id="datetime"
                                                            presentation="date-time"
                                                            className="bg-white text-black rounded-[20px] z-50"
                                                            showDefaultButtons
                                                            showDefaultTimeLabel
                                                            color={primaryColor}
                                                            max="2050-12-31T23:59"
                                                            min={moment().format(
                                                                'YYYY-MM-DDTHH:mm'
                                                            )}
                                                        />
                                                    </div>,
                                                    { sectionClassName: 'w-fit!' },
                                                    {
                                                        mobile: ModalTypes.Center,
                                                        desktop: ModalTypes.Center,
                                                    }
                                                );
                                            }
                                        }}
                                    >
                                        {expirationDate
                                            ? moment(expirationDate).format(
                                                  'MMMM Do, YYYY - hh:mm A'
                                              )
                                            : 'Optional...'}
                                        <Calendar
                                            className="w-[30px] text-grayscale-700"
                                            version="filled-top"
                                        />
                                    </button>
                                </div>

                                <div className="w-full flex flex-col gap-[10px]">
                                    <div className="flex w-full items-center justify-between">
                                        <p className="text-grayscale-900 font-poppins text-[17px] font-[600]">
                                            Unlimited Claims
                                        </p>
                                        <AppToggle
                                            mode="ios"
                                            color="emerald-700"
                                            onClick={() => {
                                                setClaimLimit(undefined);
                                                setIsManuallyChangingParameters(true);
                                                setClaimLimitToggle(!claimLimitToggle);
                                            }}
                                            checked={!claimLimitToggle}
                                        />
                                    </div>

                                    {claimLimitToggle && (
                                        <div className="flex flex-col gap-[10px]">
                                            <p className="text-grayscale-900 font-poppins text-[17px] font-[600]">
                                                Set Claim Limit
                                            </p>
                                            <AppInput
                                                autocapitalize="on"
                                                className={`bg-grayscale-100 text-grayscale-500 rounded-[15px] px-[15px]! py-[6px]! font-notoSans text-[17px]`}
                                                placeholder={m['boost.cms.issueTo.howManyClaims']()}
                                                type="number"
                                                min={0}
                                                value={claimLimit}
                                                onValueInput={value => {
                                                    clearBoostLink();
                                                    setClaimLimit(value);
                                                }}
                                                onKeyDown={e => {
                                                    // Allow only numbers
                                                    if (
                                                        !/[0-9]/.test(e.key) &&
                                                        e.key !== 'Backspace' &&
                                                        e.key !== 'Delete'
                                                    ) {
                                                        e.preventDefault();
                                                    }
                                                }}
                                                onPaste={e => {
                                                    e.preventDefault();
                                                    // Get the pasted text and remove any non-numeric characters
                                                    const pastedText = (
                                                        e.clipboardData || window.Clipboard
                                                    ).getData('text');
                                                    const numericText = pastedText.replace(
                                                        /\D/g,
                                                        ''
                                                    );
                                                    if (numericText) {
                                                        setClaimLimit(numericText);
                                                    }
                                                }}
                                            />
                                        </div>
                                    )}
                                </div>

                                {!useExternalButtonForModal && (
                                    <div className="w-full flex items-center justify-center mb-4 mt-4">
                                        <button
                                            onClick={handleGenerateLink}
                                            className="flex items-center justify-center bg-grayscale-900 disabled:bg-grayscale-400 rounded-full px-[18px] py-[12px] text-white font-poppins text-xl w-full shadow-lg  normal tracking-wide"
                                            disabled={generateLinkDisabled}
                                        >
                                            {isLinkLoading ? 'Generating Link...' : 'Generate Link'}
                                        </button>
                                    </div>
                                )}
                            </>
                        )}
                    </>
                )}
            </AppGrid>

            {sectionPortal &&
                createPortal(
                    <div className="flex flex-col justify-center items-center relative border-none! max-w-[500px]">
                        <div className="flex w-full mb-[5px]">
                            {handleBackForModal && (
                                <button
                                    onClick={handleBackForModal}
                                    className="flex items-center justify-center bg-white rounded-[20px] py-2 text-grayscale-900 font-notoSans text-lg w-full shadow-bottom-4-4 mt-[10px] mr-[10px]"
                                >
                                    Back
                                </button>
                            )}
                            <button
                                onClick={handleCloseModal}
                                className="bg-white text-grayscale-900 text-lg font-notoSans py-2 rounded-[20px] w-full h-full shadow-bottom mt-[10px]"
                            >
                                Close
                            </button>
                        </div>
                    </div>,
                    sectionPortal
                )}
        </>
    );
};

export default BoostShareableCode;
