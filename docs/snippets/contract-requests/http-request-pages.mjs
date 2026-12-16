// brainApiUrl is the REST base, such as http://localhost:4000/api.
export async function* getReferralRequestPages({ brainApiUrl, token, contractUri }) {
    let cursor;
    do {
        const url = new URL(`${brainApiUrl}/consent-flow-contracts/sent-requests/page`);
        url.searchParams.set('contractUri', contractUri);
        url.searchParams.set('limit', '25');
        if (cursor) url.searchParams.set('cursor', cursor);

        const response = await fetch(url, {
            headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) throw new Error(`Request listing failed: HTTP ${response.status}`);
        const page = await response.json(); // { records, hasMore, cursor? }
        yield page.records;
        if (!page.hasMore) return;
        if (!page.cursor) throw new Error('Missing request-list continuation cursor');
        cursor = page.cursor;
    } while (cursor);
}

// Process each batch before requesting the next page.
export const pollReferralRequests = async (options, processRecords) => {
    for await (const records of getReferralRequestPages(options)) {
        await processRecords(records);
    }
};
