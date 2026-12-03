// Prints {did, jwt}: a DID-auth VP for a fixed throwaway seed, used as the bench Bearer token.
// Run from a package that depends on @learncard/init, e.g.
//   (cd services/learn-card-network/lca-api && bun ../../../scripts/lambda-cold-start/gen-jwt.mjs) > .bench/didauth.json
import { initLearnCard } from '@learncard/init';
const lc = await initLearnCard({ seed: 'a'.repeat(64) });
const jwt = await lc.invoke.getDidAuthVp({ proofFormat: 'jwt' });
console.log(JSON.stringify({ did: lc.id.did(), jwt }));
