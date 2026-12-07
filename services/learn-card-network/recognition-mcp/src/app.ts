import { createMcpApp, type McpEvent, type McpLogLevel } from '@learncard/mcp';

import { createRecognitionMcpAuth, type RecognitionMcpAuthOptions } from './auth';
import type { RecognitionBrain } from './brain';
import { createRecognitionMcpTools } from './tools';

type CreateRecognitionMcpAppOptions = {
    auth: RecognitionMcpAuthOptions;
    brain: RecognitionBrain;
    onEvent?: (level: McpLogLevel, event: McpEvent) => void;
};

export const createRecognitionMcpApp = ({
    auth,
    brain,
    onEvent,
}: CreateRecognitionMcpAppOptions) => {
    const mcpAuth = createRecognitionMcpAuth(auth);

    return createMcpApp({
        serverInfo: { name: 'learncard-recognition', version: '0.1.0' },
        auth: mcpAuth,
        allowedOrigins: [new URL(mcpAuth.baseUrl).origin],
        tools: createRecognitionMcpTools(brain),
        onEvent,
    });
};
