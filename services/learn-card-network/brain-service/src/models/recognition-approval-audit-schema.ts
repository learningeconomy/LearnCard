import { neogma } from '@instance';

const DRAFT_CONSTRAINT = `
CREATE CONSTRAINT recognition_approval_audit_draft_unique IF NOT EXISTS
FOR (audit:RecognitionApprovalAudit) REQUIRE audit.draftId IS UNIQUE
`;

let constraintReady: Promise<unknown> | undefined;

export const ensureRecognitionApprovalAuditConstraint = (): Promise<unknown> => {
    constraintReady ??= neogma.queryRunner.run(DRAFT_CONSTRAINT).catch(error => {
        if (error?.code === 'Neo.ClientError.Schema.EquivalentSchemaRuleAlreadyExists') return;
        constraintReady = undefined;
        throw error;
    });

    return constraintReady;
};
