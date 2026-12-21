import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LearnCardAppEnvironment } from '../config/buildEnvironment';

type MockAnalyticsEnvironment = Pick<
    LearnCardAppEnvironment,
    'MODE' | 'DEV' | 'PROD' | 'VITE_APP_VERSION'
>;

const { mockCapacitor, mockEnvironment, mockGetResolvedTenantConfig } = vi.hoisted(() => ({
    mockCapacitor: {
        isNativePlatform: vi.fn(() => false),
        getPlatform: vi.fn(() => 'web'),
    },
    mockEnvironment: {
        MODE: 'test',
        DEV: false,
        PROD: false,
        VITE_APP_VERSION: undefined,
    } satisfies MockAnalyticsEnvironment,
    mockGetResolvedTenantConfig: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({ Capacitor: mockCapacitor }));
vi.mock('../config/tenantConfigState', () => ({
    getResolvedTenantConfig: mockGetResolvedTenantConfig,
}));
vi.mock('../config/environment', () => ({ environment: mockEnvironment }));
vi.mock('learn-card-base', () => ({
    getLogger: () =>
        (
            globalThis as typeof globalThis & { mockLearnCardBaseLogger: () => unknown }
        ).mockLearnCardBaseLogger(),
}));

import { detectAnalyticsEnvironment, getSharedEventContext, newFlowId } from './sharedContext';
import { applyPostHogHygiene, scrubUrl } from './providers/posthog';
import { normalizeScreenName } from './useScreenView';
import { createFlowLifecycle } from './flowLifecycle';
import {
    clearSignupFlow,
    getOrCreateSignupFlow,
    SIGNUP_FLOW_ID_KEY,
    SIGNUP_STARTED_AT_MS_KEY,
} from './storageKeys';

const setHostname = (hostname: string) => {
    Object.defineProperty(window, 'location', {
        value: { ...window.location, hostname },
        writable: true,
        configurable: true,
    });
};

const setWebdriver = (value: boolean) => {
    Object.defineProperty(window.navigator, 'webdriver', { value, configurable: true });
};

describe('detectAnalyticsEnvironment', () => {
    beforeEach(() => {
        mockEnvironment.MODE = 'development';
        mockEnvironment.PROD = false;
        setWebdriver(false);
        mockCapacitor.isNativePlatform.mockReturnValue(false);
        mockGetResolvedTenantConfig.mockReturnValue({
            tenantId: 'learncard',
            domain: 'learncard.app',
            devDomain: 'localhost:3000',
            observability: { sentryEnv: 'production' },
        });
    });

    it('classifies the vitest runtime itself as test', () => {
        mockEnvironment.MODE = 'test';

        expect(detectAnalyticsEnvironment()).toBe('test');
    });

    it('classifies webdriver traffic as test', () => {
        setWebdriver(true);
        expect(detectAnalyticsEnvironment()).toBe('test');
    });

    it('classifies native production builds as production even on localhost', () => {
        setHostname('localhost');
        mockCapacitor.isNativePlatform.mockReturnValue(true);
        mockEnvironment.MODE = 'production';
        mockEnvironment.PROD = true;

        expect(detectAnalyticsEnvironment()).toBe('production');
    });

    it('classifies native staging config as staging in a production-mode Vite build', () => {
        setHostname('localhost');
        mockCapacitor.isNativePlatform.mockReturnValue(true);
        mockEnvironment.MODE = 'production';
        mockEnvironment.PROD = true;
        mockGetResolvedTenantConfig.mockReturnValue({
            tenantId: 'learncard',
            domain: 'staging.learncard.ai',
            devDomain: 'localhost:3000',
            observability: { sentryEnv: 'staging' },
        });

        expect(detectAnalyticsEnvironment()).toBe('staging');
    });

    it('classifies web localhost as development', () => {
        setHostname('localhost');
        expect(detectAnalyticsEnvironment()).toBe('development');
    });

    it('classifies the tenant domain as production', () => {
        setHostname('learncard.app');
        expect(detectAnalyticsEnvironment()).toBe('production');
    });

    it('classifies a staging tenant domain as staging', () => {
        setHostname('staging.learncard.ai');
        mockEnvironment.MODE = 'production';
        mockEnvironment.PROD = true;
        mockGetResolvedTenantConfig.mockReturnValue({
            tenantId: 'learncard',
            domain: 'staging.learncard.ai',
            observability: { sentryEnv: 'staging' },
        });

        expect(detectAnalyticsEnvironment()).toBe('staging');
    });

    it('classifies netlify hosts as preview', () => {
        setHostname('deploy-preview-42--learncard.netlify.app');
        expect(detectAnalyticsEnvironment()).toBe('preview');
    });

    it('classifies staging hosts as staging', () => {
        setHostname('staging.learncard.app');
        expect(detectAnalyticsEnvironment()).toBe('staging');
    });

    it('uses the tenant stage for an unknown web hostname', () => {
        setHostname('custom.example');
        mockEnvironment.MODE = 'production';
        mockEnvironment.PROD = true;
        mockGetResolvedTenantConfig.mockReturnValue({
            tenantId: 'learncard',
            domain: 'staging.learncard.ai',
            observability: { sentryEnv: 'staging' },
        });

        expect(detectAnalyticsEnvironment()).toBe('staging');
    });

    it('uses the build mode for an unknown hostname before tenant bootstrap', () => {
        setHostname('custom.example');
        mockEnvironment.MODE = 'preview';
        mockEnvironment.PROD = true;
        mockGetResolvedTenantConfig.mockImplementation(() => {
            throw new Error('not resolved');
        });

        expect(detectAnalyticsEnvironment()).toBe('preview');
    });

    it('falls back to heuristics when tenant config is unresolved', () => {
        mockGetResolvedTenantConfig.mockImplementation(() => {
            throw new Error('not resolved');
        });
        setHostname('localhost');

        expect(detectAnalyticsEnvironment()).toBe('development');
    });

    it('builds shared context before tenant config resolves', () => {
        mockGetResolvedTenantConfig.mockImplementation(() => {
            throw new Error('not resolved');
        });
        setHostname('localhost');

        expect(getSharedEventContext()).toMatchObject({
            environment: 'development',
            tenant_id: undefined,
            platform: 'web',
        });
    });
});

describe('applyPostHogHygiene', () => {
    beforeEach(() => {
        mockEnvironment.MODE = 'development';
        mockEnvironment.PROD = false;
        setWebdriver(false);
        setHostname('learncard.app');
        mockCapacitor.isNativePlatform.mockReturnValue(false);
        mockGetResolvedTenantConfig.mockReturnValue({
            tenantId: 'learncard',
            domain: 'learncard.app',
            observability: { sentryEnv: 'production' },
        });
    });

    it('passes null through', () => {
        expect(applyPostHogHygiene(null)).toBeNull();
    });

    it('drops all events for automation traffic, including SDK-generated ones', () => {
        setWebdriver(true);
        expect(applyPostHogHygiene({ properties: { $exception_type: 'Error' } })).toBeNull();
    });

    it('stamps enforced context onto events that never passed through track()', () => {
        const result = applyPostHogHygiene({ properties: { $rageclick: true } });

        expect(result?.properties).toMatchObject({
            $rageclick: true,
            environment: 'production',
            tenant_id: 'learncard',
            platform: 'web',
        });
    });

    it('lets enforced context win property collisions', () => {
        setHostname('localhost');
        const result = applyPostHogHygiene({ properties: { environment: 'production' } });

        expect(result?.properties?.environment).toBe('development');
    });

    it('scrubs sensitive query params from URL properties', () => {
        const result = applyPostHogHygiene({
            properties: {
                $current_url:
                    'http://localhost:3000/request?vc_request_url=https%3A%2F%2Fnetwork.learncard.com%2Fapi%2Fworkflows%2Fclaim%2Fexchanges%2Fabc123',
                $referrer: 'https://learncard.app/claim?iuv=secret-token',
            },
        });

        expect(result?.properties?.$current_url).toBe('http://localhost:3000/request');
        expect(result?.properties?.$referrer).toBe('https://learncard.app/claim');
    });

    it('scrubs URL properties inside $set and $set_once person bags', () => {
        const result = applyPostHogHygiene({
            properties: {
                $set: { $initial_current_url: 'https://learncard.app/request?vc_request_url=x' },
            },
            $set_once: {
                $initial_referrer: 'https://learncard.app/request?vc_request_url=x',
            },
        });

        expect((result?.properties?.$set as Record<string, unknown>).$initial_current_url).toBe(
            'https://learncard.app/request'
        );
        expect(result?.$set_once?.$initial_referrer).toBe('https://learncard.app/request');
    });

    it('scrubs Recognition consent URLs in navigation and exception properties', () => {
        const ticket = 'a'.repeat(43);
        const consentUrl = `/recognition/connect?request=${ticket}`;
        const event = {
            event: '$exception',
            properties: {
                $current_url: `https://learncard.app/login?redirectTo=${encodeURIComponent(consentUrl)}`,
                $exception_list: [{ value: `Error opening ${consentUrl}` }],
            },
        };

        const result = applyPostHogHygiene(event);
        expect(JSON.stringify(result)).not.toContain(ticket);
        expect(result?.properties?.$current_url).toBe('https://learncard.app/login');
    });

    it('scrubs personal badge proposal fragments from navigation and embedded text', () => {
        const proposal = 'proposal-with-private-badge-details';
        const sendPath = `/recognition/send#proposal=${proposal}`;
        const event = {
            event: '$exception',
            properties: {
                $current_url: `https://learncard.app${sendPath}`,
                $exception_list: [{ value: `Error opening ${sendPath}` }],
            },
        };

        const result = applyPostHogHygiene(event);
        expect(JSON.stringify(result)).not.toContain(proposal);
        expect(result?.properties?.$current_url).toBe('https://learncard.app/recognition/send');
    });

    it('scrubs encrypted email badge links and embedded proposal request bodies', () => {
        const envelope = 'protected..iv.ciphertext.tag';
        const sendPath = `/recognition/send#emailProposal=${envelope}`;
        const event = {
            event: '$exception',
            properties: {
                $current_url: `https://learncard.app${sendPath}`,
                $exception_list: [
                    { value: `Could not open ${sendPath}` },
                    { value: JSON.stringify({ envelope }) },
                ],
            },
        };

        const result = applyPostHogHygiene(event);
        expect(JSON.stringify(result)).not.toContain(envelope);
        expect(result?.properties?.$current_url).toBe('https://learncard.app/recognition/send');
    });
});

describe('scrubUrl', () => {
    it.each([
        [
            'https://learncard.app/request?vc_request_url=https%3A%2F%2Fexample.com%2Fexchanges%2Fabc',
            'https://learncard.app/request',
        ],
        ['https://learncard.app/claim#access_token=secret', 'https://learncard.app/claim'],
        [
            'https://learncard.app/wallet?utm_source=email&utm_campaign=launch&iuv=secret',
            'https://learncard.app/wallet?utm_source=email&utm_campaign=launch',
        ],
        ['https://learncard.app/wallet', 'https://learncard.app/wallet'],
    ])('scrubs %s to %s', (input, expected) => {
        expect(scrubUrl(input)).toBe(expected);
    });

    it('passes non-URL values through unchanged', () => {
        expect(scrubUrl('not a url')).toBe('not a url');
        expect(scrubUrl(undefined)).toBeUndefined();
        expect(scrubUrl(42)).toBe(42);
        expect(scrubUrl('')).toBe('');
    });
});

describe('normalizeScreenName', () => {
    it.each([
        ['/', '/'],
        ['/wallet', '/wallet'],
        ['/socialBadges', '/socialBadges'],
        ['/claim-from-dashboard', '/claim-from-dashboard'],
        ['/credential/urn%3Auuid%3A1234', '/credential/:id'],
        ['/profile/user-123', '/profile/:id'],
        ['/connect/alice', '/connect/:profileId'],
        ['/connect/alice-smith', '/connect/:profileId'],
        ['/boost/did:web:example.com', '/boost/:id'],
        ['/pathways/42/detail', '/pathways/:id/detail'],
    ])('normalizes %s to %s', (input, expected) => {
        expect(normalizeScreenName(input)).toBe(expected);
    });
});

describe('createFlowLifecycle', () => {
    it('allows exactly one terminal event per flow', () => {
        const flow = createFlowLifecycle();

        expect(flow.hasTerminated()).toBe(false);
        expect(flow.terminate()).toBe(true);
        expect(flow.terminate()).toBe(false);
        expect(flow.hasTerminated()).toBe(true);
    });

    it('preserves an externally supplied flow id', () => {
        const flow = createFlowLifecycle('external-id');
        expect(flow.id).toBe('external-id');
    });

    it('generates unique ids by default', () => {
        expect(createFlowLifecycle().id).not.toBe(createFlowLifecycle().id);
        expect(newFlowId()).not.toBe(newFlowId());
    });

    it('reports non-negative durations', () => {
        expect(createFlowLifecycle().durationMs()).toBeGreaterThanOrEqual(0);
    });
});

describe('signup flow storage', () => {
    beforeEach(() => {
        clearSignupFlow();
    });

    afterEach(() => {
        clearSignupFlow();
    });

    it('reuses the login flow until it reaches a terminal event', () => {
        localStorage.setItem(SIGNUP_FLOW_ID_KEY, 'login-flow');
        localStorage.setItem(SIGNUP_STARTED_AT_MS_KEY, '100');

        expect(
            getOrCreateSignupFlow(
                localStorage,
                () => 'unused',
                () => 200
            )
        ).toEqual({
            flowId: 'login-flow',
            startedAtMs: 100,
            isNew: false,
        });
    });

    it('creates a fresh flow for a retry after the terminal flow is cleared', () => {
        localStorage.setItem(SIGNUP_FLOW_ID_KEY, 'failed-flow');
        localStorage.setItem(SIGNUP_STARTED_AT_MS_KEY, '100');
        clearSignupFlow();

        expect(
            getOrCreateSignupFlow(
                localStorage,
                () => 'retry-flow',
                () => 200
            )
        ).toEqual({
            flowId: 'retry-flow',
            startedAtMs: 200,
            isNew: true,
        });
        expect(localStorage.getItem(SIGNUP_FLOW_ID_KEY)).toBe('retry-flow');
        expect(localStorage.getItem(SIGNUP_STARTED_AT_MS_KEY)).toBe('200');
    });
});

describe('getSharedEventContext', () => {
    it('survives unresolved tenant config', () => {
        mockGetResolvedTenantConfig.mockImplementation(() => {
            throw new Error('not resolved');
        });

        const context = getSharedEventContext();

        expect(context.tenant_id).toBeUndefined();
        expect(context.environment).toBeDefined();
        expect(context.platform).toBe('web');
    });
});
