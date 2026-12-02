import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { initLearnCard } from '@learncard/init';

import { BRAIN_URL } from '../stack';

const DIDKIT_WASM = resolve(
    __dirname,
    '../../../../packages/plugins/didkit/src/didkit/pkg/didkit_wasm_bg.wasm'
);
const ENTRY_SCHEMA = 'https://hcp.example/spec/entry/2.0';
const GENERAL_CONTEXT = 'https://hcp.example/spec/profiles/general-context/2.0';

const wallet = (seed: string) =>
    initLearnCard({ seed, network: `${BRAIN_URL}/trpc`, didkit: readFile(DIDKIT_WASM) });

export type Wallet = Awaited<ReturnType<typeof wallet>>;
export type Hcp = Awaited<ReturnType<Wallet['invoke']['getHcpClient']>>;
export type Person = { seed: string; did: string; wallet: Wallet; hcp: Hcp | null };

const shortId = () => randomBytes(4).toString('hex');

/** A throwaway person with a fresh seed; with a LearnCard profile unless asked not to. */
export const newPerson = async ({ profile = true } = {}): Promise<Person> => {
    const seed = randomBytes(32).toString('hex');
    const lc = await wallet(seed);
    if (!profile) return { seed, did: lc.id.did(), wallet: lc, hcp: null };
    await lc.invoke.createProfile({
        profileId: `hcp-e2e-${shortId()}`,
        displayName: 'HCP E2E Person',
        shortBio: '',
        bio: '',
    });
    return { seed, did: lc.id.did(), wallet: lc, hcp: await lc.invoke.getHcpClient() };
};

export const hcpOf = (person: Person): Hcp => {
    if (!person.hcp) throw new Error('This person has no LearnCard profile');
    return person.hcp;
};

/** The person's own active (or other status) grants, as the Context Subject sees them. */
export const grantsOf = (person: Person, status: 'active' | 'revoked' | 'expired' = 'active') =>
    hcpOf(person).grants.list.query({ status });

/** A person-declared entry in one category, written by the person. */
export const addEntry = async (person: Person, category: string, value: string) => {
    const hcp = hcpOf(person);
    const { subject } = await hcp.entries.list.query({});
    return hcp.entries.create.mutate({
        schema: ENTRY_SCHEMA,
        subject,
        content: { profile: GENERAL_CONTEXT, value },
        classification: { categories: [category] },
        assertion: { declarationType: 'person-declared' },
        record: { provenance: { source: 'hcp-e2e' } },
    });
};

/** A throwaway operator profile owning a ConsentFlow contract whose HCP section names `agentDid`. */
export const newContract = async (agentDid: string, name: string) => {
    const operator = await newPerson();
    const uri = await operator.wallet.invoke.createContract({
        name,
        contract: {
            // The validator's own defaults, spelled out so the call type-checks.
            read: { credentials: { categories: {} }, personal: {} },
            write: { credentials: { categories: {} }, personal: {} },
            hcp: {
                agents: [agentDid],
                categories: ['goals_and_constraints', 'education_learner_profile'],
                actions: ['read' as const],
                purposes: [
                    {
                        code: 'https://hcp-e2e.example/purposes/study-help',
                        description: 'Help you study',
                    },
                ],
                duration: '1h' as const,
            },
        },
    });
    return { operator, uri };
};

/** A DID nobody holds a key for: enough for an agent that only receives grants. */
export const agentDid = async (): Promise<string> =>
    (await wallet(randomBytes(32).toString('hex'))).id.did();

/** Signs the browser in with the developer seed form and waits for the wallet. */
export const signIn = async (page: Page, person: Person) => {
    await page.goto('/developer/sign-in');
    await page.getByRole('textbox').fill(person.seed);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL(/\/wallet(?:[?#]|$)/, { timeout: 60_000 });
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const raw = window.localStorage.getItem('currentUserStore');
                    return Boolean(raw && JSON.parse(raw)?.state?.currentUser);
                }),
            { timeout: 30_000, message: 'signed-in user saved' }
        )
        .toBe(true);
};
