import { createSchemaInitializer } from './schema-initializer';

export const ensureClrChildEndorsementConstraints = createSchemaInitializer([
    'CREATE CONSTRAINT clr_endorsement_grant_key IF NOT EXISTS FOR (g:ClrEndorsementGrant) REQUIRE g.key IS UNIQUE',
    'CREATE CONSTRAINT clr_endorsement_entry_key IF NOT EXISTS FOR (e:ClrEndorsementEntry) REQUIRE e.key IS UNIQUE',
    'CREATE INDEX clr_endorsement_grant_owner IF NOT EXISTS FOR (g:ClrEndorsementGrant) ON (g.owner)',
    'CREATE INDEX clr_endorsement_entry_owner_target IF NOT EXISTS FOR (e:ClrEndorsementEntry) ON (e.owner, e.targetId)',
]);
