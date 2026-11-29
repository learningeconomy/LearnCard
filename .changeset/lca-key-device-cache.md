---
'@learncard/lca-api-plugin': patch
'@learncard/learn-cloud-plugin': patch
'learn-card-base': patch
'learn-card-app': patch
---

Cache the LCA API encryption key on the device so returning sessions can count and read LearnCloud records before LCA API answers. `getLCAPlugin` takes an optional `encryptionKeyCache` (get, set and clear for one account's entry, matched by LCA API URL and did:key) and checks the cached key against LCA API in the background every session. When LCA API returns a different key, the plugin replaces the entry and calls `onEncryptionKeyReplaced`. LearnCloud writes, including `store.delete`, wait for that check through the new `awaitVerifiedEncryptionKey` method, which retries the check and rejects while LCA API still can't confirm a cached key. The app keeps the entry encrypted in web secure storage (non-extractable AES-GCM key, entry ID as AAD), drops writes that land after sign-out cleared that storage, and cancels and refetches its queries when the key is replaced.
