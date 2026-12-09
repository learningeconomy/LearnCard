import {
    ConsentFlowContract,
    ConsentFlowContractDetails,
    ConsentFlowTerms,
} from '@learncard/types';
import BrokenLink from '../components/svgs/BrokenLink';
import {
    BoostCategoryOptionsEnum,
    CredentialCategoryEnum,
    LaunchPadAppListItem,
    boostCategoryMetadata,
    categoryMetadata,
    contractCategoryNameToCategoryMetadata,
    getBaseUrl,
} from 'learn-card-base';
import type { CurrentUser } from 'learn-card-base/stores/currentUserStore';
import { getPersonalEntry } from './consentPersonalFields';
import { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import { walletPageData } from '../pages/wallet/constants';
import { getAiAppBackgroundStylesForApp } from '../components/ai-passport-apps/aiPassport-apps.helpers';

// Note: The actual value used in contracts needs to be categoryMetadata[category].contractCredentialTypeOverride
const AI_CONTRACT_CATEGORIES = [
    CredentialCategoryEnum.aiSummary,
    CredentialCategoryEnum.aiTopic,
    CredentialCategoryEnum.aiAssessment,
    CredentialCategoryEnum.aiInsight,
    CredentialCategoryEnum.aiPathway,
];

export const AI_CONTRACT_CREDENTIAL_TYPE_OVERRIDES: string[] = AI_CONTRACT_CATEGORIES.map(
    category => {
        return categoryMetadata[category].contractCredentialTypeOverride || category;
    }
);

export const CONTRACT_CATEGORIES: (CredentialCategoryEnum | string)[] = [
    CredentialCategoryEnum.socialBadge,
    CredentialCategoryEnum.achievement,
    CredentialCategoryEnum.learningHistory,
    CredentialCategoryEnum.accomplishment,
    CredentialCategoryEnum.accommodation,
    CredentialCategoryEnum.workHistory,
    CredentialCategoryEnum.qualifications,
    CredentialCategoryEnum.goals,
    CredentialCategoryEnum.professionalTitle,
    CredentialCategoryEnum.roleExperience,
    CredentialCategoryEnum.workExperience,
    CredentialCategoryEnum.payRate,
    CredentialCategoryEnum.workLifeBalance,
    CredentialCategoryEnum.jobStability,
    CredentialCategoryEnum.selfAssignedSkills,
    CredentialCategoryEnum.id,

    ...AI_CONTRACT_CREDENTIAL_TYPE_OVERRIDES,
];

export const VERIFIABLE_DATA_CONTRACT_CATEGORIES = [
    CredentialCategoryEnum.goals,
    CredentialCategoryEnum.professionalTitle,
    CredentialCategoryEnum.roleExperience,
    CredentialCategoryEnum.workExperience,
    CredentialCategoryEnum.payRate,
    CredentialCategoryEnum.workLifeBalance,
    CredentialCategoryEnum.jobStability,
    CredentialCategoryEnum.selfAssignedSkills,
    CredentialCategoryEnum.verifiableData,
];

export const isVerifiableDataContractCategory = (category: string) =>
    VERIFIABLE_DATA_CONTRACT_CATEGORIES.includes(category as CredentialCategoryEnum);

export const isAiContractCategory = (category: string) =>
    AI_CONTRACT_CATEGORIES.includes(category as CredentialCategoryEnum) ||
    AI_CONTRACT_CREDENTIAL_TYPE_OVERRIDES.includes(category);

/**
 * LC-2423: how credential write categories start. `suggest` (the default, for anything
 * a person consents to) keeps the app to suggestions until they choose Add directly.
 * `direct` leaves canWrite unset, so the contract decides; only for first-party flows
 * that consent in the background (LearnCard AI, sample and demo contracts).
 */
export type InitialWriteMode = 'suggest' | 'direct';

const startWriteCategories = (terms: ConsentFlowTerms, writeMode: InitialWriteMode) => {
    if (writeMode === 'direct') return;
    terms.write.credentials.canWrite = Object.fromEntries(
        Object.keys(terms.write.credentials.categories).map(key => [key, false])
    );
};

export const getMinimumTermsForContract = (
    contract: ConsentFlowContract,
    user?: CurrentUser | null,
    { writeMode = 'suggest' }: { writeMode?: InitialWriteMode } = {}
): ConsentFlowTerms => {
    const terms: ConsentFlowTerms = {
        read: {
            anonymize: contract.read.anonymize ?? true,
            credentials: { shareAll: false, sharing: true, categories: {} },
            personal: {},
        },
        write: {
            credentials: { categories: {} },
            personal: {},
        },
    };

    const contractPersonalReadEntries = Object.entries(contract.read?.personal ?? {});
    const contractPersonalWriteEntries = Object.entries(contract.write?.personal ?? {});
    const contractCategoryReadEntries = Object.entries(
        contract.read?.credentials?.categories ?? {}
    );
    const contractCategoryWriteEntries = Object.entries(
        contract.write?.credentials?.categories ?? {}
    );

    contractPersonalReadEntries.forEach(([key, value]) => {
        // Use defaultEnabled flag to determine if field should be enabled by default
        const shouldEnable = value.required || (value.defaultEnabled ?? false);
        terms.read.personal[key] = shouldEnable
            ? getPersonalEntry(key, user, contract.read.anonymize ?? true)
            : '';
    });
    contractPersonalWriteEntries.forEach(([key, value]) => {
        // Use defaultEnabled flag to determine if field should be enabled by default
        terms.write.personal[key] = value.required || (value.defaultEnabled ?? false);
    });
    contractCategoryReadEntries.forEach(([key, value]) => {
        // Use defaultEnabled flag to determine if category should be enabled by default
        const shouldEnable = value.required || (value.defaultEnabled ?? false);
        terms.read.credentials.categories[key] = {
            shareAll: shouldEnable,
            sharing: shouldEnable,
            shared: [],
        };
    });
    contractCategoryWriteEntries.forEach(([key, value]) => {
        // Use defaultEnabled flag to determine if category should be enabled by default
        terms.write.credentials.categories[key] = value.required || (value.defaultEnabled ?? false);
    });
    startWriteCategories(terms, writeMode);

    // LC-2421: the HCP section starts with everything it offers on, as the consent link did.
    if (contract.hcp) terms.hcp = { categories: [...contract.hcp.categories] };

    return terms;
};

export const getFullTermsForContract = (
    contract: ConsentFlowContract,
    user?: CurrentUser | null,
    { writeMode = 'suggest' }: { writeMode?: InitialWriteMode } = {}
): ConsentFlowTerms => {
    const terms: ConsentFlowTerms = {
        read: {
            anonymize: false,
            credentials: { shareAll: true, sharing: true, categories: {} },
            personal: {},
        },
        write: {
            credentials: { categories: {} },
            personal: {},
        },
    };

    const contractPersonalReadEntries = Object.entries(contract.read?.personal ?? {});
    const contractPersonalWriteEntries = Object.entries(contract.write?.personal ?? {});
    const contractCategoryReadEntries = Object.entries(
        contract.read?.credentials?.categories ?? {}
    );
    const contractCategoryWriteEntries = Object.entries(
        contract.write?.credentials?.categories ?? {}
    );

    contractPersonalReadEntries.forEach(([key]) => {
        terms.read.personal[key] = getPersonalEntry(key, user, false);
    });
    contractPersonalWriteEntries.forEach(([key]) => {
        terms.write.personal[key] = true;
    });
    contractCategoryReadEntries.forEach(([key]) => {
        terms.read.credentials.categories[key] = {
            shareAll: true,
            sharing: true,
            shared: [],
        };
    });
    contractCategoryWriteEntries.forEach(([key]) => {
        terms.write.credentials.categories[key] = true;
    });
    startWriteCategories(terms, writeMode);

    if (contract.hcp) terms.hcp = { categories: [...contract.hcp.categories] };

    return terms;
};

type LearnCloudCredentialPage = {
    records?: { uri?: string }[];
    hasMore?: boolean;
    cursor?: string;
};

const MAX_LEARN_CLOUD_PAGE_ITERATIONS = 1000;

export const getAllCredentialUrisForCategory = async (
    wallet: BespokeLearnCard,
    category: string
): Promise<string[]> => {
    const getPage = wallet.index.LearnCloud.getPage;

    if (!getPage) {
        return (
            (await wallet.index.LearnCloud.get({ category }))
                ?.map((item: { uri?: string }) => item.uri)
                .filter((uri): uri is string => Boolean(uri)) ?? []
        );
    }

    const uris: string[] = [];
    let cursor: string | undefined = undefined;
    const seenCursors = new Set<string>();
    let pageIterations = 0;

    // Load sequentially to avoid giant batched `index.get` requests that can overwhelm tRPC.
    while (pageIterations < MAX_LEARN_CLOUD_PAGE_ITERATIONS) {
        const page: LearnCloudCredentialPage | undefined = await getPage(
            { category },
            { cursor, limit: 100 }
        );

        pageIterations += 1;

        if (!page) {
            break;
        }

        uris.push(
            ...((page?.records ?? [])
                .map((item: { uri?: string }) => item.uri)
                .filter((uri): uri is string => Boolean(uri)) as string[])
        );

        if (!page?.hasMore || !page.cursor) {
            break;
        }

        if (seenCursors.has(page.cursor) || page.cursor === cursor) {
            break;
        }

        seenCursors.add(page.cursor);

        cursor = page.cursor;
    }

    return uris;
};

export const getInfoFromContractKey = (key: string) => {
    const metadata = contractCategoryNameToCategoryMetadata(key);
    const options = metadata ?? boostCategoryMetadata[key as BoostCategoryOptionsEnum];
    const isVerifiableDataCategory = isVerifiableDataContractCategory(key);

    // prefer the wallet title + icon
    const walletOptions = walletPageData.find(data => {
        const normalizedKey = key.toLowerCase().replaceAll(' ', '');
        const normalizedOptionTitle = options?.title.toLowerCase();

        const normalizedWalletDataSubtype = data.subtype.endsWith('s')
            ? data.subtype.toLowerCase().slice(0, -1)
            : data.subtype.toLowerCase();
        const normalizedWalletDataTitle = data.title.endsWith('s')
            ? data.title.toLowerCase().slice(0, -1)
            : data.title.toLowerCase();

        return (
            normalizedWalletDataSubtype === normalizedKey ||
            normalizedWalletDataTitle === normalizedOptionTitle ||
            (normalizedKey === 'family' && data.title === 'Families') ||
            (normalizedKey === 'workhistory' && data.title === 'Experiences') ||
            (normalizedKey === 'membership' && data.title === 'IDs') ||
            (normalizedKey === 'course' && data.title === 'Studies')
        );
    });

    if (options) {
        return {
            IconComponent: options.IconComponent,
            iconSrc: isVerifiableDataCategory ? options.CategoryImage : undefined,
            title: walletOptions?.title ?? options.title,
            plural: options.plural ?? `${key}s`,
            iconClassName: `text-white ${isVerifiableDataCategory ? '' : 'p-[3px]'}`,
            iconCircleClass: isVerifiableDataCategory
                ? 'bg-transparent'
                : `bg-${options.color ?? 'cyan-700'}`,
        };
    } else {
        return {
            IconComponent: BrokenLink,
            title: key,
            plural: `${key}s`,
            type: key,
            iconClassName: 'text-white',
            iconCircleClass: 'bg-cyan-700',
        };
    }
};

export const getConsentFlowLinkForContract = (contract: ConsentFlowContractDetails) => {
    const baseUrl = getBaseUrl();
    const isLocalhost = baseUrl.includes('localhost');
    return `http${isLocalhost ? '' : 's'}://${baseUrl}/consent-flow?uri=${contract.uri}`;
};

export const getContractTermsInfo = (contract: ConsentFlowContractDetails) => {
    const readTerms = contract.contract.read;
    const writeTerms = contract.contract.write;

    return {
        requestingRead:
            Object.keys(readTerms.personal).length > 0 ||
            Object.keys(readTerms.credentials.categories).length > 0,
        requestingWrite:
            Object.keys(writeTerms.personal).length > 0 ||
            Object.keys(writeTerms.credentials.categories).length > 0,
    };
};

export const getPrivacyAndDataInfo = (
    contractDetails: ConsentFlowContractDetails,
    app?: LaunchPadAppListItem
) => {
    const { name: contractName, image: contractImage } = contractDetails ?? {};
    const { name: appName, img: appImage } = app ?? {};
    const name = appName ?? contractName;
    const image = appImage ?? contractImage;

    const appStyles = app ? getAiAppBackgroundStylesForApp(app) : { backgroundColor: '#18224E' };

    return { name, image, appStyles };
};
