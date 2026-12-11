import { randomBytes, timingSafeEqual } from 'node:crypto';

import type { LCNClient } from '@learncard/network-brain-client';
import {
    RECOGNITION_BATCH_LIMIT,
    RecognitionBatchIdValidator,
    RecognitionDraftReceiptValidator,
    type LCNNotification,
} from '@learncard/types';
import express, { type Request, type Response } from 'express';

type Review = Awaited<ReturnType<LCNClient['recognition']['reviewBatch']['query']>>;
type Approval = Extract<Review['nominations'][number], { status: 'approved' }>;
type Actor = 'reviewer' | 'recipient';
const secret = () => randomBytes(32).toString('base64url');
const escape = (text: string) =>
    text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');

const document = (title: string, body: string) => `<!doctype html><html lang="en">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Recognition Pilot</title>
<style>
    body { font: 16px/1.5 system-ui, sans-serif; color: #18224e; background: #eff0f5; margin: 0; padding: 48px 16px; }
    main { box-sizing: border-box; width: min(100%, 570px); margin: auto; border-radius: 20px; background: #fff; padding: 28px; box-shadow: 0 10px 30px #18224e15; }
    h1, h2, p { margin: 0 0 12px; } h2 { font-size: 1.1rem; } a { color: #065f46; }
    button { cursor: pointer; border: none; border-radius: 20px; padding: 12px 20px; font: 600 15px system-ui; background: #18224e; color: white; }
    input { font: inherit; } input[type=password] { display: block; box-sizing: border-box; width: 100%; border: 1px solid #c5c8d3; border-radius: 12px; padding: 10px; margin-block: 6px 16px; }
    article { background: #fbfbfc; padding: 14px; border: 1px solid #e2e3e9; border-radius: 14px; margin: 14px 0; overflow-wrap: anywhere; }
    .success { color: #065f46; background: #ecfdf5; border-color: #a7f3d0; }
    .label { font-size: 0.8rem; font-weight: 700; color: #52597a; }
</style><main><p class="label">LearnCard Recognition · Test organization</p><h1>${title}</h1>${body}</main></html>`;

// The production app reads the fragment directly. This server-rendered test
// account view copies the public challenge to the query before sign-in.
const readCardFragment = (nonce: string) => `<script nonce="${nonce}">
    const fragment = new URLSearchParams(location.hash.slice(1));
    if (/^[a-f0-9]{64}$/.test(fragment.get('cardChallenge') || '')) {
        const url = new URL(location.href);
        url.searchParams.set('cardChallenge', fragment.get('cardChallenge'));
        url.searchParams.set('selected', fragment.get('selected') || '');
        url.hash = '';
        location.replace(url.href);
    }
</script>`;

const cardRequest = (request: Request) => {
    const { cardChallenge: challenge, selected } = request.query;
    if (
        typeof challenge !== 'string' ||
        !/^[a-f0-9]{64}$/.test(challenge) ||
        typeof selected !== 'string'
    )
        return;
    const ids = selected.split(',');
    if (
        ids.length > RECOGNITION_BATCH_LIMIT ||
        new Set(ids).size !== ids.length ||
        ids.some(id => !RecognitionDraftReceiptValidator.shape.draftId.safeParse(id).success)
    )
        return;
    return { challenge, ids };
};

