---
'@learncard/lca-api-plugin': patch
'@learncard/learn-cloud-plugin': patch
'learn-card-base': patch
'learn-card-app': patch
---

Cache the LCA API encryption key on the device so returning sessions can count and read LearnCloud records before LCA API answers. `getLCAPlugin` takes an optional `encryptionKeyCache` (get, set and clear for one account's entry, matched by LCA API URL and did:key) and checks the cached key against LCA API in the background every session. When LCA API returns a different key, the plugin replaces the entry and calls `onEncryptionKeyReplaced`. LearnCloud writes wait for that check through the new `awaitVerifiedEncryptionKey` method. The app keeps the entry encrypted in web secure storage (non-extractable AES-GCM key, entry ID as AAD), clears it on sign-out with the rest of that storage, and refetches credential counts and lists when the key is replaced.
