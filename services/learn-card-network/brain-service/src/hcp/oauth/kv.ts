import { createRedisKv as createPrefixedRedisKv, type RedisLike } from '../../oauth/kv';

export { createMemoryKv, type OAuthKv as HcpOAuthKv, type RedisLike } from '../../oauth/kv';

export const createRedisKv = (redis: RedisLike, prefix = 'hcp-oauth:') =>
    createPrefixedRedisKv(redis, prefix);
