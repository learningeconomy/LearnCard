import { neogma } from '@instance';

/** Creates the uniqueness constraints and lookup indexes used by CLR endorsement grants. */
export const ensureClrChildEndorsementConstraints = async (): Promise<void> => {
    for (const query of [
        'CREATE CONSTRAINT clr_endorsement_grant_key IF NOT EXISTS FOR (g:ClrEndorsementGrant) REQUIRE g.key IS UNIQUE',
        'CREATE CONSTRAINT clr_endorsement_entry_key IF NOT EXISTS FOR (e:ClrEndorsementEntry) REQUIRE e.key IS UNIQUE',
        'CREATE INDEX clr_endorsement_grant_owner IF NOT EXISTS FOR (g:ClrEndorsementGrant) ON (g.owner)',
        'CREATE INDEX clr_endorsement_entry_owner_target IF NOT EXISTS FOR (e:ClrEndorsementEntry) ON (e.owner, e.targetId)',
    ]) {
        try {
            await neogma.queryRunner.run(query);
        } catch (error) {
            // Concurrent service starts may race to create the same schema rule.
            if (
                !error ||
                typeof error !== 'object' ||
                !('code' in error) ||
                error.code !== 'Neo.ClientError.Schema.EquivalentSchemaRuleAlreadyExists'
            ) {
                throw error;
            }
        }
    }
};
