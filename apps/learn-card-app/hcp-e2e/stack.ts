/**
 * The HCP E2E stack (LC-2419): the LearnCard app, the brain and the HCP OAuth AS +
 * MCP sidecar, all on fixed ports so they never land on someone's dev stack.
 * Neo4j comes from outside (CI service container or a local throwaway).
 */
const port = (name: string, fallback: number) => Number(process.env[name] || fallback);

/** HCP_E2E_*_PORT move the stack off these, e.g. to run beside a local stack already on them. */
export const APP_PORT = port('HCP_E2E_APP_PORT', 3329);
export const BRAIN_PORT = port('HCP_E2E_BRAIN_PORT', 4329);
export const AS_PORT = port('HCP_E2E_AS_PORT', 18797);
export const NEO4J_PORT = port('HCP_E2E_NEO4J_PORT', 27688);

export const APP_URL = `http://localhost:${APP_PORT}`;
export const BRAIN_URL = `http://localhost:${BRAIN_PORT}`;
/** The AS issuer, PRM resource and MCP host. The brain must be told the same URL. */
export const ISSUER_URL = `http://127.0.0.1:${AS_PORT}`;
export const MCP_URL = `${ISSUER_URL}/mcp`;

/** The purpose every OAuth-approved grant carries (brain oauth-consent.ts). */
export const APP_ACCESS_PURPOSE = 'https://learncard.com/hcp/purposes/app-access';

/** Ports these tests must never touch. */
export const FORBIDDEN_PORTS: readonly number[] = [8787, 8190];
