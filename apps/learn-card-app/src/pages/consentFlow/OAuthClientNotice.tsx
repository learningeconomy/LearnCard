import React from 'react';

import * as m from '../../paraglide/messages.js';

/**
 * What the AS checked about an MCP host signing in (LC-2461). Only the client_id host of
 * a CIMD client and the redirect host are verified; a registered (DCR) client's name is
 * whatever it said when it registered.
 */
export type OAuthClientInfo = {
    name: string;
    /** The host of a CIMD client_id URL. Absent for a registered (DCR) client. */
    clientIdHost?: string;
    redirectHost?: string;
    localhostOnly?: boolean;
};

const Row: React.FC<{ label: string; value: string; note?: string }> = ({ label, value, note }) => (
    <div>
        <p className="text-xs font-medium text-grayscale-500 mb-1">{label}</p>
        <p className="text-sm text-grayscale-900 font-mono break-all">{value}</p>
        {note && <p className="text-xs text-grayscale-500 mt-1">{note}</p>}
    </div>
);

/**
 * Shown on the sign-in's consent screen, before Accept: who is asking, and what is and is
 * not verified. A DCR client's name is marked as self-asserted; a CIMD client shows its
 * verified website.
 */
const OAuthClientNotice: React.FC<{ client: OAuthClientInfo }> = ({ client }) => (
    <section
        data-testid="consent-oauth-client"
        className="rounded-2xl border border-grayscale-200 bg-white w-full p-4 flex flex-col gap-3"
    >
        {client.clientIdHost ? (
            <Row label={m['hcp.connect.clientHostLabel']()} value={client.clientIdHost} />
        ) : (
            <Row
                label={m['hcp.connect.nameLabel']()}
                value={client.name}
                note={m['hcp.connect.selfAsserted']()}
            />
        )}
        {client.redirectHost && (
            <Row label={m['hcp.connect.redirectHostLabel']()} value={client.redirectHost} />
        )}
        {client.localhostOnly && (
            <p
                role="note"
                className="p-3 bg-amber-50 border border-amber-100 rounded-2xl text-xs text-amber-800"
            >
                {m['hcp.connect.localhostWarning']()}
            </p>
        )}
    </section>
);

export default OAuthClientNotice;