/** Browser views for this disposable pilot, backed by real signed-in test LearnCard profiles. */
export const createChatGptPilotBrowser = (options: {
    origin: URL;
    reviewer: LCNClient;
    recipient: LCNClient;
    recipientName: string;
    displayCredential: (uri: string) => Promise<{ name: string; verified: boolean }>;
    readNotifications: (actor: Actor) => Promise<LCNNotification[]>;
}) => {
    const access = { reviewer: secret(), recipient: secret() };
    const session = { reviewer: secret(), recipient: secret() };
    const cookie = (actor: Actor) => `pilot_${actor}`;
    const signedIn = (req: Request, actor: Actor) =>
        req
            .get('cookie')
            ?.split(';')
            .some(value => value.trim() === `${cookie(actor)}=${session[actor]}`);
    const actorForPath = (path: string): Actor | undefined => {
        if (path.startsWith('/recognition/review/') || path === '/pilot/notifications/reviewer')
            return 'reviewer';
        if (
            path === '/claim/boost' ||
            path.startsWith('/claim/boost?') ||
            path.startsWith('/recognition/claim/') ||
            path === '/pilot/notifications/recipient'
        )
            return 'recipient';
        return undefined;
    };
    const router = express.Router();
    const form = express.urlencoded({ extended: false, limit: '12kb', parameterLimit: 45 });
    const reviewLinks = (nominations: Review['nominations']) =>
        nominations
            .filter((item): item is Approval => item.status === 'approved')
            .map(item => {
                const target = new URL('/claim/boost', options.origin);
                target.searchParams.set('boostUri', item.claim.boostUri);
                target.searchParams.set('challenge', item.claim.challenge);
                return `<article class="success"><h2>Nomination approved</h2><p>The badge is ready to claim.</p>
                <a href="${escape(target.href)}" target="_blank" rel="noopener noreferrer">Open recipient claim link</a></article>`;
            })
            .join('');

    router.use((req, res, next) => {
        const actor = actorForPath(req.path);
        if (!actor) return next();
        const nonce = secret();
        res.locals.reviewNonce = nonce;
        res.set({
            'Cache-Control': 'no-store',
            'Referrer-Policy': 'same-origin',
            'Content-Security-Policy': `default-src 'none'; form-action 'self'; frame-ancestors 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'`,
        });
        if (req.method === 'POST' && req.get('origin') !== options.origin.origin) {
            return res
                .status(403)
                .type('text')
                .send('Opening this action from another site is disabled.');
        }
        if (req.method === 'POST') {
            return form(req, res, error => {
                if (error) return next(error);
                const key = req.body?.key;
                if (key === undefined) {
                    if (signedIn(req, actor)) return next();
                    return res.status(403).type('text').send('Sign in first.');
                }
                if (
                    typeof key !== 'string' ||
                    !/^[A-Za-z0-9_-]{43}$/.test(key) ||
                    !timingSafeEqual(Buffer.from(key), Buffer.from(access[actor]))
                ) {
                    return res.status(403).type('text').send('The test account could not sign in.');
                }
                res.cookie(cookie(actor), session[actor], {
                    sameSite: 'lax',
                    httpOnly: true,
                    secure: options.origin.protocol === 'https:',
                    maxAge: 3_600_000,
                });
                // A fragment-only redirect reloads this page and preserves its claim parameters.
                return res.redirect(303, '#');
            });
        }
        if (signedIn(req, actor)) return next();
        return res.type('html').send(
            document(
                'Sign in to the test account',
                `
            ${actor === 'reviewer' ? readCardFragment(nonce) : ''}
            <p>${actor === 'reviewer' ? 'The organization reviewer approves the exact nomination.' : 'Only the intended recipient can claim this badge.'}</p>
            <form method="post">
                <label>Test account access code <input type="password" name="key" autocomplete="off" required></label>
                <button>Sign in as ${actor === 'reviewer' ? 'reviewer' : 'recipient'}</button>
            </form>`
            )
        );
    });
    const sendError = (res: Response) =>
        res
            .status(400)
            .type('html')
            .send(
                document(
                    'This action is unavailable',
                    '<p>Return to the pilot chat and refresh the review.</p>'
                )
            );

    router.get('/pilot/notifications/:actor', async (req, res) => {
        const { actor } = req.params;
        if (actor !== 'reviewer' && actor !== 'recipient') return sendError(res);
        const inboxDescription =
            actor === 'reviewer'
                ? '<p>Test inbox for the reviewer.</p>'
                : '<p>Test inbox for the recipient.</p>';
        const notifications = await options.readNotifications(actor);
        const entries = notifications.flatMap(notification => {
            const metadata = notification.data?.metadata;
            if (actor === 'reviewer' && notification.type === 'RECOGNITION_REVIEW_PENDING') {
                const batch = RecognitionBatchIdValidator.safeParse({
                    batchId: metadata?.recognitionBatchId,
                });
                if (batch.success)
                    return [
                        `<article><h2>Badge nominations are ready</h2>
                    <a href="/recognition/review/${encodeURIComponent(batch.data.batchId)}">Review nominations</a></article>`,
                    ];
            }
            if (actor === 'recipient' && notification.type === 'RECOGNITION_CLAIM_READY') {
                const draft = RecognitionDraftReceiptValidator.shape.draftId.safeParse(
                    metadata?.recognitionDraftId
                );
                if (draft.success)
                    return [
                        `<article><h2>Your badge is ready to claim</h2>
                    <a href="/recognition/claim/${encodeURIComponent(draft.data)}">Claim badge</a></article>`,
                    ];
            }
            return [];
        });
        return res
            .type('html')
            .send(
                document(
                    'Notifications',
                    inboxDescription + (entries.join('') || '<p>No notifications yet.</p>')
                )
            );
    });

    router.get('/recognition/review/:batchId', async (req, res) => {
        if (!RecognitionBatchIdValidator.safeParse({ batchId: req.params.batchId }).success)
            return sendError(res);
        try {
            const review = await options.reviewer.recognition.reviewBatch.query({
                batchId: req.params.batchId,
            });
            const card = cardRequest(req);
            if (req.query.cardChallenge !== undefined && !card) return sendError(res);
            const candidates = review.nominations.filter(
                item => item.status === 'pending' && (!card || card.ids.includes(item.draftId))
            );
            if (card && candidates.length !== card.ids.length) return sendError(res);
            const evidence = candidates
                .map(
                    item => `<article>
                <label><input type="${card ? 'hidden' : 'checkbox'}" name="nominee" value="${item.draftId}:${item.reviewDigest}">
                <b>${escape(item.badgeName)}</b> for ${escape(options.recipientName)}</label>
                <p>Evidence from the Friday scan</p>
                <ul>${item.evidenceRefs.map(ref => `<li>${escape(ref)}</li>`).join('')}</ul>
            </article>`
                )
                .join('');
            return res.type('html').send(
                document(
                    'Review Friday nominations',
                    `
                ${readCardFragment(res.locals.reviewNonce)}
                <p>${card ? 'Connect the selected nominations to your ChatGPT review card.' : 'Review the badge and evidence before creating the claim link.'}</p>
                ${card ? '' : reviewLinks(review.nominations)}
                ${candidates.length ? `<form method="post">${evidence}<button>${card ? 'Connect to ChatGPT' : 'Approve selected nominations'}</button></form>` : ''}`
                )
            );
        } catch {
            return sendError(res);
        }
    });

    router.post('/recognition/review/:batchId', async (req, res) => {
        const raw = Array.isArray(req.body.nominee) ? req.body.nominee : [req.body.nominee];
        const selected = raw
            .filter(item => typeof item === 'string')
            .map(item => {
                const [draftId, reviewDigest] = item.split(':');
                return { draftId, reviewDigest };
            });
        if (
            !RecognitionBatchIdValidator.safeParse({ batchId: req.params.batchId }).success ||
            !selected.length
        )
            return sendError(res);
        try {
            const card = cardRequest(req);
            if (req.query.cardChallenge !== undefined) {
                if (
                    !card ||
                    selected.length !== card.ids.length ||
                    selected.some(item => !card.ids.includes(item.draftId))
                ) {
                    return sendError(res);
                }
                await options.reviewer.recognition.authorizeCardApproval.mutate({
                    batchId: req.params.batchId,
                    challenge: card.challenge,
                    selected,
                });
                return res
                    .type('html')
                    .send(
                        document(
                            'Connected to ChatGPT',
                            '<p>Return to the ChatGPT card and choose Approve selected.</p>'
                        )
                    );
            }
            await options.reviewer.recognition.approveBatch.mutate({
                batchId: req.params.batchId,
                selected,
            });
            return res.redirect(303, '#');
        } catch {
            return sendError(res);
        }
    });

    const claimParameters = (req: Request) => {
        const { boostUri, challenge } = req.query;
        return typeof boostUri === 'string' &&
            typeof challenge === 'string' &&
            challenge.startsWith('recognition-v1.')
            ? { boostUri, challenge }
            : undefined;
    };

    router.get('/recognition/claim/:draftId', async (req, res) => {
        const draftId = RecognitionDraftReceiptValidator.shape.draftId.safeParse(
            req.params.draftId
        );
        if (!draftId.success) return sendError(res);
        try {
            const claim = await options.recipient.recognition.getMyRecognitionClaim.query({
                draftId: draftId.data,
            });
            if (!claim) return sendError(res);
            const target = new URLSearchParams({
                boostUri: claim.boostUri,
                challenge: claim.challenge,
            });
            return res.redirect(303, `/claim/boost?${target}`);
        } catch {
            return sendError(res);
        }
    });

    router.get('/claim/boost', async (req, res) => {
        const claim = claimParameters(req);
        if (!claim) return sendError(res);
        try {
            const badge = await options.recipient.storage.resolve.query({
                uri: claim.boostUri,
                challenge: claim.challenge,
            });
            return res.type('html').send(
                document(
                    'Claim your badge',
                    `
                <article><h2>${escape(typeof badge === 'object' && badge && 'name' in badge && typeof badge.name === 'string' ? badge.name : 'Recognition badge')}</h2>
                <p>Awarded to ${escape(options.recipientName)}.</p></article>
                <form method="post"><button>Claim badge</button></form>`
                )
            );
        } catch {
            return sendError(res);
        }
    });
    router.post('/claim/boost', async (req, res) => {
        const claim = claimParameters(req);
        if (!claim) return sendError(res);
        try {
            const uri = await options.recipient.boost.claimBoostWithLink.mutate(claim);
            const { name, verified } = await options.displayCredential(uri);
            if (!verified) return sendError(res);
            return res.type('html').send(
                document(
                    'Your badge is in your wallet',
                    `
                <article class="success"><h2>${escape(name)}</h2>
                <p>Claimed by ${escape(options.recipientName)}.</p><p>Signature verified</p></article>`
                )
            );
        } catch {
            return sendError(res);
        }
    });

    return { router, access };
};
