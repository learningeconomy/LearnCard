export const getRecognitionDraftKey = (draftId: string): string => `recognitionDraft|${draftId}`;

export const getRecognitionDraftReceiptKey = (id: string): string =>
    `recognitionDraftReceipt|${id}`;

export const getRecognitionApprovalKey = (draftId: string): string =>
    `recognitionApproval:v1:draft|${draftId}`;
