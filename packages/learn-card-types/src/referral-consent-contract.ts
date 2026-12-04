import type { ConsentFlowContract } from './lcn';
import type { ReferralProgram } from './referral-org-spec';
import { requestProfileFields } from './verifiable-data-fields';

export type ReferralTenantSchemas = Record<
    string,
    Record<string, { fields: Record<string, unknown> }>
>;

const missingTenant = (_tenant: string, key: string): never => {
    throw new Error(`No tenant schema configuration was supplied for ${key}.`);
};

/** Compile a validated referral program into permissions for the current tenant field schemas. */
export const buildReferralConsentContract = (
    program: ReferralProgram,
    tenants: ReferralTenantSchemas,
    onMissingTenant: (tenant: string, key: string) => never = missingTenant
): ConsentFlowContract => {
    const read: ConsentFlowContract['read'] = {
        personal: {},
        credentials: {
            categories: {
                [program.outcomes.category]: { required: !!program.outcomes.required },
            },
        },
    };
    for (const ask of program.asks?.personal ?? []) {
        const { key, required } = typeof ask === 'string' ? { key: ask, required: false } : ask;
        read.personal[key] = { required };
    }
    for (const ask of program.asks?.verifiableData ?? []) {
        const { key, required } = typeof ask === 'string' ? { key: ask, required: false } : ask;
        const [tenant, schema, field] = key.split(':');
        if (!tenant || !schema || !Object.prototype.hasOwnProperty.call(tenants, tenant))
            return onMissingTenant(tenant ?? '', key);
        Object.assign(
            read.credentials.categories,
            requestProfileFields(
                tenant,
                schema,
                tenants[tenant]!,
                field ? [field] : undefined,
                required
            )
        );
    }
    return {
        read,
        write: {
            personal: {},
            credentials: {
                categories: {
                    [program.outcomes.category]: { required: !!program.outcomes.required },
                },
            },
        },
    };
};
