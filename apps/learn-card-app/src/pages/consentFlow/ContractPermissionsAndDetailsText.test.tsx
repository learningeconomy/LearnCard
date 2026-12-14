import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { ConsentFlowContract, ConsentFlowContractDetails } from '@learncard/types';

vi.mock('../../paraglide/messages.js', async () => {
    const catalog = (await import('../../../public/locales/en/translation.json')).default;
    const messages: Record<string, (params?: Record<string, string>) => string> = {};
    const flatten = (value: object, prefix = '') => {
        for (const [key, child] of Object.entries(value)) {
            const name = prefix ? `${prefix}.${key}` : key;
            if (typeof child === 'string')
                messages[name] = params =>
                    child.replace(/{{(\w+)}}/g, (_, name: string) => params?.[name] ?? '');
            else if (child && typeof child === 'object') flatten(child, name);
        }
    };
    flatten(catalog);
    return messages;
});
vi.mock('../../paraglide/runtime.js', () => ({ getLocale: () => 'en' }));
vi.mock('../../i18n/TransP', () => ({ default: () => null }));
vi.mock('../../i18n/contractPersonalField', () => ({
    localizeContractPersonalField: (field: string) => field,
}));
vi.mock('../../helpers/externalLinkHelpers', () => ({ openExternalLink: vi.fn() }));
vi.mock('../../theme/hooks/useTheme', () => ({ default: () => ({ colors: {} }) }));
vi.mock('learn-card-base/config/TenantConfigProvider', () => ({
    useBrandingConfig: () => ({ name: 'LearnCard' }),
}));
vi.mock('learn-card-base', () => ({}));

import ContractPermissionsAndDetailsText from './ContractPermissionsAndDetailsText';

const NOT_REQUESTING = /is not requesting to read or write anything/;

const detailsFor = (hcp?: Partial<NonNullable<ConsentFlowContract['hcp']>>) =>
    ({
        uri: 'lc:network:brain.test/trpc:contract:hcp-oauth-abc',
        name: 'Claude Code',
        contract: {
            read: { credentials: { categories: {} }, personal: {} },
            write: { credentials: { categories: {} }, personal: {} },
            ...(hcp
                ? {
                      hcp: {
                          agents: ['did:web:client.example'],
                          categories: [],
                          actions: ['read'],
                          purposes: [{ code: 'https://purpose.example/x', description: 'Use it' }],
                          duration: '4h',
                          ...hcp,
                      },
                  }
                : {}),
        },
    }) as unknown as ConsentFlowContractDetails;

describe('ContractPermissionsAndDetailsText HCP access (LC-2461)', () => {
    afterEach(cleanup);

    it('describes the HCP categories of a health-only contract and never says it asks for nothing', () => {
        const { container } = render(
            <ContractPermissionsAndDetailsText
                contractDetails={detailsFor({ categories: ['health_context'] })}
            />
        );
        const text = container.textContent ?? '';
        expect(text).not.toMatch(NOT_REQUESTING);
        expect(text).toContain('is requesting access to');
        expect(text).toContain('view your Health info');
    });

    it('lists every HCP category the contract offers', () => {
        const { container } = render(
            <ContractPermissionsAndDetailsText
                contractDetails={detailsFor({
                    categories: ['general_preferences', 'health_context'],
                })}
            />
        );
        expect(container.textContent).toContain('view your Preferences and Health info');
    });

    it('says a write-only contract suggests additions, and does not say it views the category', () => {
        const { container } = render(
            <ContractPermissionsAndDetailsText
                contractDetails={detailsFor({ categories: ['health_context'], actions: ['write'] })}
            />
        );
        const text = container.textContent ?? '';
        expect(text).toContain('suggest additions to your Health info');
        expect(text).not.toContain('view your');
    });

    it('names each category with the actions it is offered', () => {
        const { container } = render(
            <ContractPermissionsAndDetailsText
                contractDetails={detailsFor({
                    categories: ['general_preferences', 'health_context'],
                    actions: ['read', 'write'],
                    categoryActions: { general_preferences: ['write'], health_context: ['read'] },
                })}
            />
        );
        const text = container.textContent ?? '';
        expect(text).toContain('view your Health info');
        expect(text).toContain('suggest additions to your Preferences info');
    });

    it('still says it asks for nothing when the contract has no credential, personal or HCP access', () => {
        const { container } = render(
            <ContractPermissionsAndDetailsText contractDetails={detailsFor()} />
        );
        expect(container.textContent).toMatch(NOT_REQUESTING);
    });
});
