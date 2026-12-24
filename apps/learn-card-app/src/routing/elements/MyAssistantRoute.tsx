import React, { Suspense } from 'react';
import { useFlags } from 'launchdarkly-react-client-sdk';

import { environment } from '../../config/environment';
import { lazyPage } from '../lazyPage';

// Lazy so the assistant page stays its own split chunk (PREFETCH_CHUNKS['ai-assistant'], LC-2437).
const { Component: MyAssistantPage } = lazyPage(
    () => import('../../pages/my-assistant/MyAssistantPage')
);

/** `/ai/assistant`: only routed in dev or with the enableLearnCardAssistant flag. */
export const MyAssistantRoute: React.FC = () => {
    const flags = useFlags();
    const enabled = environment.DEV || Boolean(flags.enableLearnCardAssistant);
    return enabled ? (
        <Suspense fallback={null}>
            <MyAssistantPage />
        </Suspense>
    ) : null;
};
