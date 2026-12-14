# Device Farm staging smoke

The LearnCard pilot runs every Monday, Wednesday, and Friday at 9:17 a.m. Eastern and on demand from `main` against staging. The release workflow has no dependency on this check. The defaults run Espresso on one physical Android device and XCUITest on one physical iPhone. The workflow reports test outcomes and temporary pool deletion per platform.

## Test a reviewed PR commit

After this workflow change is merged to `main`, select **main** in **Native smoke (AWS Device Farm) → Run workflow**. Leave `pr_number` and `reviewed_sha` empty for the usual main smoke, or provide both for an explicitly reviewed PR:

```bash
gh workflow run native-smoke-devicefarm.yml --ref main \
  -f pr_number=2034 \
  -f reviewed_sha=<full-40-character-approved-head-sha> \
  -f runs=1 -f android_framework=espresso
```

The PR must be open, belong to this repository (no forks), and target `main`. Its current head must match the supplied lowercase SHA. A GitHub account of type `User` with current write, maintain, or admin permission, other than the PR author, must have an active **Approve** review on that exact commit. Accounts of type `Bot` are excluded, but automation submitting reviews under a maintainer's `User` account also counts: the API does not establish whether a person or automation submitted that review. **Approving the PR also authorizes building that commit with the signing credentials.** Reviewers and review automation must apply that trust decision before submitting **Approve**; use **Comment** for feedback that does not authorize credentialed execution. A later dismissal or request for changes invalidates that review; outstanding maintainer requests for changes block the run. API failures fail authorization. Draft PRs are eligible without merging or changing draft status.

Authorization runs in a separate job without signing secrets or AWS credentials. Both native jobs depend on its success and check out the pinned source into `candidate/`. The workflow and Device Farm controller, video download, and cleanup code come from the dispatch's immutable main commit in `control/`. The source SHA, workflow SHA, PR number, and approving login are retained in the job summary and `devicefarm-source` artifact. Device Farm run names identify the source SHA rather than the workflow SHA. A new PR head requires approval of the new SHA and a new dispatch; moving the PR branch after authorization does not change the pinned run.

**Trust boundary:** approval authorizes execution of the selected commit's dependency install hooks, native build/signing scripts, and tests. It is not a sandbox for untrusted PR code. The reviewer must inspect that executable surface before approving. Existing development-signing and staging inputs remain available only in the protected native jobs; their OIDC context still runs from `main`. The main-only GitHub environment policy and AWS role trust do not need widening. Approval is checked when the target is authorized, not continuously throughout a running job; cancel the dispatch if that authorization needs to be withdrawn afterward.

The `candidate/` and `control/` directories run in the same native job under the same runner account. The candidate's install/build code runs before the controller and can modify `control/` or other runner state. Separate checkouts identify the intended source and controller revisions; they do not enforce isolation. The approving account's trust decision is what authorizes this execution.

This adds source selection to the existing **LearnCard Debug sign-in/credential smoke** only. It does not add ScoutPass builds, keyboard scenarios, release-build qualification, or OTA publication. A selected PR must contain the native smoke targets used by the workflow. Extend coverage separately before treating a successful smoke as evidence for those scenarios.

## Provisioning

1. In the pilot AWS account, confirm the GitHub Actions OIDC provider already exists and allows the `sts.amazonaws.com` audience. Deploy `role.yml` in `us-west-2` with the existing Device Farm pilot project ID. The stack needs `CAPABILITY_IAM`. The `RoleArn` output is the value of `DEVICEFARM_SMOKE_ROLE_ARN`.
2. In GitHub, create the `devicefarm-smoke-staging` environment and permit deployments from the `main` branch only. Set `DEVICEFARM_SMOKE_ROLE_ARN` and set `DEVICEFARM_PROJECT_ARN` if using a different project ID from the template default. Supply the existing development signing inputs used by the workflow, including the match access, Apple API key, and app and team variables. See the **Build XCUITest IPA and test runner** step for the full list.
3. Run **Native smoke (AWS Device Farm)** from **Actions** using `main`. Review the Android, iOS, and **Smoke summary** jobs. The summary reports the pool ARN and confirms deletion when Device Farm no longer finds that pool.

Jobs request a six-hour OIDC session so one retry and temporary pool cleanup can finish even when Device Farm is slow.

