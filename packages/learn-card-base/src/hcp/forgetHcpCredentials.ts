/** LC-2419 helpers with no React, for the credential delete flow. */
import type { LCNClient } from '@learncard/network-brain-client';

type HcpClient = LCNClient['hcp']['v1'];

/** Splits `items` into runs of at most `size`. */
export const chunk = <T>(items: readonly T[], size: number): T[][] =>
    Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
        items.slice(i * size, i * size + size)
    );

/**
 * The holder deleted credentials from their wallet: withdraw entries drawn from them.
 * Best effort; deleting a credential never waits on or fails because of HCP.
 */
export const forgetHcpCredentials = async (
    wallet: { invoke?: { getHcpClient?: () => Promise<HcpClient> } } | undefined,
    uris: readonly (string | undefined)[]
): Promise<void> => {
    const unique = [...new Set(uris.filter((uri): uri is string => Boolean(uri)))];
    const invoke = wallet?.invoke;
    if (unique.length === 0 || !invoke?.getHcpClient) return;
    try {
        const hcp = await invoke.getHcpClient();
        for (const batch of chunk(unique, 100))
            await hcp.credentials.forget.mutate({ uris: batch });
    } catch {
        // No HCP on this brain, or offline: the entry stays until the person removes it.
    }
};
