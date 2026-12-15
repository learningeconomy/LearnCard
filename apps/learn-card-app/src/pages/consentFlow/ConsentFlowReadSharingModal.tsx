import React, { useState, useEffect, useRef } from 'react';
import moment from 'moment';
import { VERIFIABLE_DATA_FIELD_PREFIX, ConsentFlowTerm, CredentialRecord } from '@learncard/types';
import { Updater } from 'use-immer';
import { capitalizeFirstLetter } from '@learncard/helpers';
import AppDatetime from 'learn-card-base/ui/datetime/AppDatetime';
import { AppCol, AppGrid, AppRow } from 'learn-card-base/ui/layout';
import { AppToggle } from 'learn-card-base/ui/controls/AppToggle';

import {
    useGetCredentialList,
    useGetCredentialCount,
    CredentialCategory,
    useModal,
    categoryMetadata,
} from 'learn-card-base';
import { useT } from 'learn-card-base/i18n';
import useOnScreen from 'learn-card-base/hooks/useOnScreen';
import Calendar from '../../components/svgs/Calendar';
import { useContractCategoryInfo } from '../../hooks/useContractCategoryInfo';
import { AppCheckbox } from 'learn-card-base/ui/controls/AppCheckbox';
import CaretLeft from 'learn-card-base/svgs/CaretLeft';
import Checkmark from 'learn-card-base/svgs/Checkmark';
import BoostEarnedCard from '../../components/boost/boost-earned-card/BoostEarnedCard';
import ConsentFlowSelectiveSharingWarning from './ConsentFlowSelectiveSharingWarning';
import { CredentialMetadata } from 'learn-card-base/types/credential-records';

import useTheme from '../../theme/hooks/useTheme';
import * as m from '../../paraglide/messages.js';
import { AppContent, AppHeader, AppPage, AppToolbar } from 'learn-card-base/ui/chrome';

type ConsentFlowReadSharingModalProps = {
    term: ConsentFlowTerm;
    setTerm: Updater<ConsentFlowTerm>;
    category: string;
    required?: boolean;
    contractOwnerDid: string;
};

