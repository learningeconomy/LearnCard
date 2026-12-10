import crypto from 'crypto';

import { assertNewSeedIsStrong } from '@learncard/didkey-plugin';

/** Mints the seed for a brand-new identity. Existing seeds are never re-checked. */
export const generateRandomSeed = () => {
    const seed = crypto.randomBytes(32).toString('hex');

    assertNewSeedIsStrong(seed);

    return seed;
};
