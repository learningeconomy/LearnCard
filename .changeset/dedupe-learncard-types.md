---
'@learncard/helpers': patch
'@learncard/network-brain-client': patch
'@learncard/sss-key-manager': patch
'@learncard/openid4vc-plugin': patch
---

Stop bundling a private copy of `@learncard/types` into these packages' builds. It's a declared dependency, but because it's a workspace symlink it resolved outside `node_modules` and got inlined. Every consumer then built a second copy of every types zod schema at import. Dropping the copy shrinks `@learncard/helpers` from 1.3 MB to 77 KB and `@learncard/sss-key-manager` from 1.45 MB to 233 KB, and cuts about 70–240 ms from the local Lambda cold-start bench.

`@learncard/openid4vc-plugin` bundles `@learncard/helpers`, which now imports `@learncard/types` at runtime. It already kept `@learncard/types` external, so `@learncard/types` moves from `devDependencies` to `dependencies`.