const CredentialReadSharingModal: React.FC<ConsentFlowReadSharingModalProps> = ({
    term: initialTerm,
    setTerm: saveTerm,
    category,
    required,
    contractOwnerDid: _contractOwnerDid,
}) => {
    const { colors } = useTheme();
    const primaryColor = colors?.defaults?.primaryColor;

    const { newModal, closeModal } = useModal();
    const infiniteScrollRef = useRef<HTMLDivElement>(null);

    const [term, setTerm] = useState(initialTerm);
    const [onContinue, setOnContinue] = useState(() => () => {});
    const [formerSharedUris, setFormerSharedUris] = useState<string[]>();

    const { IconComponent, plural, title } = useContractCategoryInfo(category);

    const presentDatePicker = () => {
        newModal(
            <div className="w-full h-full transparent flex items-center justify-center">
                <AppDatetime
                    onIonChange={e => {
                        setTerm({ ...term, shareUntil: moment(e.detail.value).toISOString() });
                        closeModal();
                    }}
                    value={term?.shareUntil ? moment(term?.shareUntil).format('YYYY-MM-DD') : null}
                    id="datetime"
                    presentation="date"
                    className="bg-white text-black rounded-[20px] shadow-3xl z-50"
                    showDefaultButtons
                    color={primaryColor}
                    max="2050-12-31"
                    min={moment().format('YYYY-MM-DD')}
                    onIonCancel={closeModal}
                />
            </div>,
            {
                sectionClassName: 'max-w-[350px]!',
            }
        );
    };

    const { data: count } = useGetCredentialCount(category as CredentialCategory);

    const {
        data: records,
        hasNextPage,
        fetchNextPage,
    } = useGetCredentialList(category as CredentialCategory);

    const hasCredentials = (records?.pages?.[0]?.records?.length ?? 0) > 0;

    const onScreen = useOnScreen(
        infiniteScrollRef as React.MutableRefObject<HTMLDivElement>,
        '200px',
        [records?.pages?.[0]?.records?.length]
    );

    useEffect(() => {
        if (onScreen && hasNextPage) fetchNextPage();
    }, [fetchNextPage, hasNextPage, onScreen]);

    const allCreds = records?.pages
        .flatMap(page => page?.records)
        .filter((credential): credential is NonNullable<typeof credential> => Boolean(credential));
    const allUris = allCreds?.map(credential => credential?.uri) ?? [];

    const totalCount = typeof count === 'number' ? count : '?';

    const saveAndClose = () => {
        saveTerm(term);
        closeModal();
    };

    // Historical copies identify the original credential for selection only.
    // Submission materializes it for the current audience before reusing any ciphertext.
    const getAlreadySharedUris = (credential: CredentialRecord<CredentialMetadata>) =>
        Object.values(credential.sharedUris ?? {}).flat();

    const getIsSelected = (credential: CredentialRecord<CredentialMetadata>) => {
        const alreadySharedUris = getAlreadySharedUris(credential);
        return term.shared?.some(
            termUri => credential.uri === termUri || alreadySharedUris.includes(termUri)
        );
    };

    const toggleCredentialSelected = (credential: CredentialRecord<CredentialMetadata>) => {
        const alreadySharedUris = getAlreadySharedUris(credential);
        const isSelected = getIsSelected(credential);

        if (term.shareAll) {
            newModal(
                <ConsentFlowSelectiveSharingWarning
                    onContinue={() => {
                        setTerm({
                            ...term,
                            shareAll: false,
                            shared: allUris.filter(
                                uri => uri !== credential.uri && !alreadySharedUris.includes(uri)
                            ),
                        });
                    }}
                />,
                {
                    sectionClassName: 'max-w-[350px]! shadow-none! bg-transparent!',
                    hideButton: true,
                }
            );
            return;
        }

        setTerm({
            ...term,
            shareAll: false,
            shared: isSelected
                ? term?.shared?.filter(
                      uri => uri !== credential.uri && !alreadySharedUris.includes(uri)
                  )
                : [...(term.shared ?? []), credential.uri],
        });
    };

    const handleLiveSyncing = () => {
        if (term.shareAll) {
            return;
        }

        if (term.sharing) {
            setFormerSharedUris(term.shared ?? []);
        }

        const allSharedUris = allCreds?.map(credential => credential.uri) ?? [];

        setTerm({ ...term, shared: allSharedUris, shareAll: true, sharing: true });
    };

    const handleSelectiveSharing = () => {
        setTerm({
            ...term,
            shared: formerSharedUris ?? (term.shareAll ? [] : term.shared),
            shareAll: false,
            sharing: true,
        });
        setFormerSharedUris(undefined);
    };

    const handleNotSharing = () => {
        setFormerSharedUris(term.shared);
        setTerm({
            ...term,
            shareAll: false,
            sharing: false,
            shared: [],
        });
    };

    return (
        <AppPage className="bg-grayscale-100 text-grayscale-900 pt-5">
            <AppHeader className="ion-no-border flex items-center px-5 gap-3">
                <AppToolbar className="ion-no-border flex items-center gap-3" color="grayscale-100">
                    <AppGrid>
                        <AppRow className="w-full flex items-center gap-3 max-w-[760px] mx-auto">
                            <AppCol size="12" className="flex items-center gap-3">
                                <button
                                    type="button"
                                    onClick={saveAndClose}
                                    className="shrink-0"
                                    aria-label="Back button"
                                >
                                    <CaretLeft />
                                </button>

                                <IconComponent className="h-[30px] w-[30px] shrink-0" />

                                <h3 className="font-poppins text-xl flex-1">
                                    {capitalizeFirstLetter(title)}
                                </h3>
                            </AppCol>
                        </AppRow>
                    </AppGrid>
                </AppToolbar>
            </AppHeader>

            <AppContent className="transparent-modal-backdrop" color="transparent">
                <AppGrid className="p-0 h-full w-full flex flex-col items-center gap-3">
                    <AppRow className="px-5 pb-5 w-full max-w-[800px]">
                        <AppCol
                            size="12"
                            className="w-full bg-white rounded-[15px] shadow-box-bottom py-2 px-5"
                        >
                            <fieldset className="w-full flex flex-col gap-3 border-b border-solid border-b-gray-200 py-3">
                                <section className="w-full justify-between items-center flex gap-3">
                                    <label
                                        onClick={handleLiveSyncing}
                                        htmlFor={`${category}-share-all`}
                                        className="flex flex-col flex-1 gap-1"
                                    >
                                        <h6 className="text-grayscale-900 text-lg font-poppins">
                                            {m['arabicFixes.liveSyncing']()}
                                        </h6>
                                        <span className="text-grayscale-700 text-sm font-poppins">
                                            {m['arabicFixes.continuousShare']({ items: plural })}
                                        </span>
                                    </label>

                                    <AppCheckbox
                                        id={`${category}-share-all`}
                                        color="emerald-700"
                                        className="shrink-0 h-8 w-8"
                                        mode="ios"
                                        checked={term.shareAll && term.sharing}
                                        onClick={handleLiveSyncing}
                                    />
                                </section>

                                {term.shareAll && (
                                    <section className="w-full items-center justify-between flex gap-3">
                                        <label
                                            onClick={() =>
                                                setTerm({
                                                    ...term,
                                                    shareAll: term.shareAll || !term.shareUntil,
                                                    shareUntil: term.shareUntil
                                                        ? ''
                                                        : moment().add(30, 'days').toISOString(),
                                                })
                                            }
                                            className="text-sm font-poppins text-grayscale-900"
                                        >
                                            {m['arabicFixes.setExpirationDate']()}
                                        </label>
                                        <AppToggle
                                            color="emerald-700"
                                            className="shrink-0"
                                            mode="ios"
                                            checked={Boolean(term.shareUntil)}
                                            onClick={() =>
                                                setTerm({
                                                    ...term,
                                                    shareAll: term.shareAll || !term.shareUntil,
                                                    shareUntil: term.shareUntil
                                                        ? ''
                                                        : moment().add(30, 'days').toISOString(),
                                                })
                                            }
                                        />
                                    </section>
                                )}

                                {term.shareUntil && (
                                    <button
                                        disabled={!term.shareAll}
                                        className="w-full flex items-center justify-between bg-grayscale-100 text-grayscale-500 rounded-[15px] px-[16px] py-[12px] font-medium tracking-widest text-base"
                                        onClick={() => {
                                            presentDatePicker({
                                                backdropDismiss: true,
                                                showBackdrop: false,
                                                cssClass: 'flex items-center justify-center',
                                            });
                                        }}
                                    >
                                        {moment(term.shareUntil).format('MMMM Do, YYYY')}
                                        <Calendar className="w-[30px] text-grayscale-700" />
                                    </button>
                                )}
                            </fieldset>

                            <fieldset className="w-full flex flex-col gap-3 border-b border-solid border-b-gray-200 py-3 last:border-0">
                                <section className="w-full justify-between items-center flex gap-3">
                                    <label
                                        onClick={handleSelectiveSharing}
                                        className="flex flex-col flex-1 gap-1"
                                    >
                                        <h6 className="text-grayscale-900 text-lg font-poppins">
                                            {m['arabicFixes.selectiveSharing']()}
                                        </h6>
                                        <span className="text-grayscale-700 text-sm font-poppins">
                                            {m['arabicFixes.selectiveSharingHelp']({
                                                items: plural,
                                            })}
                                        </span>
                                    </label>

                                    <AppCheckbox
                                        color="emerald-700"
                                        className="shrink-0 h-8 w-8"
                                        mode="ios"
                                        checked={!term.shareAll && term.sharing}
                                        onClick={handleSelectiveSharing}
                                    />
                                </section>
                            </fieldset>

                            {!required && (
                                <fieldset className="w-full flex flex-col gap-3 py-3">
                                    <section className="w-full justify-between items-center flex gap-3">
                                        <label
                                            onClick={handleNotSharing}
                                            className="flex flex-col flex-1 gap-1"
                                        >
                                            <h6 className="text-grayscale-900 text-lg font-poppins">
                                                {m['arabicFixes.notSharing']()}
                                            </h6>
                                            <span className="text-grayscale-700 text-sm font-poppins">
                                                {m['arabicFixes.notSharingHelp']({ items: plural })}
                                            </span>
                                        </label>

                                        <AppCheckbox
                                            color="emerald-700"
                                            className="shrink-0 h-8 w-8"
                                            mode="ios"
                                            checked={!term.sharing}
                                            onClick={handleNotSharing}
                                        />
                                    </section>
                                </fieldset>
                            )}
                        </AppCol>
                    </AppRow>

                    {term.sharing && (
                        <AppRow className="flex-1 w-full">
                            <AppCol size="12" className="w-full flex flex-col px-0">
                                <header className="w-full flex justify-center sticky -top-1 z-10 p-5 border-t border-solid border-grayscale-300 bg-grayscale-100">
                                    <section className="flex justify-between w-full max-w-[800px]">
                                        <output className="text-lg font-semibold font-poppins">
                                            {m['arabicFixes.sharingCount']({
                                                selected: term.shareAll
                                                    ? totalCount
                                                    : (term.shared?.length ?? 0),
                                                total: totalCount,
                                            })}
                                        </output>

                                        {term.shareAll && (
                                            <output className="rounded-[20px] pl-4 pr-3 py-1 flex items-center gap-1 bg-grayscale-50 text-emerald-800">
                                                <span className="font-poppins text-sm font-semibold">
                                                    {m['arabicFixes.liveSyncingAll']()}
                                                </span>
                                                <Checkmark className="h-5 w-5" strokeWidth="3" />
                                            </output>
                                        )}
                                    </section>
                                </header>

                                {hasCredentials && (
                                    <AppRow className="px-5 pb-5 flex justify-center items-start bg-grayscale-300 relative z-0 h-full">
                                        <section className="w-full max-w-[800px] flex flex-wrap gap-4 justify-center py-[30px]">
                                            {allCreds?.map((record, index) => {
                                                const isSelected = getIsSelected(record);

                                                const categoryImgUrl =
                                                    categoryMetadata[record.category]
                                                        .defaultImageSrc;

                                                const isLastCredential =
                                                    index === allCreds.length - 1;

                                                return (
                                                    <div
                                                        className="flex justify-center items-center"
                                                        key={record.uri}
                                                        ref={
                                                            isLastCredential
                                                                ? infiniteScrollRef
                                                                : undefined
                                                        }
                                                    >
                                                        <BoostEarnedCard
                                                            className="[&>button>.check-btn-overlay]:right-[5px] [&>button>.check-btn-overlay]:left-[unset] shrink-0"
                                                            record={record}
                                                            defaultImg={categoryImgUrl}
                                                            categoryType={record.category}
                                                            verifierState
                                                            onCheckMarkClick={() => {
                                                                toggleCredentialSelected(record);
                                                            }}
                                                            initialCheckmarkState={
                                                                term.shareAll || isSelected
                                                            }
                                                            showChecked
                                                        />
                                                    </div>
                                                );
                                            })}
                                        </section>
                                    </AppRow>
                                )}
                            </AppCol>
                        </AppRow>
                    )}
                </AppGrid>
            </AppContent>
        </AppPage>
    );
};

