---
'@learncard/network-brain-service': patch
'@learncard/lca-api-service': patch
'@learncard/learn-cloud-service': patch
---

Bundle one copy of each package version in the Lambda builds. Bun's install leaves many identical copies of the same version nested under different parents, for example around 15 copies of `@smithy/core@3.38.1` under the `@aws-sdk/*` packages, and esbuild bundled every one of them. The new `scripts/esbuild-dedupe-node-modules.cjs` plugin points them all at one copy. lca-api's bundle drops from 24.7 MB to 19.3 MB, brain's from 18.0 to 15.2 and learn-cloud's from 19.7 to 15.2. Local cold start improves by about 230 / 110 / 65 ms. Different versions are left alone.
