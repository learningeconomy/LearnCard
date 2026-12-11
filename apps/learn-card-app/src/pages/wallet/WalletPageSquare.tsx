import React from 'react';
import numeral from 'numeral';

import * as m from '../../paraglide/messages.js';

import DotIcon from 'learn-card-base/svgs/DotIcon';
import { QualificationsIconSolidColor } from 'learn-card-base/svgs/wallet/QualificationsIcon';

import { CredentialCategoryEnum } from 'learn-card-base';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';

import { useTheme } from '../../theme/hooks/useTheme';
import { StyleSetEnum } from '../../theme/styles';
import { AppSkeletonText } from 'learn-card-base/ui/feedback/AppSkeletonText';

/**
 * Maps each CredentialCategoryEnum value to the existing translated tile
 * label in wallet.categories.*. Lets us render the Passport tile title in the
 * active locale instead of the hardcoded EN string in DEFAULT_CATEGORIES'
 * `labels.plural`. Falls back to the hardcoded label for any category not in
 * this map (custom-theme categories, etc.).
 */
const CATEGORY_TITLE: Partial<Record<CredentialCategoryEnum, () => string>> = {
    [CredentialCategoryEnum.aiTopic]: m['wallet.categories.aiSessions'],
    [CredentialCategoryEnum.aiPathway]: m['wallet.categories.aiPathways'],
    [CredentialCategoryEnum.aiInsight]: m['wallet.categories.aiInsights'],
    [CredentialCategoryEnum.skill]: m['wallet.categories.skills'],
    [CredentialCategoryEnum.socialBadge]: m['wallet.categories.socialBadges'],
    [CredentialCategoryEnum.achievement]: m['wallet.categories.achievements'],
    [CredentialCategoryEnum.qualifications]: m['wallet.categories.qualifications'],
    [CredentialCategoryEnum.learningHistory]: m['wallet.categories.studies'],
    [CredentialCategoryEnum.accomplishment]: m['wallet.categories.portfolio'],
    [CredentialCategoryEnum.accommodation]: m['wallet.categories.assistance'],
    [CredentialCategoryEnum.workHistory]: m['wallet.categories.experiences'],
    [CredentialCategoryEnum.family]: m['wallet.categories.families'],
    [CredentialCategoryEnum.id]: m['wallet.categories.ids'],
};
interface WalletPageSquareProps {
    handleClickSquare: (subtype: CredentialCategoryEnum) => void;
    walletPageItem: {
        categoryId: CredentialCategoryEnum;
        labels: { singular: string; plural: string };
    };
    count: number | null;
    showNewItemIndicator?: boolean;
    loading?: boolean;
}

const WalletPageSquare: React.FC<WalletPageSquareProps> = ({
    handleClickSquare,
    walletPageItem,
    count,
    showNewItemIndicator,
    loading,
}) => {
    const { categoryId: categoryType } = walletPageItem;
    const { theme, getThemedCategory, getStyleSet, colors: themeColors } = useTheme();
    const { icons, colors } = getThemedCategory(categoryType);

    const { IconWithShape: themedIconWithShape, Icon } = icons;
    const IconWithShape =
        theme.id === 'formal' && categoryType === CredentialCategoryEnum.qualifications
            ? QualificationsIconSolidColor
            : themedIconWithShape;
    const { primaryColor, secondaryColor, indicatorColor, borderColor } = colors;

    const passportCardBgColor = themeColors?.defaults?.passportCardBgColor;
    const passportCardTextColor = themeColors?.defaults?.passportCardTextColor;
    // The section-standard orange-500 badge needs dark text for readable contrast.
    const countTextColor =
        theme.id === 'colorful' && categoryType === CredentialCategoryEnum.qualifications
            ? 'text-grayscale-900'
            : 'text-white';

    let metaData: React.ReactNode | null = (
        <p className={`${countTextColor} font-poppins font-semibold text-base`}>
            {count === null ? '—' : numeral(count).format('0a')}
        </p>
    );

    let metaDataContainerStyles = 'w-[50px]';

    if (
        categoryType === CredentialCategoryEnum.aiInsight ||
        categoryType === CredentialCategoryEnum.aiPathway
    ) {
        metaData = (
            <p className="text-white font-poppins font-semibold text-base">
                {m['passport.explore']()}
            </p>
        );
        metaDataContainerStyles = 'w-[80px]';
    }

    let cardStyles = 'pt-8';
    if (
        categoryType === CredentialCategoryEnum.aiInsight ||
        categoryType === CredentialCategoryEnum.accommodation ||
        categoryType === CredentialCategoryEnum.id
    ) {
        cardStyles = 'pt-6';
    }

    const styles = getStyleSet(StyleSetEnum.wallet);
    const categoryTitle = CATEGORY_TITLE[categoryType]?.() ?? walletPageItem.labels.plural;

    return (
        <button
            data-iam-anchor={`wallet.category.${categoryType.toLowerCase().replaceAll(' ', '-')}`}
            type="button"
            key={walletPageItem.categoryId}
            aria-label={categoryTitle}
            className="w-full flex items-center justify-center flex-1 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-[25px]"
            onClick={() => handleClickSquare(categoryType)}
        >
            <div
                className={`w-[160px] flex-1 rounded-[25px] shadow-bottom-2-6 px-4 pb-6  flex flex-col items-center justify-between border-[3px] border-white ${cardStyles} ${
                    !passportCardBgColor ? `bg-${primaryColor}` : ''
                } ${styles?.cardStyles}`}
                style={passportCardBgColor ? { backgroundColor: passportCardBgColor } : undefined}
            >
                <div className="w-full flex items-center justify-center relative">
                    {IconWithShape ? (
                        <IconWithShape className={styles?.iconStyles} />
                    ) : (
                        <Icon className={styles?.iconStyles} />
                    )}
                </div>

                <div className="w-full flex items-center justify-center flex-col relative">
                    <p
                        className={`font-poppins text-[18px] font-semibold xs:text-[14px] text-center ${
                            passportCardTextColor ?? 'text-grayscale-900'
                        }`}
                    >
                        {categoryTitle}
                    </p>
                    {/* TODO: ADD SKELETON LOADER HERE ... i want the skeleton loader to retain the same width and height as the div + color but with a skeleton loader */}
                    <div
                        className={`flex items-center justify-center rounded-full mt-1 relative h-[30px] bg-${secondaryColor} ${metaDataContainerStyles}`}
                    >
                        {showNewItemIndicator && (
                            <div
                                className={`absolute top-[-3px] right-[-3px] border-2 rounded-full border-solid z-10 border-${borderColor}`}
                            >
                                <DotIcon className={`text-${indicatorColor}`} />
                            </div>
                        )}
                        {loading ? (
                            <div className="relative w-full h-full rounded-full overflow-hidden">
                                <AppSkeletonText className="h-full m-0" animated />
                                <div className="absolute inset-0 flex items-center justify-center">
                                    <AppSpinner
                                        name="crescent"
                                        role="status"
                                        aria-label={m['common.loading']()}
                                        className={`${countTextColor} h-5 w-5`}
                                    />
                                </div>
                            </div>
                        ) : (
                            metaData
                        )}
                    </div>
                </div>
            </div>
        </button>
    );
};

export default WalletPageSquare;
