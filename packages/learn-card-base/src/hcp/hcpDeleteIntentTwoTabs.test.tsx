// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../stores/walletStore', () => ({
    switchedProfileStore: {
        get: { switchedDid: () => undefined },
        use: { switchedDid: () => undefined },
    },
    walletStore: { use: { wallet: () => ({ id: { did: () => 'did:key:zProfile' } }) } },
}));

const DID = 'did:key:zProfile';
const RECORD_URI = 'lc:cred:1';
const STORAGE_KEY = 'learn-card-pending-hcp-forget';

/** Loads a fresh copy of the HCP modules: a separate tab with its own in-memory state. */
const openTab = async () => {
    vi.resetModules();
    const forget = await import('./forgetHcpCredentials');
    const store = await import('./pendingHcpForgetStore');
    return { ...forget, ...store };
};

type Tab = Awaited<ReturnType<typeof openTab>>;

/** One remote wallet both tabs talk to. */
const remote = { records: new Set<string>([RECORD_URI]) };

type ForgetMock = (input: { uris: string[] }) => Promise<unknown>;

const walletFor = (forget: ForgetMock) => ({
    id: { did: () => DID },
    invoke: { getHcpClient: async () => ({ credentials: { forget: { mutate: forget } } }) },
    index: {
        LearnCloud: {
            get: vi.fn(async (query?: { uri?: string }) =>
                query?.uri && remote.records.has(query.uri) ? [{ uri: query.uri }] : []
            ),
        },
    },
});

const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')[DID];

/** Tab B's retry tick: reconcile saved intents, then send confirmed withdrawals. */
const tabBRetry = (tabB: Tab, forget: ForgetMock) =>
    tabB.flushPendingHcpForget(walletFor(forget), DID);

beforeEach(() => {
    localStorage.clear();
    remote.records = new Set([RECORD_URI]);
});

