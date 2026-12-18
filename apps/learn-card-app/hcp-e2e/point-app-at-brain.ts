/**
 * Points the generated local tenant config (public/tenant-config.json, gitignored)
 * at the HCP E2E brain. Run after `prepare-native-config.ts learncard --stage local`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { BRAIN_URL } from './stack';

const file = resolve(__dirname, '../public/tenant-config.json');
const config = JSON.parse(readFileSync(file, 'utf8'));
config.apis = {
    ...config.apis,
    brainService: `${BRAIN_URL}/trpc`,
    brainServiceApi: `${BRAIN_URL}/api`,
};
writeFileSync(file, `${JSON.stringify(config, null, 4)}\n`);
console.log(`tenant-config.json: brain at ${BRAIN_URL}`);
