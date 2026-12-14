import { createHash, randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { neogma } from '@instance';
import { runAudienceMutation } from './relationships/recipients';

export interface ReferralSelfTestIssuanceBinding {
    domain: string;
    contractId: string;
    termsId: string;
    recipientId: string;
    requestId: string;
    requesterId: string;
    externalReferenceId: string;
    issuerId: string;
    boostId: string;
    contractVersion: number;
    audienceVersion: number;
    signingAuthority: { name: string; endpoint: string; did: string };
}

export interface ReferralSelfTestIssuanceClaim {
    id: string;
    ownerToken: string;
    credentialId: string;
    binding: ReferralSelfTestIssuanceBinding;
}

type ReferralSelfTestIssuanceReservation =
    | { status: 'claimed'; claim: ReferralSelfTestIssuanceClaim }
    | { status: 'complete'; credentialId: string };

type ReferralSelfTestIssuanceReceipt = Pick<
    ReferralSelfTestIssuanceBinding,
    'issuerId' | 'recipientId' | 'requesterId' | 'boostId' | 'contractVersion' | 'audienceVersion'
> & { completedAt: number };

/** The same predicate is checked while reserving the attempt and linking the outcome. */
export const referralSelfTestIssuanceAllowed = `
    contract.referralProgram IS NOT NULL
    AND contract.id = $testBinding.contractId
    AND terms.id = $testBinding.termsId
    AND coalesce(contract.currentVersion, 1) = $testBinding.contractVersion
    AND coalesce(contract.audienceVersion, 0) = $testBinding.audienceVersion
    AND terms.consentedVersion = $testBinding.contractVersion
    AND terms.status = 'live'
    AND terms.\`referral.requestId\` = $testBinding.requestId
    AND terms.\`referral.requestedBy\` = $testBinding.requesterId
    AND terms.\`referral.externalReferenceId\` = $testBinding.externalReferenceId
    AND EXISTS {
        MATCH (contract)-[:CREATED_BY]->(partner:Profile)
        WITH partner, [(contract)-[:CAN_WRITE]->(writer:Profile)
                       WHERE writer.profileId <> partner.profileId | writer.profileId] AS delegatedIssuers
        WHERE (size(delegatedIssuers) = 0 AND partner.profileId = $testBinding.issuerId)
            OR delegatedIssuers = [$testBinding.issuerId]
    }
    AND EXISTS {
        MATCH (contract)-[request:REQUESTED_FOR|PREVIOUS_VISIBLE_REQUEST|CLOSED_DIRECT_REQUEST]->
              (learner:Profile {profileId: $testBinding.recipientId})-[:CREATED_BY]->(terms)
        MATCH (contract)-[:SHARES_DATA_WITH]->
              (referrer:Profile {profileId: $testBinding.requesterId, type: 'organization'})-[:MANAGED_BY]->(learner)
        WHERE request.requestId = $testBinding.requestId AND request.status = 'accepted'
            AND request.requestedBy = $testBinding.requesterId
            AND request.externalReferenceId = $testBinding.externalReferenceId
            AND coalesce(request.addressedByEmail, false) = false
    }
`;

const digest = (parts: unknown[]): string =>
    createHash('sha256').update(JSON.stringify(parts)).digest('hex');

/** Reserve one suggestion per referral request. Ambiguous failures never release the signing fence. */
export const reserveReferralSelfTestIssuance = async (
    binding: ReferralSelfTestIssuanceBinding
): Promise<ReferralSelfTestIssuanceReservation> => {
    const id = digest([binding.domain, binding.contractId, binding.requestId]);
    const fingerprint = digest([
        binding.termsId,
        binding.recipientId,
        binding.requesterId,
        binding.externalReferenceId,
        binding.issuerId,
        binding.boostId,
        binding.contractVersion,
        binding.audienceVersion,
        binding.signingAuthority.name,
        binding.signingAuthority.endpoint,
        binding.signingAuthority.did,
    ]);
    const ownerToken = randomUUID();
    const credentialId = randomUUID();
    const result = await runAudienceMutation({
        run: () =>
            neogma.queryRunner.run(
                `MATCH (terms:ConsentFlowTerms {id: $testBinding.termsId})-[:CONSENTS_TO]->
                       (contract:ConsentFlowContract {id: $testBinding.contractId})
                 SET contract.audienceLock = coalesce(contract.audienceLock, 0) + 1
                 WITH contract, terms
                 WHERE ${referralSelfTestIssuanceAllowed}
                   AND coalesce(contract.status, 'active') = 'active'
                   AND (terms.expiresAt IS NULL OR datetime(terms.expiresAt) > datetime.realtime())
                   AND (contract.expiresAt IS NULL OR datetime(contract.expiresAt) > datetime.realtime())
                   AND NOT $testBinding.issuerId IN coalesce(terms['terms.deniedWriters'], [])
                 MERGE (attempt:ReferralSelfTestIssuance {id: $id})
                 ON CREATE SET attempt.fingerprint = $fingerprint, attempt.ownerToken = $ownerToken,
                               attempt.credentialId = $credentialId, attempt.createdAt = timestamp(),
                               attempt.issuerId = $testBinding.issuerId, attempt.boostId = $testBinding.boostId,
                               attempt.recipientId = $testBinding.recipientId, attempt.requesterId = $testBinding.requesterId,
                               attempt.contractVersion = $testBinding.contractVersion,
                               attempt.audienceVersion = $testBinding.audienceVersion
                 RETURN attempt.fingerprint = $fingerprint AS matches,
                        attempt.ownerToken = $ownerToken AS acquired,
                        attempt.completedAt IS NOT NULL AS complete, attempt.credentialId AS credentialId`,
                { id, fingerprint, ownerToken, credentialId, testBinding: binding }
            ),
    });
    const record = result.records[0];
    if (!record)
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'The staged referral or its reviewed terms changed. Check the test again.',
        });
    if (record.get('matches') !== true)
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'This test referral already has an outcome attempt with different settings.',
        });
    if (record.get('complete') === true)
        return { status: 'complete', credentialId: record.get('credentialId') as string };
    if (record.get('acquired') !== true)
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'The test outcome is in progress or could not be confirmed. Check it again.',
        });
    return { status: 'claimed', claim: { id, ownerToken, credentialId, binding } };
};

/** Read a committed outcome only when the receipt names the exact staged contract, request and terms. */
export const readCompletedReferralSelfTestIssuance = async (
    input: Pick<
        ReferralSelfTestIssuanceBinding,
        'domain' | 'contractId' | 'requestId' | 'termsId'
    > & {
        credentialId: string;
    }
): Promise<ReferralSelfTestIssuanceReceipt | null> => {
    const id = digest([input.domain, input.contractId, input.requestId]);
    const { records } = await neogma.queryRunner.run(
        `MATCH (attempt:ReferralSelfTestIssuance {id: $id, credentialId: $credentialId})
               -[:ISSUED_TEST_OUTCOME]->(:Credential {id: $credentialId})
         MATCH (attempt)-[:TESTED_TERMS]->(:ConsentFlowTerms {id: $termsId})-[:CONSENTS_TO]->
               (:ConsentFlowContract {id: $contractId})
         WHERE attempt.completedAt IS NOT NULL
         RETURN attempt { .issuerId, .recipientId, .requesterId, .boostId, .contractVersion,
                          .audienceVersion, .completedAt } AS receipt`,
        { ...input, id }
    );
    const receipt = records[0]?.get('receipt') as ReferralSelfTestIssuanceReceipt | undefined;
    return receipt ? { ...receipt, completedAt: Number(receipt.completedAt) } : null;
};