Each platform retries its first failed Device Farm sample once using the same build and device pool. A pass on retry is reported as flaky, with a count in the run summary and Slack; both attempts and their evidence are retained in the GitHub artifacts. A second failure remains a failure. With multiple repeats or Android frameworks, the platform has one retry total; later failures remain failures. Build, upload, device-selection, and pool-creation errors happen before a sample can be retried and remain infrastructure failures. Pool cleanup must still succeed for the job to pass. Flaky counts are recorded per workflow run in the summary and result artifact; no long-term aggregate is maintained.

## Build and cache timings

Each platform builds the LearnCard workspace dependencies before building the configured staging web bundle once. A reviewed source older than the dependency-only target uses its existing full Nx build before the staging build. Both jobs restore the same lockfile-keyed Bun package cache. On a miss, Android saves the package cache immediately after a successful frozen workspace install, so the archive is available for later runs even if the build or smoke fails. The iOS job only restores it.

For a timing comparison, use equivalent staging source, the same Espresso and XCUITest settings, and comparable devices. Record package cache restore and save, workspace install and build, staging web build, native packaging, Device Farm step, and job completion separately. Compare AWS metered minutes separately from GitHub elapsed time.

## Slack

The **Notify Slack** job uses the repository's `SLACK_BOT_TOKEN` and `DEVICEFARM_SMOKE_SLACK_CHANNEL_ID` repository variable. The bot needs `chat:write` and access to the configured channel. Set the variable after confirming the channel. A configured delivery reports its own outcome in Actions. Scheduled and manual runs on `main` send a notification when they complete without cancellation. The heading uses one overall status icon, and the Android and iOS rows show the result, device model, OS version and last checkpoint when available. The first failed sample on each platform adds its failed checkpoint, failure class, assertion and links to the video, screenshot and Device Farm run when available.

## Failure evidence

Espresso and XCUITest mark app launch, rendered web sign-in UI, demo sign-in confirmed by the Passport heading, access to the credential list, and rendered Capstone Project details. The summary shows the last observed checkpoint and, on failure, the attempted checkpoint and class. A generic assertion or locator timeout is a test failure unless the test or provider supplies more specific evidence. A Device Farm setup or teardown failure is infrastructure. Only positive staging evidence should produce a `backend/staging` marker.

The **GitHub evidence** link gives signed-in GitHub users a direct MP4 artifact when the recording is the only file. Multiple recordings and other evidence are packaged in a ZIP, which can include a short redacted assertion excerpt and the named failure screenshot where Device Farm exposes it. The GitHub summary and Slack message also link to the first failed sample's video and screenshot as individual artifacts. They indicate when either file is unavailable. The native tests take screenshots outside the auth-entry interval. The collector selects only the explicitly named failure image and omits signed URLs from the report. Use the AWS console link for full device logs.

Update the existing pilot CloudFormation stack with `role.yml` and `CAPABILITY_IAM` to enable suite and test lookups and test-level artifact reads. The added read access is scoped to the pilot project. The workflow can still report the job message with the older role.

After the reporting change reaches `main`, verify a green combined run and a reviewed staging-only test revision that deliberately fails the credential-details assertion after the wallet checkpoint. Check that the failed run preserves the original assertion, displays the last and failed checkpoints and class, and links to the video and screenshot in Actions and Slack.

## Recovering an interrupted run

A runner can be stopped before it reaches its in-process cleanup. Use the job log to locate the scheduled run ARN and the temporary pool ARN. Pools created by the workflow are named `lc-smoke-<platform>-<github-run-id>-<attempt>`. In the pilot project, stop any still-active run for that dispatch and wait for it to finish before deleting its exact temporary pool. Confirm the pool is absent afterward.

If a schedule request fails ambiguously without returning a run ARN, Device Farm may still have accepted it. The workflow retains the pool and fails rather than starting another run. Find runs associated with that exact pool and dispatch in the pilot project, confirm they are terminal (stop and wait if needed), then delete that pool and confirm deletion. If a known run cannot be confirmed stopped, follow the same recovery steps using its reported ARN.

Stop confirmation allows up to five minutes for device teardown. ScheduleRun uses a single AWS CLI request so a definitive `ArgumentException` or `LimitExceededException` response can safely be treated as a rejection; other errors and missing run ARNs remain ambiguous and require the recovery procedure above.

A recovery job that can reconcile abandoned pools after timeout or cancellation is a follow-on. Keep recovery scoped to the exact run and pool, so it cannot remove a pool belonging to another dispatch.
