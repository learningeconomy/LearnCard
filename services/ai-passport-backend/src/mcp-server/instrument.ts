import * as Sentry from '@sentry/node';

export const initializeInstrumentation = (): void => {
    // Bun inlines direct process.env.NODE_ENV reads at build time. Read the running
    // container's environment instead; both Fly apps use a production-mode image.
    const { FLY_APP_NAME, NODE_ENV, SENTRY_DSN } = process.env;
    if (FLY_APP_NAME !== 'mcp-learncard' || NODE_ENV !== 'production' || !SENTRY_DSN) return;

    Sentry.init({
        dsn: SENTRY_DSN,
        environment: NODE_ENV,
        sendDefaultPii: false,
        defaultIntegrations: false,
        maxBreadcrumbs: 0,
        tracesSampleRate: 0,
        beforeBreadcrumb: () => null,
        beforeSendTransaction: () => null,
        beforeSend: (event, hint) => {
            // Rebuild, never redact in place: unknown future SDK fields, exception
            // messages/stacks, request data, users, extras and attachments stay local.
            hint.attachments = [];
            const tool = event.tags?.tool;
            return {
                type: undefined,
                ...(typeof event.event_id === 'string' && /^[a-f0-9]{32}$/.test(event.event_id)
                    ? { event_id: event.event_id }
                    : {}),
                level: 'error',
                platform: 'node',
                message: 'backend_operation_failed',
                ...(tool === 'get_user_context' ||
                tool === 'get_answer_about_user' ||
                tool === 'save_session_summary'
                    ? { tags: { tool } }
                    : {}),
            };
        },
    });
};
