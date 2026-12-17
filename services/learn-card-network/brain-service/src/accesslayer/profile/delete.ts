import { neogma } from '@instance';
import { ProfileType } from 'types/profile';
import { deleteHcpDataForSubject } from 'src/hcp';

export const deleteProfile = async (profile: ProfileType): Promise<void> => {
    // Use the stable DID throughout cleanup because a profile handle can be reassigned.
    const { did } = profile;

    // HCP data is keyed by the profile DID (the HCP router's subjectDid). Delete it
    // first, in its own transaction: if it fails, the profile is not deleted, so no
    // HCP data is orphaned and the delete can be retried.
    await deleteHcpDataForSubject(did);

    // Expire any pending guardian credentials this profile was waiting on approval for
    await neogma.queryRunner.run(
        `MATCH (p:Profile {did: $did})-[:CREATED_INBOX_CREDENTIAL]->(ic:InboxCredential)
         WHERE ic.guardianStatus = 'AWAITING_GUARDIAN'
         SET ic.guardianStatus = 'GUARDIAN_REJECTED', ic.currentStatus = 'EXPIRED'`,
        { did }
    );

    // Expire any pending guardian credentials this profile was supposed to approve (guardian side)
    await neogma.queryRunner.run(
        `MATCH (p:Profile {did: $did})-[:HAS_CONTACT_METHOD]->(cm:ContactMethod {type: 'email'})
         MATCH (ic:InboxCredential {guardianStatus: 'AWAITING_GUARDIAN'})
         WHERE ic.guardianEmail = cm.value
         SET ic.guardianStatus = 'GUARDIAN_REJECTED', ic.currentStatus = 'EXPIRED'`,
        { did }
    );

    // Delete contact methods owned by this profile to prevent orphaned nodes
    await neogma.queryRunner.run(
        `MATCH (p:Profile {did: $did})-[:HAS_CONTACT_METHOD]->(cm:ContactMethod)
         DETACH DELETE cm`,
        { did }
    );

    // Delete share previews owned by this profile to prevent orphaned nodes.
    await neogma.queryRunner.run(
        `MATCH (p:Profile {did: $did})-[:PUBLISHED_CREDENTIAL_SHARE_PREVIEW]->(preview:CredentialSharePreview)
         DETACH DELETE preview`,
        { did }
    );

    // Delete the profile and its saved personal designs together in this statement.
    await neogma.queryRunner.run(
        `MATCH (p:Profile {did: $did})
         OPTIONAL MATCH (p)-[:OWNS_PERSONAL_RECOGNITION_TEMPLATE]->(template:PersonalRecognitionTemplate)
         WITH p, collect(template) AS templates
         FOREACH (template IN templates | DETACH DELETE template)
         DETACH DELETE p`,
        { did }
    );
};
