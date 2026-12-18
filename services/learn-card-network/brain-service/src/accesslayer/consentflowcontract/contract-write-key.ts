import { createHash, randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import type { ConsentFlowExternalGrantExpectation } from '@learncard/types';
import { neogma } from '@instance';
import { runAudienceMutation } from './relationships/recipients';
import { contractExternalGrantMatches, contractWriteAllowed } from './write-gate';

export interface ContractWriteKeyClaim {
    readonly id: string;
    readonly ownerToken: string;
    readonly credentialId: string;
}

interface ContractWriteKeyRequest {
    readonly domain: string;
    readonly contractId: string;
    readonly writerProfileId: string;
    readonly recipientId: string;
    readonly termsId: string;
    readonly expectedVersion: number | undefined;
    readonly boostId: string;
    readonly signingAuthority: { readonly name: string; readonly endpoint: string };
    readonly mode?: 'suggest';
    readonly idempotencyKey: string;
    readonly expectedExternalGrant?: ConsentFlowExternalGrantExpectation;
}

type Reservation =
    | { readonly status: 'claimed'; readonly claim: ContractWriteKeyClaim }
    | { readonly status: 'complete'; readonly credentialId: string };

const digest = (parts: readonly unknown[]): string =>
    createHash('sha256').update(JSON.stringify(parts)).digest('hex');

/** Consent precedes every replay. Unknown outcomes retain their signing fence. */
export const reserveContractWriteKey = async (
    input: ContractWriteKeyRequest
): Promise<Reservation> => {
    const id = digest([
        input.domain,
        input.contractId,
        input.writerProfileId,
        input.idempotencyKey,
    ]);
    const fingerprint = digest([
        input.recipientId,
        input.boostId,
        input.signingAuthority.name,
        input.signingAuthority.endpoint,
        input.mode ?? null,
        input.expectedExternalGrant?.revision ?? null,
        input.expectedExternalGrant?.hash ?? null,
    ]);
    const claim = { id, ownerToken: randomUUID(), credentialId: randomUUID() };
    const result = await runAudienceMutation({
        run: () =>
            neogma.queryRunner.run(
                `MATCH (terms:ConsentFlowTerms {id: $termsId})-[:CONSENTS_TO]->
                   (contract:ConsentFlowContract {id: $contractId})
             SET contract.audienceLock = coalesce(contract.audienceLock, 0) + 1
             WITH terms, contract WHERE ${contractWriteAllowed}
             MATCH (boost:Boost {id: $boostId})
             WHERE boost.category IS NULL OR terms['terms.write.credentials.categories.' + boost.category] = true
             WITH terms, contract, ${contractExternalGrantMatches} AS externalGrantMatches
             CALL {
                 WITH externalGrantMatches
                 WITH externalGrantMatches WHERE NOT externalGrantMatches
                 RETURN true AS externalGrantMismatch, false AS matches, false AS acquired,
                        false AS complete, null AS credentialId
                 UNION
                 WITH externalGrantMatches
                 WITH externalGrantMatches WHERE externalGrantMatches
                 MERGE (attempt:ContractWriteKey {id: $id})
                 ON CREATE SET attempt.fingerprint = $fingerprint, attempt.ownerToken = $ownerToken,
                               attempt.credentialId = $credentialId
                 WITH attempt
                 FOREACH (_ IN CASE WHEN attempt.expiresAt <= timestamp() THEN [1] ELSE [] END |
                     SET attempt.fingerprint = $fingerprint, attempt.ownerToken = $ownerToken,
                         attempt.credentialId = $credentialId, attempt.completedAt = null,
                         attempt.expiresAt = null)
                 RETURN false AS externalGrantMismatch, attempt.fingerprint = $fingerprint AS matches,
                        attempt.ownerToken = $ownerToken AS acquired,
                        attempt.completedAt IS NOT NULL AS complete, attempt.credentialId AS credentialId
             }
             RETURN externalGrantMismatch, matches, acquired, complete, credentialId`,
                {
                    ...claim,
                    fingerprint,
                    contractId: input.contractId,
                    termsId: input.termsId,
                    expectedVersion: input.expectedVersion ?? null,
                    writerProfileId: input.writerProfileId,
                    recipientId: input.recipientId,
                    boostId: input.boostId,
                    allowConsumedOneTime: false,
                    expectedExternalRevision: input.expectedExternalGrant?.revision ?? null,
                    expectedExternalHash: input.expectedExternalGrant?.hash ?? null,
                }
            ),
    });
    const record = result.records[0];
    if (!record)
        throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'User has not yet approved the latest version of this contract',
        });
    if (record.get('externalGrantMismatch'))
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'External grant revision or hash does not match the expected grant',
        });
    if (!record.get('matches'))
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'IDEMPOTENCY_MISMATCH: This key was used with a different request.',
        });
    if (record.get('complete'))
        return { status: 'complete', credentialId: record.get('credentialId') };
    if (!record.get('acquired'))
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'IN_PROGRESS: The issuance is in progress or its outcome is unconfirmed.',
        });
    return { status: 'claimed', claim };
};
