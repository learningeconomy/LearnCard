import { expect, mock, test } from 'bun:test';

// With LCA_URL unset the link stays on production, so existing deployments don't change.
delete process.env.LCA_URL;

mock.module('../controllers', () => ({
    getLatestUserSummary: async () => null,
    getAnswerAboutUser: async () => '',
    saveSessionSummary: async () => ({ learnCardLink: 'unused' }),
}));
mock.module('../ownerOperation', () => ({
    runMcpOwnerOperation: <T>(_did: string, operation: () => Promise<T>) => operation(),
}));

const { saveSessionSummaryTool } = await import('../tools');

test('save_session_summary defaults to the production app link', async () => {
    const result = (await saveSessionSummaryTool.handler({ summary: 'covered fractions' }, {
        authInfo: { extra: { did: 'did:example:learner' } },
    } as never)) as { structuredContent: { learnCardLink: string } };

    expect(result.structuredContent.learnCardLink).toBe('https://learncard.app/ai/sessions');
});
