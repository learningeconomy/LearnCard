import type { AiFeatureGateReason } from 'learn-card-base';
import * as m from '../../paraglide/messages.js';

export const getAiFeatureGateMessage = (reason: AiFeatureGateReason): string => {
    switch (reason) {
        case 'locked':
            return m['launchpad.aiDisabledLocked']();
        case 'disabled_minor':
            return m['launchpad.aiDisabledMinor']();
        case 'disabled_by_user':
            return m['launchpad.aiDisabledPrivacy']();
        case 'loading':
            return m['common.loading']();
        case 'enabled':
            return '';
    }
};