const ProfileFieldPermissionModal: React.FC<ConsentFlowReadSharingModalProps> = ({
    term,
    setTerm,
    category,
    required,
}) => {
    const { closeModal } = useModal();
    const { title } = useContractCategoryInfo(category);
    const t = useT();
    const [mode, setMode] = useState(
        term.sharing ? (term.shareAll ? 'live' : 'once') : required ? 'once' : 'off'
    );
    return (
        <AppPage className="bg-white font-poppins text-grayscale-900">
            <AppContent>
                <div className="mx-auto flex max-w-md flex-col gap-5 p-6">
                    <h2 className="text-xl font-semibold">{title}</h2>
                    <fieldset className="flex flex-col gap-3">
                        <legend className="mb-2 text-sm font-medium">
                            {t('profileFields.permission')}
                        </legend>
                        {(['live', 'once', 'off'] as const)
                            .filter(choice => choice !== 'off' || !required)
                            .map(choice => (
                                <label key={choice} className="flex items-center gap-3">
                                    <input
                                        type="radio"
                                        name="field-permission"
                                        checked={choice === mode}
                                        onChange={() => setMode(choice)}
                                    />
                                    {t(`profileFields.${choice}`)}
                                </label>
                            ))}
                    </fieldset>
                    <button
                        type="button"
                        className="rounded-[20px] bg-grayscale-900 px-4 py-3 text-sm font-medium text-white"
                        onClick={() => {
                            setTerm({
                                ...term,
                                sharing: mode !== 'off',
                                shareAll: mode === 'live',
                                shared: mode === 'off' ? [] : term.shared,
                            });
                            closeModal();
                        }}
                    >
                        {m['common.save']()}
                    </button>
                </div>
            </AppContent>
        </AppPage>
    );
};

const ConsentFlowReadSharingModal: React.FC<ConsentFlowReadSharingModalProps> = props =>
    props.category.startsWith(VERIFIABLE_DATA_FIELD_PREFIX) ? (
        <ProfileFieldPermissionModal {...props} />
    ) : (
        <CredentialReadSharingModal {...props} />
    );

export default ConsentFlowReadSharingModal;
