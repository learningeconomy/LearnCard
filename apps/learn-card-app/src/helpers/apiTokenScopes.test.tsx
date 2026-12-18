import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CreateAPITokenModal from '../pages/adminToolsPage/api-tokens/CreateAPITokenModal';
import { ApiTokensTab } from '../pages/appStoreDeveloper/dashboards/tabs/ApiTokensTab';
import * as m from '../paraglide/messages.js';
import { API_TOKEN_SCOPES, isValidApiTokenScopes } from './apiTokenScopes';

const state = vi.hoisted(() => ({
    addAuthGrant: vi.fn(),
    refresh: vi.fn(),
    toast: vi.fn(),
    close: vi.fn(),
}));
vi.mock('learn-card-base', () => ({
    getLogger: () => ({ error: vi.fn() }),
    useWallet: () => ({
        initWallet: async () => ({ invoke: { addAuthGrant: state.addAuthGrant } }),
    }),
    useModal: () => ({
        closeModal: state.close,
        newModal: (node: React.ReactNode) => render(node),
    }),
    useSigningAuthority: () => ({ getRegisteredSigningAuthority: vi.fn() }),
    useConfirmation: () => vi.fn().mockResolvedValue(false),
    ModalTypes: { Cancel: 'cancel' },
}));
vi.mock('learn-card-base/hooks/useToast', () => ({
    useToast: () => ({ presentToast: state.toast }),
    ToastTypeEnum: { Error: 'error' },
}));
vi.mock('learn-card-base/ui/list', () => ({
    AppItem: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
        <button onClick={onClick}>{children}</button>
    ),
    AppLabel: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
    AppList: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('learn-card-base/ui/datetime/AppDatetime', () => ({ default: () => null }));
vi.mock('../theme/hooks/useTheme', () => ({ useTheme: () => ({ colors: { defaults: {} } }) }));

let portal: HTMLDivElement;
beforeEach(() => {
    vi.clearAllMocks();
    state.addAuthGrant.mockReset().mockResolvedValue('synthetic-grant');
    portal = document.createElement('div');
    portal.id = 'section-cancel-portal';
    document.body.append(portal);
});
afterEach(() => {
    cleanup();
    portal.remove();
});

describe('Admin Tools API token creation', () => {
    const open = () => {
        render(<CreateAPITokenModal onUpdate={state.refresh} />);
        fireEvent.change(screen.getByPlaceholderText('Name*'), {
            target: { value: 'Synthetic admin token' },
        });
        fireEvent.click(screen.getByText(/Scope\*:/));
    };
    it.each([
        ['Full Access', '*:*'],
        ['Read Only', '*:read'],
        ['No Access', ''],
        ['Profile Management', 'profiles:* profileManagers:*'],
        ['Credential Management', 'credentials:* presentations:* boosts:*'],
        ['Contracts', 'contracts:*'],
        ['Referral Integration', 'contracts:read contracts:write contracts-data:read'],
        ['Contract Data (Read)', 'contracts-data:read'],
        ['DID Metadata', 'didMetadata:*'],
        ['AuthGrants', 'authGrants:*'],
    ])('creates the exact canonical %s grant', async (name, scope) => {
        open();
        fireEvent.click(screen.getByRole('button', { name }));
        fireEvent.click(screen.getByRole('button', { name: 'Create' }));
        await waitFor(() => expect(state.refresh).toHaveBeenCalledOnce());
        expect(state.addAuthGrant).toHaveBeenCalledExactlyOnceWith({
            name: 'Synthetic admin token',
            description: '',
            scope,
        });
    });
    it.each([
        ['  contracts:read   contracts-data:read  ', 'contracts:read contracts-data:read'],
        ['shareLinks:read', 'shareLinks:read'],
        ['shareLinks:write', 'shareLinks:write'],
        ['hcp:read', 'hcp:read'],
        ['hcp:write', 'hcp:write'],
    ])('accepts custom scopes %s without adding permissions', async (input, expected) => {
        open();
        fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
        fireEvent.change(screen.getByPlaceholderText('Custom Scope'), {
            target: { value: input },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Create' }));
        await waitFor(() => expect(state.refresh).toHaveBeenCalledOnce());
        expect(state.addAuthGrant).toHaveBeenCalledExactlyOnceWith({
            name: 'Synthetic admin token',
            description: '',
            scope: expected,
        });
    });
    it.each(['profile:read', 'contracts:read contracts-data:invalid', 'contracts:read:extra'])(
        'rejects invalid custom scopes %s',
        async scope => {
            open();
            fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
            fireEvent.change(screen.getByPlaceholderText('Custom Scope'), {
                target: { value: scope },
            });
            fireEvent.click(screen.getByRole('button', { name: 'Create' }));
            await screen.findByText(/Use valid resource:action/);
            expect(state.addAuthGrant).not.toHaveBeenCalled();
            expect(state.refresh).not.toHaveBeenCalled();
            expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled();
            expect(screen.queryByRole('button', { name: 'Creating...' })).not.toBeInTheDocument();
        }
    );
    it('retains the form and shows the existing friendly creation error', async () => {
        state.addAuthGrant.mockRejectedValueOnce(new Error('synthetic error'));
        open();
        fireEvent.click(screen.getByRole('button', { name: 'Full Access' }));
        fireEvent.click(screen.getByRole('button', { name: 'Create' }));
        await screen.findByText('Something went wrong creating the API Token.');
        expect(state.refresh).not.toHaveBeenCalled();
        expect(screen.getByPlaceholderText('Name*')).toHaveValue('Synthetic admin token');
    });
});

describe('Developer Portal API token creation', () => {
    const open = () => {
        render(<ApiTokensTab authGrants={[]} onRefresh={state.refresh} />);
        fireEvent.click(screen.getByRole('button', { name: 'Create Token' }));
        fireEvent.change(screen.getByPlaceholderText('e.g., Production Server'), {
            target: { value: ' Synthetic portal token ' },
        });
    };
    const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Create Token' }));
    it.each([
        '*:*',
        'credentials:* presentations:*',
        'contracts:read contracts:write contracts-data:read',
        'contracts-data:read',
    ])('creates the exact canonical grant %s', async scope => {
        open();
        fireEvent.change(screen.getByRole('combobox'), { target: { value: scope } });
        submit();
        await waitFor(() => expect(state.refresh).toHaveBeenCalledOnce());
        expect(state.addAuthGrant).toHaveBeenCalledExactlyOnceWith({
            name: 'Synthetic portal token',
            description: m['developerPortal.dashboards.tabs.apiTokens.tokenCreatedFrom'](),
            scope,
        });
    });
    it.each([
        [' contracts:read  contracts-data:read ', 'contracts:read contracts-data:read'],
        ['shareLinks:read', 'shareLinks:read'],
        ['shareLinks:write', 'shareLinks:write'],
        ['hcp:read', 'hcp:read'],
        ['hcp:write', 'hcp:write'],
    ])('supports custom scopes %s with no automatic write scope', async (input, expected) => {
        open();
        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'custom' } });
        fireEvent.change(screen.getByLabelText('Custom scopes'), {
            target: { value: input },
        });
        submit();
        await waitFor(() => expect(state.refresh).toHaveBeenCalledOnce());
        expect(state.addAuthGrant).toHaveBeenCalledExactlyOnceWith({
            name: 'Synthetic portal token',
            description: m['developerPortal.dashboards.tabs.apiTokens.tokenCreatedFrom'](),
            scope: expected,
        });
    });
    it('rejects an invalid custom scope without creating a grant', async () => {
        open();
        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'custom' } });
        fireEvent.change(screen.getByLabelText('Custom scopes'), {
            target: { value: 'contracts:read profile:write' },
        });
        submit();
        await waitFor(() =>
            expect(state.toast).toHaveBeenCalledWith(
                m['apiTokenScopes.invalid'](),
                expect.objectContaining({ type: 'error' })
            )
        );
        expect(state.addAuthGrant).not.toHaveBeenCalled();
        expect(state.refresh).not.toHaveBeenCalled();
    });
    it('keeps the form retryable after a grant creation error', async () => {
        state.addAuthGrant.mockRejectedValueOnce(new Error('synthetic error'));
        open();
        submit();
        await waitFor(() =>
            expect(state.toast).toHaveBeenCalledWith(
                'Failed to create token',
                expect.objectContaining({ type: 'error' })
            )
        );
        expect(state.refresh).not.toHaveBeenCalled();
        expect(screen.getByPlaceholderText('e.g., Production Server')).toHaveValue(
            ' Synthetic portal token '
        );
    });
});

describe('canonical API scope validation', () => {
    it.each([
        'autoboosts:write',
        'readableDelivery:write',
        'contracts-data:decrypt',
        'app-store:admin',
        'campaigns:admin',
        '*:decrypt',
        '*:admin',
    ])('accepts the supported backend scope %s', scope => {
        expect(isValidApiTokenScopes(scope)).toBe(true);
    });
    it('does not allow special actions on unrelated resources', () => {
        expect(isValidApiTokenScopes('contracts:decrypt')).toBe(false);
        expect(isValidApiTokenScopes('profiles:admin')).toBe(false);
    });
    it('accepts the approved referrer preset and readable-delivery permission', () => {
        expect(isValidApiTokenScopes(API_TOKEN_SCOPES.referrer)).toBe(true);
        expect(
            isValidApiTokenScopes('contracts-data:read contracts-data:decrypt integrations:read')
        ).toBe(true);
    });
});
