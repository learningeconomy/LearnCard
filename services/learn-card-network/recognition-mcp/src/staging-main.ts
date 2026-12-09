import { listenMcpApp } from '@learncard/mcp';

import { createRecognitionStagingApp, readRecognitionStagingConfig } from './staging';

const config = readRecognitionStagingConfig(process.env);
const app = createRecognitionStagingApp(config);
listenMcpApp(app, {
    port: config.port,
    host: '0.0.0.0',
    onEvent: (level, event) => console[level](event),
});
