/**
 * QR Login Client
 *
 * High-level orchestrator for cross-device login via QR code or short code.
 * Coordinates between the relay API and the X-Wing / X25519 crypto layer.
 *
 * Two roles:
 *   - **Requester** (Device B, new device): creates session, renders QR, polls
 *   - **Approver** (Device A, logged-in device): reads QR/code, verifies commitment,
 *     encrypts share, approves
 */

import {
    generateEphemeralKeypair,
    encryptShareForTransfer,
    decryptShareFromTransfer,
    verifyQrXWingPublicKeyCommitment,
} from './qr-crypto';

import type { EphemeralKeypair, EncryptedSharePayload, EncryptShareOptions } from './qr-crypto';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface QrLoginSession {
    sessionId: string;
    shortCode: string;
    expiresInSeconds: number;
}

export interface QrLoginSessionInfo {
    sessionId: string;
    publicKey: string;

    /** Optional base64-encoded 1,216-byte X-Wing public key (Phase B requesters) */
    xwingPublicKey?: string;

    status: 'pending' | 'approved';
    encryptedPayload?: string;
    approverDid?: string;
}

export interface QrLoginClientConfig {
    serverUrl: string;

    /**
     * Phase B write gate (default `false`): when `true`, requester generates an
     * ephemeral X-Wing keypair alongside X25519, uploads the X-Wing public key
     * to the relay, and embeds its compact SHA-256 commitment in `QrPayload`.
     */
    enableXWing?: boolean;
}

export interface QrPayload {
    /** Session ID for the relay */
    sessionId: string;

    /** Base64-encoded ephemeral X25519 public key (legacy compatibility) */
    publicKey: string;

    /**
     * Base64url-encoded SHA-256 commitment to the requester's 1,216-byte X-Wing
     * public key. Kept compact (~43 chars) so the QR code stays easily scannable;
     * approvers verify the relay-fetched key against this commitment before
     * encapsulating.
     */
    xwingPublicKeySha256?: string;

    /** Server URL for the relay */
    serverUrl: string;
}

/** Result of polling — either still waiting or the device share is ready */
export type PollResult =
    | { status: 'pending' }
    | {
          status: 'approved';
          deviceShare: string;
          approverDid: string;
          accountHint?: string;
          shareVersion?: number;
      };

// ---------------------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------------------

const buildHeaders = (): Record<string, string> => ({ 'Content-Type': 'application/json' });

// ---------------------------------------------------------------------------
// Requester (Device B — the new device)
// ---------------------------------------------------------------------------

/**
 * Create a QR login session and generate the ephemeral keypair.
 *
 * Returns everything Device B needs to display a QR and start polling.
 * The ephemeral private key(s) stay in memory — never serialized.
 */
export const createQrLoginSession = async (
    config: QrLoginClientConfig
): Promise<{
    session: QrLoginSession;
    ephemeralKeypair: EphemeralKeypair;
    qrPayload: QrPayload;
}> => {
    const ephemeralKeypair = await generateEphemeralKeypair({
        enableXWing: config.enableXWing === true,
    });

    const response = await fetch(`${config.serverUrl}/qr-login/session`, {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({
            publicKey: ephemeralKeypair.publicKey,
            ...(ephemeralKeypair.xwingPublicKey
                ? { xwingPublicKey: ephemeralKeypair.xwingPublicKey }
                : {}),
        }),
    });

    if (!response.ok) {
        throw new Error(`Failed to create QR login session: ${response.statusText}`);
    }

    const session: QrLoginSession = await response.json();

    const qrPayload: QrPayload = {
        sessionId: session.sessionId,
        publicKey: ephemeralKeypair.publicKey,
        ...(ephemeralKeypair.xwingPublicKeySha256
            ? { xwingPublicKeySha256: ephemeralKeypair.xwingPublicKeySha256 }
            : {}),
        serverUrl: config.serverUrl,
    };

    return { session, ephemeralKeypair, qrPayload };
};

/**
 * Poll a QR login session for approval.
 *
 * When Device A approves, this returns the decrypted device share.
 * Pass the full `EphemeralKeypair` to support both X-Wing v2 and legacy v1
 * approvals (passing a bare X25519 `CryptoKey` still works for legacy v1).
 */
export const pollQrLoginSession = async (
    config: QrLoginClientConfig,
    sessionId: string,
    ephemeralKey: CryptoKey | EphemeralKeypair
): Promise<PollResult> => {
    const response = await fetch(`${config.serverUrl}/qr-login/session/${sessionId}`, {
        method: 'GET',
        headers: buildHeaders(),
    });

    if (!response.ok) {
        throw new Error(`Failed to poll QR login session: ${response.statusText}`);
    }

    const info: QrLoginSessionInfo = await response.json();

    if (info.status === 'pending') return { status: 'pending' };

    if (!info.encryptedPayload || !info.approverDid) {
        throw new Error('Session approved but missing payload');
    }

    const payload: EncryptedSharePayload = JSON.parse(info.encryptedPayload);

    const plaintext = await decryptShareFromTransfer(payload, ephemeralKey);

    const parsed = JSON.parse(plaintext) as { d: string; h?: string; v?: number };

    return {
        status: 'approved',
        deviceShare: parsed.d,
        approverDid: info.approverDid,
        accountHint: parsed.h,
        shareVersion: parsed.v,
    };
};

/**
 * Convenience: poll in a loop until approved or timeout.
 */
