import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { refetchAfterLcaEncryptionKeyReplaced } from './lcaEncryptionKeyCache';

const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(r => {
        resolve = r;
    });
    return { promise, resolve };
};

/** A query whose answer depends on which key the "LearnCloud read" hashed with. */
const watch = (client: QueryClient, queryKey: unknown[], read: () => Promise<string>) => {
    const observer = new QueryObserver(client, { queryKey, queryFn: read, retry: false });
    const seen: Array<string | undefined> = [];
    const unsubscribe = observer.subscribe(result => seen.push(result.data));
    return { observer, seen, unsubscribe };
};

describe('refetchAfterLcaEncryptionKeyReplaced', () => {
    it('reads an already-finished old-key query again, whatever its key', async () => {
        const client = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60_000 } } });
        let key = 'old';
        // Not a count or list key: useVerifiableData-style reads need recovering too.
        const { observer, unsubscribe } = watch(client, ['useVerifiableData', 'x'], async () =>
            key === 'old' ? 'empty' : 'records'
        );
        await expect.poll(() => observer.getCurrentResult().data).toBe('empty');

        key = 'new';
        await refetchAfterLcaEncryptionKeyReplaced(client);

        await expect.poll(() => observer.getCurrentResult().data).toBe('records');
        unsubscribe();
    });

    it('does not keep an in-flight first fetch made with the old key', async () => {
        const client = new QueryClient();
        const oldRead = deferred<string>();
        let calls = 0;
        const { observer, unsubscribe } = watch(client, ['useGetCredentialCount', 'did'], () => {
            calls += 1;
            return calls === 1 ? oldRead.promise : Promise.resolve('new-key count');
        });
        await expect.poll(() => calls).toBe(1);

        await refetchAfterLcaEncryptionKeyReplaced(client);
        oldRead.resolve('old-key count');

        await expect.poll(() => observer.getCurrentResult().data).toBe('new-key count');
        await new Promise(r => setTimeout(r, 20));
        expect(observer.getCurrentResult().data).toBe('new-key count');
        expect(calls).toBe(2);
        unsubscribe();
    });
});
