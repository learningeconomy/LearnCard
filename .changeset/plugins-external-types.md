---
'@learncard/network-plugin': patch
'@learncard/learn-cloud-plugin': patch
---

Stop bundling a private copy of `@learncard/types`, and move it from `devDependencies` to `dependencies`. `@learncard/network-plugin` drops from 1.15 MB to 159 KB and `@learncard/learn-cloud-plugin` from 1.27 MB to 283 KB. Together with the rebuilt `@learncard/openid4vc-plugin`, this cuts about 150 ms more from lca-api's local Lambda cold-start bench.