export const pollUntilApproved = async (
    config: QrLoginClientConfig,
    sessionId: string,
    ephemeralKey: CryptoKey | EphemeralKeypair,
    options?: {
        intervalMs?: number;
        timeoutMs?: number;
        onPoll?: (attempt: number) => void;
        signal?: AbortSignal;
    }
): Promise<{
    deviceShare: string;
    approverDid: string;
    accountHint?: string;
    shareVersion?: number;
}> => {
    const intervalMs = options?.intervalMs ?? 2000;
    const timeoutMs = options?.timeoutMs ?? 120_000;

    const deadline = Date.now() + timeoutMs;
    let attempt = 0;

    while (Date.now() < deadline) {
        if (options?.signal?.aborted) throw new Error('QR login polling aborted');

        attempt++;
        options?.onPoll?.(attempt);

        const result = await pollQrLoginSession(config, sessionId, ephemeralKey);

        if (result.status === 'approved') {
            return {
                deviceShare: result.deviceShare,
                approverDid: result.approverDid,
                accountHint: result.accountHint,
                shareVersion: result.shareVersion,
            };
        }

        // Wait before next poll
        await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, intervalMs);

            if (options?.signal) {
                options.signal.addEventListener(
                    'abort',
                    () => {
                        clearTimeout(timer);
                        reject(new Error('QR login polling aborted'));
                    },
                    { once: true }
                );
            }
        });
    }

    throw new Error('QR login session timed out');
};

// ---------------------------------------------------------------------------
// Approver (Device A — the logged-in device)
// ---------------------------------------------------------------------------

/**
 * Fetch a QR login session's public key(s) (for Device A to encrypt against).
 *
 * When `options.expectedXWingPublicKeySha256` is supplied from a scanned QR
 * code, verifies immediately that the relay returned a matching X-Wing public
 * key before Device A prompts the user to approve.
 */
export const getQrLoginSessionInfo = async (
    config: QrLoginClientConfig,
    lookup: string,
    options?: { expectedXWingPublicKeySha256?: string }
): Promise<QrLoginSessionInfo> => {
    const response = await fetch(`${config.serverUrl}/qr-login/session/${lookup}`, {
        method: 'GET',
        headers: buildHeaders(),
    });

    if (!response.ok) throw new Error('Session not found or expired');

    const info: QrLoginSessionInfo = await response.json();

    if (options?.expectedXWingPublicKeySha256) {
        if (!info.xwingPublicKey) {
            throw new Error(
                'QR login X-Wing public key missing from session despite QR commitment'
            );
        }

        const verified = await verifyQrXWingPublicKeyCommitment(
            info.xwingPublicKey,
            options.expectedXWingPublicKeySha256
        );

        if (!verified) {
            throw new Error('QR login X-Wing public key commitment mismatch');
        }
    }

    return info;
};

/**
 * Approve a QR login session by encrypting and pushing the device share.
 *
 * Called by Device A (the logged-in device). Always prefers X-Wing v2 when
 * `encryptionOptions.recipientXWingPublicKey` is provided (and enforces the QR
 * SHA-256 commitment when `encryptionOptions.expectedXWingPublicKeySha256` is
 * set).
 */
export const approveQrLoginSession = async (
    config: QrLoginClientConfig,
    sessionId: string,
    deviceShare: string,
    approverDid: string,
    recipientPublicKey: string,
    accountHint?: string,
    shareVersion?: number,
    encryptionOptions?: EncryptShareOptions
): Promise<void> => {
    // Wrap the device share + account hint + version in a JSON envelope
    const plaintext = JSON.stringify({ d: deviceShare, h: accountHint, v: shareVersion });

    // Encrypt with X-Wing v2 when present (verified against QR commitment), else legacy X25519
    const encryptedPayload = await encryptShareForTransfer(
        plaintext,
        recipientPublicKey,
        encryptionOptions
    );

    const response = await fetch(`${config.serverUrl}/qr-login/session/${sessionId}/approve`, {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({
            sessionId,
            encryptedPayload: JSON.stringify(encryptedPayload),
            approverDid,
        }),
    });

    if (!response.ok) {
        throw new Error(`Failed to approve QR login session: ${response.statusText}`);
    }
};

// ---------------------------------------------------------------------------
// Push notification helper
// ---------------------------------------------------------------------------

export interface NotifyDevicesResult {
    sent: boolean;
    deviceCount: number;
}

/**
 * Send a push notification to the authenticated user's other devices,
 * prompting them to open the approver flow for the given QR session.
 *
 * Called by Device B (in needs_recovery) after creating a session.
 * Requires the user's Firebase (or other auth provider) token.
 *
 * This is fire-and-forget — failure does not block the QR login flow.
 */
export const notifyDevicesForQrSession = async (
    config: QrLoginClientConfig,
    sessionId: string,
    shortCode: string,
    authToken: string,
    providerType: string = 'firebase'
): Promise<NotifyDevicesResult> => {
    try {
        const response = await fetch(`${config.serverUrl}/qr-login/notify`, {
            method: 'POST',
            headers: buildHeaders(),
            body: JSON.stringify({
                authToken,
                providerType,
                sessionId,
                shortCode,
            }),
        });

        if (!response.ok) return { sent: false, deviceCount: 0 };

        return (await response.json()) as NotifyDevicesResult;
    } catch {
        return { sent: false, deviceCount: 0 };
    }
};
