---
'@learncard/lca-api-plugin': patch
---

`hash` no longer waits on LCA API for wallets that don't hash with its key. The account wallet is built without a did:web, so it hashes with its own seed (`hash` returns `undefined` and LearnCloud falls back to the seed), but `hash` still waited for the profile lookup and the LCA API sign-in before saying so. Every LearnCloud index query, Passport and Home counts included, waited on that. It now returns right away unless the wallet is a did:web profile that hashes with the LCA key.
