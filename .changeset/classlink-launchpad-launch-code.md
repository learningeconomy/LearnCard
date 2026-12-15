---
'@learncard/lca-api-service': patch
'@learncard/lca-api-plugin': patch
'learn-card-app': patch
---

Fix ClassLink LaunchPad launches on iOS and Android. The tile opens `/auth/classlink/start?code=…`, and the app used to ignore that code and start its own sign-in, which showed ClassLink's login form because the native auth sheet cannot see the student's ClassLink session. The app now sends the launch code to a new lca-api route, `classlink.exchangeLaunchCode`, which redeems it with the client secret and verifies the id_token (no PKCE or nonce, since the app did not request the code). The app then asks the student to confirm the account before signing in. Web is unchanged.
