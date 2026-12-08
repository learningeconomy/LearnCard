import { expect, mock, test } from 'bun:test';

// LCA_URL is read when env.ts loads, so it is set before the tool module is imported.
process.env.LCA_URL = 'https://staging.learncard.ai/';

mock.module('../controllers', () => ({
    getLatestUserSummary: async () => null,
    getAnswerAboutUser: async () => '',
    saveSessionSummary: async () => ({ learnCardLink: 'unused' }),
}));
mock.module('../ownerOperation', () => ({
    runMcpOwnerOperation: <T>(_did: string, operation: () => Promise<T>) => operation(),
}));

const { saveSessionSummaryTool } = await import('../tools');

test('save_session_summary links to the configured app, not production', async () => {
    const result = (await saveSessionSummaryTool.handler({ summary: 'covered fractions' }, {
        authInfo: { extra: { did: 'did:example:learner' } },
    } as never)) as { structuredContent: { success: boolean; learnCardLink: string } };

    expect(result.structuredContent.success).toBe(true);
    expect(result.structuredContent.learnCardLink).toBe('https://staging.learncard.ai/ai/sessions');
});
