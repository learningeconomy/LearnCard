import { pathToFileURL } from 'node:url';

const CHANNELS_URL = 'https://api.capgo.app/channel/';
const PAGE_SIZE = 50;
const MAX_PAGES = 100;
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Confirm absence only after reading every page of Capgo's authenticated channel list.
 * A failed or incomplete lookup throws rather than treating unknown state as absence.
 *
 * @param {{ appId: string, channel: string, token: string, fetchImpl?: typeof fetch, timeoutMs?: number }} options
 * @returns {Promise<boolean>} Whether the channel is absent.
 */
export const verifyCapgoChannelAbsent = async ({
    appId,
    channel,
    token,
    fetchImpl = fetch,
    timeoutMs = REQUEST_TIMEOUT_MS,
}) => {
    if (!appId || !channel || !token)
        throw new Error('App ID, channel and Capgo token are required');

    for (let page = 0; page < MAX_PAGES; page += 1) {
        const url = new URL(CHANNELS_URL);
        url.searchParams.set('app_id', appId);
        url.searchParams.set('page', String(page));

        let response;
        let channels;
        try {
            response = await fetchImpl(url, {
                headers: { authorization: token },
                redirect: 'error',
                signal: AbortSignal.timeout(timeoutMs),
            });
            if (response.status !== 200) throw new Error('Unexpected response');
            channels = await response.json();
        } catch {
            throw new Error('Unable to verify the Capgo channel list');
        }

        if (
            !Array.isArray(channels) ||
            channels.length > PAGE_SIZE ||
            !channels.every(
                item => item && typeof item.name === 'string' && item.name.trim().length > 0
            )
        ) {
            throw new Error('Invalid Capgo channel list response');
        }
        if (channels.some(item => item.name === channel)) return false;
        if (channels.length < PAGE_SIZE) return true;
    }

    throw new Error('Capgo channel list exceeded the page limit');
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const [appId, channel] = process.argv.slice(2);
    try {
        const absent = await verifyCapgoChannelAbsent({
            appId,
            channel,
            token: process.env.CAPGO_TOKEN,
        });
        if (!absent) throw new Error('Capgo channel still exists');
        console.log('Capgo channel is absent.');
    } catch (error) {
        // Never print response bodies, transport errors, or authentication data.
        console.error(error instanceof Error ? error.message : 'Unable to verify Capgo channel');
        process.exitCode = 1;
    }
}
