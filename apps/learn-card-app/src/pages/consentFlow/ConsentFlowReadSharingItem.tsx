import React from 'react';
import { VERIFIABLE_DATA_FIELD_PREFIX, ConsentFlowTerms } from '@learncard/types';
import { Updater } from 'use-immer';
import { AppRippleEffect } from 'learn-card-base/ui/widgets';

import { useGetCredentialCount, CredentialCategory, ModalTypes, useModal } from 'learn-card-base';
import SkinnyCaretRight from 'learn-card-base/svgs/SkinnyCaretRight';
import ConsentFlowReadSharingModal from './ConsentFlowReadSharingModal';
import { useContractCategoryInfo } from '../../hooks/useContractCategoryInfo';
import * as m from '../../paraglide/messages.js';
import { localizeCategoryTitle } from '../../i18n/categoryTitle';

type ConsentFlowReadSharingItemProps = {
    term: ConsentFlowTerms['read']['credentials']['categories'][string];
    setTerm?: Updater<ConsentFlowTerms['read']['credentials']['categories'][string]>;
    category: string;
    required?: boolean;
    contractOwnerDid?: string;
    onClickOverride?: () => void;
    hideIcon?: boolean;
    titleOverride?: string;
    infoText?: string;
};

const ConsentFlowReadSharingItem: React.FC<ConsentFlowReadSharingItemProps> = ({
    term,
    setTerm,
    category,
    required,
    contractOwnerDid,
    onClickOverride,
    hideIcon,
    titleOverride,
    infoText,
}) => {
    const { newModal } = useModal({
        desktop: ModalTypes.Right,
        mobile: ModalTypes.Right,
    });

    const { IconComponent, iconSrc, title, iconClassName, iconCircleClass } =
        useContractCategoryInfo(category);

    const { data: count } = useGetCredentialCount(category as CredentialCategory);

    const totalCount = typeof count === 'number' ? count : '?';

    const disabled =
        !category.startsWith(VERIFIABLE_DATA_FIELD_PREFIX) &&
        required &&
        term.sharing === true &&
        term.shareAll === true;

    return (
        <li className="border-b border-solid border-grayscale-200 last:border-none text-black transition-colors">
            <button
                type="button"
                onClick={
                    onClickOverride
                        ? onClickOverride
                        : () =>
                              newModal(
                                  <ConsentFlowReadSharingModal
                                      term={term}
                                      setTerm={setTerm}
                                      category={category}
                                      required={required}
                                      contractOwnerDid={contractOwnerDid}
                                  />
                              )
                }
                className="w-full h-full flex items-center gap-[10px] py-[15px] px-[10px] relative overflow-hidden ion-activatable not:disabled:hover:bg-grayscale-100 disabled:pointer-events-none transition-colors"
                disabled={disabled}
            >
                {!hideIcon && (
                    <div
                        className={`flex items-center justify-center h-[40px] w-[40px] rounded-full shrink-0 ${iconCircleClass}`}
                        role="presentation"
                    >
                        {iconSrc ? (
                            <img src={iconSrc} className="h-[30px] w-[30px] text-white" />
                        ) : (
                            <IconComponent className={`h-[30px] w-[30px] ${iconClassName}`} />
                        )}
                    </div>
                )}
                {/* <section className="flex flex-col flex-1 items-start"> */}
                {/* <ConsentFlowReadSharingStatus term={term} /> */}

                <div className="flex flex-col flex-1 min-w-0 items-start">
                    <h4 className="w-full break-words text-[17px] text-grayscale-900 font-notoSans font-[600] leading-[24px] tracking-[0.25px] grow text-left">
                        {/* TODO pluralize for everything except Work History */}
                        {titleOverride ?? localizeCategoryTitle(title)}
                    </h4>

                    {required && (
                        <span className="text-[14px] text-grayscale-600 text-left self-start">
                            {m['arabicFixes.required']()}
                        </span>
                    )}

                    {!required && infoText && (
                        <p className="text-grayscale-600 text-[14px] font-notoSans text-left">
                            {infoText}
                        </p>
                    )}
                </div>

                <section className="flex items-center">
                    {term.sharing && (
                        <>
                            {term.shareAll && (
                                <span className="text-emerald-700 font-notoSans text-[14px] font-[600]">
                                    {m['consentFlow.sync.liveSyncing']()}
                                </span>
                            )}
                            {!term.shareAll && (
                                <span className="text-grayscale-600 font-notoSans text-[14px] font-[600]">
                                    {`${term.shared?.length ?? 0}/${totalCount}`}
                                </span>
                            )}
                        </>
                    )}
                    {!term.sharing && (
                        <span className="text-grayscale-500 font-notoSans text-[14px] font-[600]">
                            {m['consentFlow.deny']()}
                        </span>
                    )}

                    {!disabled && (
                        <SkinnyCaretRight className="h-[20px] w-[20px] text-grayscale-400" />
                    )}
                </section>

                {!required && <AppRippleEffect />}
            </button>
        </li>
    );
};

export default ConsentFlowReadSharingItem;
