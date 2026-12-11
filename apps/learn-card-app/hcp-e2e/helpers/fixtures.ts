import { test as base } from '@playwright/test';

import { mockDidKitWasmForContext } from '../../tests/route.helpers';

/** Serves DIDKit WASM from the repo instead of the CDN, so no test leaves the box. */
export const test = base.extend({
    context: async ({ context }, use) => {
        await mockDidKitWasmForContext(context);
        // eslint-disable-next-line react-hooks/rules-of-hooks -- Playwright fixture, not a React hook
        await use(context);
    },
});

export { expect } from '@playwright/test';
