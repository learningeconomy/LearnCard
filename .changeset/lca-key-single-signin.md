---
'@learncard/lca-api-plugin': patch
---

Fetch the LCA API encryption key once at startup. When the wallet's profile loaded, the plugin fetched the did:web key and then signed in with a second new client to fetch the same key again. Every `hash` and `decryptDagJwe` call waits on that startup, so LearnCloud index queries (Passport and Home counts included) waited on two extra LCA API round trips. The plugin now reuses the key and client it already has.
