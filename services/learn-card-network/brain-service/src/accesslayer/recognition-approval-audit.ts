import { neogma } from '@instance';
import { ensureRecognitionApprovalAuditConstraint, modelSchemaInitialization } from '@models';

type AutomaticApprovalAudit = {
    draftId: string;
    batchId: string;
    issuerProfileId: string;
    policyId: string;
    policyVersion: string;
    policySavedByDid: string;
    source?: 'session';
    approvedAt: string;
};

const SAVE_AUDIT = `
MERGE (audit:RecognitionApprovalAudit { draftId: $entry.draftId })
ON CREATE SET audit = $entry
RETURN properties(audit) AS entry
`;

/** Preserve the winning automatic approval independently of the Redis claim and policy. */
export const recordAutomaticRecognitionApproval = async (
    entry: AutomaticApprovalAudit
): Promise<void> => {
    await modelSchemaInitialization;
    await ensureRecognitionApprovalAuditConstraint();
    const result = await neogma.queryRunner.run(SAVE_AUDIT, { entry });
    const saved = result.records[0]?.get('entry') as Partial<AutomaticApprovalAudit> | undefined;

    if (
        !saved ||
        Object.entries(entry).some(([key, value]) => saved[key as keyof typeof entry] !== value)
    ) {
        throw new Error('Recognition approval audit did not match the saved approval.');
    }
};