describe('withdrawal intent shared by two tabs', () => {
    it("still withdraws when tab A finishes its delete after tab B reconciled A's intent", async () => {
        const tabA = await openTab();
        const tabB = await openTab();
        const forget = vi.fn<ForgetMock>().mockResolvedValue({ withdrawn: [] });

        // Tab A saves the intent and starts the remote delete, which hasn't returned yet.
        const intentA = tabA.beginHcpDeleteIntent(walletFor(forget), RECORD_URI, [RECORD_URI]);
        expect(stored()?.intents).toHaveLength(1);

        // Tab B's retry runs while A waits. The credential is still in the wallet.
        await tabBRetry(tabB, forget);
        expect(forget).not.toHaveBeenCalled();
        expect(stored()?.intents).toHaveLength(1);

        // A's remote delete commits and A settles it.
        remote.records.delete(RECORD_URI);
        await intentA.settle('deleted');
        await tabA.flushPendingHcpForget(walletFor(forget), DID);

        expect(forget).toHaveBeenCalledWith({ uris: [RECORD_URI] });
        expect(stored()).toBeUndefined();
    });

    it('recreates the withdrawal when a confirmed delete finds its queue entry removed', async () => {
        const tabA = await openTab();
        const forget = vi.fn<ForgetMock>().mockResolvedValue({ withdrawn: [] });
        const intentA = tabA.beginHcpDeleteIntent(walletFor(forget), RECORD_URI, [RECORD_URI]);

        // Another tab removed the whole queue entry (older behavior, or manual clearing).
        localStorage.setItem(STORAGE_KEY, '{}');

        remote.records.delete(RECORD_URI);
        await intentA.settle('deleted');
        await tabA.flushPendingHcpForget(walletFor(forget), DID);
        expect(forget).toHaveBeenCalledWith({ uris: [RECORD_URI] });
    });

    it('resumes on restart when tab A is interrupted after tab B reconciled, if the delete committed', async () => {
        const tabA = await openTab();
        const tabB = await openTab();
        const forget = vi.fn<ForgetMock>().mockResolvedValue({ withdrawn: [] });

        tabA.beginHcpDeleteIntent(walletFor(forget), RECORD_URI, [RECORD_URI]);
        await tabBRetry(tabB, forget);
        // The remote delete commits, then tab A closes before settling.
        remote.records.delete(RECORD_URI);

        const restarted = await openTab();
        await tabBRetry(restarted, forget);
        expect(forget).toHaveBeenCalledWith({ uris: [RECORD_URI] });
        expect(stored()).toBeUndefined();
    });

    it("doesn't withdraw a live credential on restart when tab A is interrupted after tab B reconciled", async () => {
        const tabA = await openTab();
        const tabB = await openTab();
        const forget = vi.fn<ForgetMock>().mockResolvedValue({ withdrawn: [] });

        tabA.beginHcpDeleteIntent(walletFor(forget), RECORD_URI, [RECORD_URI]);
        await tabBRetry(tabB, forget);
        // Tab A closes before its delete reached the server: the credential is still there.

        const restarted = await openTab();
        await tabBRetry(restarted, forget);
        await tabBRetry(restarted, forget);
        expect(forget).not.toHaveBeenCalled();
        expect(stored()?.intents).toHaveLength(1);
        expect(stored()?.uris).toEqual([]);
    });

    it('the owning tab drops its own intent when the server rejected its delete', async () => {
        const tabA = await openTab();
        const forget = vi.fn<ForgetMock>().mockResolvedValue({ withdrawn: [] });
        const intentA = tabA.beginHcpDeleteIntent(walletFor(forget), RECORD_URI, [RECORD_URI]);

        await intentA.settle('rejected');
        expect(stored()).toBeUndefined();
        await tabBRetry(tabA, forget);
        expect(forget).not.toHaveBeenCalled();
    });

    it("keeps the intent when tab A's delete ends unknown and the first read still sees the record, then withdraws once the server commits", async () => {
        const tabA = await openTab();
        const tabB = await openTab();
        const forget = vi.fn<ForgetMock>().mockResolvedValue({ withdrawn: [] });
        const intentA = tabA.beginHcpDeleteIntent(walletFor(forget), RECORD_URI, [RECORD_URI]);

        // A's request timed out; the server is still processing it. A reads the record, and
        // so does B's retry.
        await intentA.settle('unknown');
        await tabBRetry(tabB, forget);
        expect(forget).not.toHaveBeenCalled();
        expect(stored()?.intents).toHaveLength(1);

        // The server commits, and a later retry in any tab withdraws.
        remote.records.delete(RECORD_URI);
        await tabBRetry(tabB, forget);
        expect(forget).toHaveBeenCalledWith({ uris: [RECORD_URI] });
        expect(stored()).toBeUndefined();
    });

    it('drops the intent without a read when the request was never sent', async () => {
        const tabA = await openTab();
        const forget = vi.fn<ForgetMock>().mockResolvedValue({ withdrawn: [] });
        const intentA = tabA.beginHcpDeleteIntent(walletFor(forget), RECORD_URI, [RECORD_URI]);

        await intentA.settle('not-sent');
        expect(stored()).toBeUndefined();
    });

    it.each([
        [{ data: { httpStatus: 401 } }, 'rejected'],
        [{ data: { httpStatus: 403 } }, 'rejected'],
        [{ data: { httpStatus: 400 } }, 'rejected'],
        [{ data: { httpStatus: 408 } }, 'unknown'],
        [{ data: { httpStatus: 499 } }, 'unknown'],
        [{ data: { httpStatus: 500 } }, 'unknown'],
        [{ data: { httpStatus: 504 } }, 'unknown'],
        [{ data: undefined, cause: new TypeError('fetch failed') }, 'unknown'],
        [new Error('plain'), 'unknown'],
        [undefined, 'unknown'],
        [null, 'unknown'],
        ['boom', 'unknown'],
    ])('classifies %j as %s', async (error, expected) => {
        const tab = await openTab();
        expect(tab.classifyHcpDeleteError(error)).toBe(expected);
    });
});
