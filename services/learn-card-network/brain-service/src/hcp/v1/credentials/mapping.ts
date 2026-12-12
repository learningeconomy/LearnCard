/**
 * Pure mapping from a verifiable credential to the HCP entry made from it (LC-2419).
 * It lives in `@learncard/helpers` so the wallet builds My info suggestions with the same
 * mapping and source keys on the device; the brain maps again and verifies on add.
 */
export {
    HCP_CREDENTIAL_CATEGORY as CREDENTIAL_CATEGORY,
    HCP_CREDENTIAL_CATEGORY_DESCRIPTION as CREDENTIAL_CATEGORY_DESCRIPTION,
    HCP_GROUP_RULES as GROUP_RULES,
    hcpCredentialSourceKey as credentialSourceKey,
    mapHcpCredential as mapCredential,
} from '@learncard/helpers';
export type {
    HcpCredentialGroup as CredentialGroup,
    HcpCredentialMapping as CredentialMapping,
    HcpSkipReason as SkipReason,
} from '@learncard/helpers';
