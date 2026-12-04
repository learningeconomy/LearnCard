import type { InAppMessage, InAppMessageActionTarget } from '@learncard/types';

export interface InAppMessagePresentationEvent {
    type: 'shown' | 'action' | 'dismissed';
    messageId: string;
    presentation: InAppMessage['presentation'];
    source: 'flag' | 'campaign' | 'deepLink' | 'override' | 'test';
    campaignId?: string;
    actionIndex?: number;
    actionSource?: 'step' | 'message';
    actionType?: InAppMessageActionTarget['type'];
    stepIndex?: number;
}

export interface MessageInteraction {
    actionIndex?: number;
    actionSource?: 'step' | 'message';
    actionType?: InAppMessageActionTarget['type'];
    stepIndex?: number;
}

export type MessageCloseReason = 'dismissed' | 'action' | 'expired';

export interface MessagePresentationProps {
    message: InAppMessage;
    onClose: (reason?: MessageCloseReason, details?: MessageInteraction) => void;
    onAction?: (details: MessageInteraction) => void;
}
