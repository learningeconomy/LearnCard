import { createHash } from 'node:crypto';

import type { Client } from '@modelcontextprotocol/sdk/client/index.js';

const toolNames = [
    'list_recognition_templates',
    'draft_recognition',
    'prepare_recognition_batch',
    'get_recognition_batch_status',
] as const;
type ToolName = (typeof toolNames)[number];
type FailureCategory =
    | 'Node.js 24.2 or later required'
    | 'invalid configuration'
    | 'evidence outside the approved public fixture'
    | 'MCP SDK unavailable'
    | 'MCP connection failed'
    | 'required MCP tools unavailable'
    | 'badge unavailable under this grant'
    | 'unexpected tool result'
    | `${ToolName} failed`;

class PilotError extends Error {
    readonly category: FailureCategory;

    constructor(category: FailureCategory) {
        super(category);
        this.category = category;
    }
}

function requireMatch(condition: unknown, category: FailureCategory): asserts condition {
    if (!condition) throw new PilotError(category);
}

const call = async (client: Client, name: ToolName, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args }).catch(() => {
        throw new PilotError(`${name} failed`);
    });
    const content = result.structuredContent;
    requireMatch(
        !result.isError && content && typeof content === 'object' && !Array.isArray(content),
        `${name} failed`
    );
    return content as Record<string, unknown>;
};

const findTemplate = async (client: Client, badgeId: string) => {
    let cursor: string | undefined;

    do {
        const page = await call(client, 'list_recognition_templates', cursor ? { cursor } : {});
        requireMatch(Array.isArray(page.records), 'unexpected tool result');
        if (page.records.some(record => record?.boostId === badgeId)) return;
        cursor = typeof page.nextCursor === 'string' ? page.nextCursor : undefined;
    } while (cursor);

    throw new PilotError('badge unavailable under this grant');
};

const required = (name: string): string => {
    const value = process.env[name];
    requireMatch(value && value.trim(), 'invalid configuration');
    return value;
};

const pilotUrl = (name: string): URL => {
    const url = URL.parse(required(name));
    const local = url?.protocol === 'http:' && url.hostname === '127.0.0.1';
    requireMatch(url && (url.protocol === 'https:' || local), 'invalid configuration');
    requireMatch(!url.username && !url.password, 'invalid configuration');
    return url;
};

const approvedEvidenceUrl = (): string => {
    const evidence = URL.parse(required('RECOGNITION_EVIDENCE_URL'));
    const base = URL.parse(required('RECOGNITION_EVIDENCE_BASE_URL'));
    const publicFixture = (url: URL | null): url is URL =>
        url !== null &&
        url.protocol === 'https:' &&
        /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) &&
        !/\.(?:localhost|local|internal|test|example|invalid|lan|home|corp|onion|arpa)$/i.test(
            url.hostname
        ) &&
        !url.port &&
        !url.username &&
        !url.password &&
        /^\/(?:[a-z0-9._~-]+\/)*[a-z0-9._~-]+\/?$/i.test(url.pathname) &&
        !/[?#]/.test(url.href);

    requireMatch(
        publicFixture(base) &&
            publicFixture(evidence) &&
            base.origin === evidence.origin &&
            base.pathname !== '/' &&
            base.pathname.endsWith('/') &&
            evidence.pathname.startsWith(base.pathname) &&
            evidence.pathname !== base.pathname,
        'evidence outside the approved public fixture'
    );
    return evidence.href;
};

const main = async (): Promise<string> => {
    const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
    requireMatch(major > 24 || (major === 24 && minor >= 2), 'Node.js 24.2 or later required');

    const endpoint = pilotUrl('RECOGNITION_MCP_URL');
    const reviewOrigin = pilotUrl('RECOGNITION_REVIEW_ORIGIN');
    const badgeId = required('RECOGNITION_BADGE_ID');
    const recipientProfileId = required('RECOGNITION_RECIPIENT_PROFILE_ID');
    const token = required('RECOGNITION_ACCESS_TOKEN');
    const evidenceUrl = approvedEvidenceUrl();
    const operationId = required('RECOGNITION_OPERATION_ID');
    const idempotencyKey = createHash('sha256')
        .update(`recognition-standalone-review:${operationId}`)
        .digest('hex');

    const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
        import('@modelcontextprotocol/sdk/client/index.js'),
        import('@modelcontextprotocol/sdk/client/streamableHttp.js'),
    ]).catch(() => {
        throw new PilotError('MCP SDK unavailable');
    });
    const transport = new StreamableHTTPClientTransport(endpoint, {
        fetch: (input, init) => fetch(input, { ...init, redirect: 'error' }),
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    const client = new Client({ name: 'recognition-standalone-review', version: '1.0.0' });

    try {
        await client.connect(transport).catch(() => {
            throw new PilotError('MCP connection failed');
        });
        const available = new Set<string>();
        let cursor: string | undefined;
        do {
            const page = await client.listTools(cursor ? { cursor } : {}).catch(() => {
                throw new PilotError('required MCP tools unavailable');
            });
            for (const tool of page.tools) available.add(tool.name);
            cursor = page.nextCursor;
        } while (cursor && toolNames.some(name => !available.has(name)));
        requireMatch(
            toolNames.every(name => available.has(name)),
            'required MCP tools unavailable'
        );

        await findTemplate(client, badgeId);
        const { draftId, expiresAt } = await call(client, 'draft_recognition', {
            boostId: badgeId,
            recipientProfileId,
            evidenceRefs: [evidenceUrl],
            idempotencyKey,
        });
        requireMatch(
            typeof draftId === 'string' &&
                draftId &&
                typeof expiresAt === 'string' &&
                Number.isFinite(Date.parse(expiresAt)),
            'unexpected tool result'
        );
        // The same operation ID recovers its original draft receipt. Preparing the same
        // draft ID also recovers an existing batch even after the draft itself expires.
        const batch = await call(client, 'prepare_recognition_batch', { draftIds: [draftId] });
        const { batchId, reviewUrl, nominations } = batch;
        requireMatch(
            typeof batchId === 'string' &&
                /^[a-f0-9]{64}$/.test(batchId) &&
                Array.isArray(nominations) &&
                nominations.length === 1 &&
                nominations[0]?.draftId === draftId &&
                nominations[0]?.recipientProfileId === recipientProfileId &&
                ['pending', 'approved'].includes(nominations[0]?.status),
            'unexpected tool result'
        );

        const review = typeof reviewUrl === 'string' ? URL.parse(reviewUrl) : null;
        requireMatch(
            review &&
                !review.username &&
                !review.password &&
                review.origin === reviewOrigin.origin &&
                review.pathname === `/recognition/review/${batchId}` &&
                !/[?#]/.test(review.href),
            'unexpected tool result'
        );
        return review.href;
    } finally {
        await client.close();
    }
};

// Older Node releases with type stripping can load this file without import.meta.main.
// Let the explicit version check report a failure instead of exiting silently.
if (import.meta.main !== false) {
    try {
        console.log(await main());
    } catch (error) {
        const category = error instanceof PilotError ? error.category : 'unexpected failure';
        console.error(`Recognition pilot failed (${category}).`);
        process.exitCode = 1;
    }
}
