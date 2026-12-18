/** Creates an inline MCP App. Card code is bundled here as trusted static source. */
export const buildRecognitionCardHtml = (
    title: string,
    renderSource: string,
    cardStyles = ''
): string =>
    `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
    :root { color-scheme: light dark; color: var(--color-text-primary, light-dark(#18224e, #eff0f5)); font: 15px/1.5 system-ui, sans-serif; }
    body { margin: 0; }
    main { box-sizing: border-box; margin: 0; padding: 20px; border: 1px solid var(--color-border-primary, light-dark(#e2e3e9, #353e64)); border-radius: 20px; }
    h1 { font-size: 1.25rem; margin: 0 0 6px; line-height: 1.25; }
    h2 { font-size: 0.9rem; margin: 18px 0 4px; }
    p { margin: 0 0 8px; }
    p:last-child { margin-bottom: 0; }
    button, .button { font: inherit; font-weight: 600; cursor: pointer; border: 0; border-radius: 20px; padding: 8px 14px; color: white; background: #18224e; text-decoration: none; }
    button:disabled { opacity: 0.5; cursor: default; }
    .eyebrow { font-size: 0.75rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; }
    .badge-top { display: flex; align-items: center; gap: 16px; }
    .badge-mark { flex: 0 0 58px; min-height: 64px; display: grid; place-items: center; border-radius: 18px; color: #065f46; background: #d1fae5; font-size: 1.15rem; font-weight: 750; }
    ul { padding-inline-start: 1.4em; margin-block: 6px; }
    ${cardStyles}
</style>
<main id="recognition-card" aria-live="polite">
    <p>Loading ${title.toLowerCase()}…</p>
</main>
<script type="module">
const cardRoot = document.getElementById('recognition-card');
const pending = new Map();
let nextId = 1;
const send = (message) => window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*');
const hostReplyMs = 10000;
// A chat may ask the person to confirm a link or a tool call before it replies.
const confirmationMs = 120000;
const request = (method, params, replyMs = hostReplyMs) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error('The chat connection did not respond.'));
    }, replyMs);
    pending.set(id, { resolve, reject, timeout });
    send({ id, method, params });
});
const openLink = async (href) => {
    const result = await request('ui/open-link', { url: href }, confirmationMs);
    // Hosts can report a declined link as a result instead of a protocol error.
    if (result?.isError) throw new Error('The chat did not open the link.');
};
const callTool = (name, args) => request('tools/call', { name, arguments: args }, confirmationMs);
const applyTheme = (context) => {
    if (context?.theme === 'light' || context?.theme === 'dark') {
        document.documentElement.style.colorScheme = context.theme;
    }
};
const notifySize = () => send({
    method: 'ui/notifications/size-changed',
    params: { height: Math.ceil(cardRoot.getBoundingClientRect().height) },
});
${renderSource}
window.addEventListener('message', (event) => {
    if (event.source !== window.parent || event.data?.jsonrpc !== '2.0') return;
    const message = event.data;
    if (message.method === 'ui/notifications/tool-result') {
        render(message.params?.structuredContent ?? null, message.params?._meta);
        return;
    }
    if (message.method === 'ui/notifications/host-context-changed') {
        applyTheme(message.params);
        return;
    }
    const response = pending.get(message.id);
    if (!response || (!('error' in message) && !('result' in message))) return;
    clearTimeout(response.timeout);
    pending.delete(message.id);
    if (message.error) response.reject(new Error('The chat could not finish this action.'));
    else response.resolve(message.result);
});
request('ui/initialize', {
    protocolVersion: '2026-01-26',
    appInfo: { name: ${JSON.stringify(title)}, version: '0.1.0' },
    appCapabilities: {},
}).then((host) => {
    applyTheme(host?.hostContext);
    send({ method: 'ui/notifications/initialized' });
    new ResizeObserver(notifySize).observe(cardRoot);
    notifySize();
}).catch(() => {
    if (window.openai?.toolOutput) render(window.openai.toolOutput);
    else cardRoot.textContent = 'The card could not load. The result is available in chat.';
});
</script>
</html>`;
