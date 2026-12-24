# CapGo post-deploy smoke — work in progress (LC-2456)

The existing Device Farm workflow tests a staging-configured binary and intentionally disables CapGo. Keep that path unchanged. The CapGo staging channel instead publishes the production-configured LearnCard web bundle, so testing a freshly built staging app after an upload would not prove the deployed update works.

The trigger resolver in `.github/scripts/resolve-capgo-smoke-trigger.cjs` accepts only a successful main-branch push of the named CapGo staging workflow whose upload job succeeded. It reads the source SHA, channel and bundle version from that deployment's commit. Successful no-op, failed and cancelled deploys are ineligible. The existing Device Farm workflow receives deployment-completed events and runs an uncredentialed preflight; this work in progress does not start devices or report an OTA test result.

Before enabling the new path:

1. Connect the existing `workflow_run` preflight in **Native smoke (AWS Device Farm)** (the AWS role trusts its name on `main`) to the separate device jobs. Use the deployed SHA as the candidate and keep deploy and smoke conclusions independent. Keep each deployment's smoke separate from manual/scheduled runs and from other deployments. Prevent duplicate execution when workflow attempts are rerun.
2. Build a separate production-configured test binary for the CapGo channel, retaining the current staging binary for the existing smoke. Configure the updater to request the expected staging channel and verify on both devices that the active OTA version equals the exact expected bundle version before exercising the app. A built-in bundle, a newer deployment racing ahead, or missing version evidence must not pass as the requested deploy.
3. Confirm the demo sign-in and seeded credential against production services, using an appropriate test fixture. Avoid exposing account information in logs and screenshots. Failure to establish a production fixture must be reported clearly, not as a successful native check.
4. Carry deploy run ID, SHA, channel and expected and observed bundle versions into the result artifact, GitHub summary and the single release-owner Slack notification. Preserve separate failure classes and confirm pool cleanup.
5. Test eligible, failed, cancelled, no-op and duplicate deploys; exact-match, missing and raced bundle versions; both platform results and evidence; existing staging schedule/manual dispatch; and the non-blocking deployment contract. After review, validate a real eligible deployment and a skip case. LC-2487's retry behavior must land and be validated before increasing the automated device cadence.

The device-side OTA bootstrap, revision assertion, notification wiring and live validation are not implemented here. Do not treat this groundwork as a completed trigger.
