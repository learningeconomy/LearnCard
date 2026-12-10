import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const tokenEnv = 'LEARNCARD_RECOGNITION_DEMO_TOKEN';
const stderrLimit = 16 * 1024;
const server = 'recognition_demo';
const skill = 'draft-engineering-recognition';
const allowedTools = ['list_recognition_templates', 'draft_recognition'];

type CodexEvent = {
    type: string;
    item?: {
        type: string;
        server?: string;
        tool?: string;
        command?: string;
        status?: string;
        error?: unknown;
        text?: string;
    };
};

type CodexRecognitionDemo = {
    endpoint: URL;
    token: string;
    badge: string;
    recipientProfileId: string;
    evidenceUrl: string;
};

export const runCodexRecognitionDemo = async ({
    endpoint,
    token,
    badge,
    recipientProfileId,
    evidenceUrl,
}: CodexRecognitionDemo) => {
    if (endpoint.hostname !== '127.0.0.1') {
        throw new Error('The Recognition demo requires a loopback endpoint.');
    }

    const workspace = await mkdtemp(join(tmpdir(), 'recognition-codex-demo-'));

    try {
        await mkdir(join(workspace, '.agents', 'skills'), { recursive: true });
        await cp(
            new URL(`../skills/${skill}/`, import.meta.url),
            join(workspace, '.agents', 'skills', skill),
            { recursive: true }
        );

        const prompt = [
            `Use $${skill} from this workspace to create one Recognition draft for the supplied sample. Read the skill before calling tools.`,
            `Approved rubric criterion and badge: ${badge} for a change that adds automated recovery and a regression test.`,
            `Approved evidence: ${evidenceUrl} is a synthetic merged PR authored by the nominee. It adds automatic recovery and a regression test.`,
            `Approved nominee mapping: Pilot learner → ${recipientProfileId}.`,
            'Use only the local Recognition MCP server and workspace skill. The evidence above is complete. Do not browse or access other repositories. Return the draft ID and expiry in a short review digest.',
        ].join('\n');

        const run = spawn(
            'codex',
            [
                '--ask-for-approval',
                'never',
                'exec',
                '--sandbox',
                'read-only',
                '--ephemeral',
                '--ignore-user-config',
                '--skip-git-repo-check',
                '--json',
                '-c',
                `mcp_servers.${server}.url=${JSON.stringify(endpoint.href)}`,
                '-c',
                `mcp_servers.${server}.bearer_token_env_var="${tokenEnv}"`,
                '-c',
                `mcp_servers.${server}.enabled_tools=${JSON.stringify(allowedTools)}`,
                '-c',
                `mcp_servers.${server}.required=true`,
                prompt,
            ],
            {
                cwd: workspace,
                env: { ...process.env, [tokenEnv]: token },
                timeout: 110_000,
                stdio: ['ignore', 'pipe', 'pipe'],
            }
        );

        let skillRead = false;
        let digest: string | undefined;
        let invalidEvent = false;
        const calls: { name: string | undefined; succeeded: boolean }[] = [];
        const lines = createInterface({ input: run.stdout, crlfDelay: Infinity });
        let stderr = '';
        run.stderr.setEncoding('utf8').on('data', (chunk: string) => {
            stderr = (stderr + chunk).slice(-stderrLimit);
        });
        lines.on('line', line => {
            if (!line.trim()) return;
            let parsed: CodexEvent;
            try {
                parsed = JSON.parse(line) as CodexEvent;
            } catch {
                invalidEvent = true;
                return;
            }
            const item = parsed.type === 'item.completed' ? parsed.item : undefined;
            if (!item) return;

            if (
                !skillRead &&
                item.type === 'command_execution' &&
                item.status === 'completed' &&
                item.command?.includes(`${skill}/SKILL.md`)
            ) {
                skillRead = true;
                process.stdout.write(`Codex loaded the ${skill} skill.\n`);
            }
            if (item.type === 'mcp_tool_call' && item.server === server) {
                const succeeded = item.status === 'completed' && !item.error;
                calls.push({ name: item.tool, succeeded });
                process.stdout.write(
                    `MCP tool ${item.tool ?? 'unknown'} → ${succeeded ? 'OK' : 'failed'}\n`
                );
            }
            if (item.type === 'agent_message') digest = item.text;
        });

        const [exitCode, signal] = await once(run, 'close');
        if (exitCode !== 0) {
            const diagnostic = stderr.trim().replaceAll(token, '[redacted]');
            const reason = signal ? `signal ${signal}` : `exit code ${exitCode}`;
            throw new Error(`Codex exited with ${reason}${diagnostic ? `:\n${diagnostic}` : ''}`);
        }
        if (invalidEvent) throw new Error('Codex emitted invalid JSON events.');
        return { calls, skillRead, digest };
    } finally {
        await rm(workspace, { recursive: true, force: true });
    }
};
