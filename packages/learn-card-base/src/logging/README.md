# Logging

Central logger for all LearnCard apps. Provides structured, PII-safe logging with an injectable Sentry transport — `learn-card-base` never imports `@sentry/react` directly.

## Quick start

```ts
import { getLogger } from 'learn-card-base';

const log = getLogger('my-feature');
```

> **Node.js / tsx scripts** (e.g. `apps/learn-card-app/scripts/`): import from the specific file to avoid loading the full React barrel:
>
> ```ts
> import { getLogger } from 'learn-card-base/src/logging/logger';
> ```
>
> Logger initialization must not require built SDK artifacts. Operational extraction schemas live in `types/file-extraction.ts`; SDK-backed credential validators live in `types/file-extraction-credentials.ts` and are not runtime logging dependencies.

```ts
const log = getLogger('my-feature');

log.debug('wallet ready');
log.info('profile loaded', { profileId: '123' });
log.warn('cache miss', { key });
log.warn('persistent storage unavailable', { report: true });
log.error(err); // just the error — uses error.message
log.error('sign-in failed', err); // message + error
log.info(isEnabled); // just a value
log.info('feature', isEnabled, { userId: '123' }); // any combination
```

---

## API

### `getLogger(scope: string): Logger`

Returns a logger that prefixes every console output with `[scope]` and attaches a `scope` tag to every Sentry event.

```ts
const log = getLogger('auth-coordinator');
```

### `logger`

Module-level singleton with no scope prefix. Use when a scope doesn't add value.

```ts
import { logger } from 'learn-card-base';

logger.info('app boot');
```

---

## Log levels

| Method                | Dev / staging   | Production (`NODE_ENV === 'production'`)                        |
| --------------------- | --------------- | --------------------------------------------------------------- |
| `log.debug(msg, ...)` | `console.debug` | **dropped** — never reaches Sentry or console                   |
| `log.info(msg, ...)`  | `console.info`  | Sentry breadcrumb (timeline context)                            |
| `log.warn(msg, ...)`  | `console.warn`  | `console.warn` + Sentry warning breadcrumb                      |
| `log.error(msg, ...)` | `console.error` | `console.error` + Sentry `captureException` or `captureMessage` |

> `debug` is silenced only in production builds (`NODE_ENV === 'production'`). Staging builds with a Sentry transport configured still show debug output in devtools. Use `info` if you need the event to appear in Sentry's breadcrumb trail.

Use `warn` for handled conditions such as retries or an expected sign-in outcome, and `error` for
unexpected terminal failures. For an actionable degradation that should remain a warning, pass
`{ report: true }` to `warn` to send a standalone warning event instead of a breadcrumb. The option
is stripped from log metadata and does not bypass reporting preferences.

---

## Flexible arguments (like `console.log`)

All methods accept **any number of arguments in any order** (rest-args). The logger classifies each one and slots it into the right place — nothing is silently dropped or char-spread into the metadata bag.

| Argument type                                 | Handling                                                                                                                                                            |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Error** object                              | First wins the `err` slot — sent to `captureException` (error level) or surfaced as stringified `error` data (warn level). Additional Errors collect into `values`. |
| **String**                                    | First wins the log message. Additional strings collect into `values`.                                                                                               |
| **Plain object** `{ key: value }`             | Treated as metadata. Multiple objects merge into one `extra` bag (later wins on key conflicts).                                                                     |
| **Primitive** — `boolean`, `number`, `bigint` | Collected into `values`. Sentry sees `{ value: x }` for a single leftover or `{ values: [...] }` for multiple.                                                      |
| **Array**                                     | Same as a primitive — collected into `values`.                                                                                                                      |

If a method is called with only an `Error` and no string, the log message falls back to `error.message`.

### Examples

```ts
// Just a message
log.debug('wallet ready');

// Just an error (uses error.message as the log message)
try {
    await riskyOperation();
} catch (e) {
    log.error(e); // ✓ uses e.message; sends captureException
}

// Just a primitive — no wrapping needed
const isEnabled = false;
log.info(isEnabled); // ✓ outputs false directly
log.info(42); // ✓ outputs 42 directly
log.info(['a', 'b']); // ✓ outputs array directly

// Just an object
log.debug({ userId: '123', code: 404 });

// Message + error
log.error('wallet init failed', err); // ✓ message + captured exception

// Message + metadata (object)
log.warn('slow request', { ms: 450, endpoint: '/trpc/getProfile' });

// Error + metadata
log.error(err, { userId: '123', provider: 'firebase' });

// Message + primitive
log.info('retryCount', 3);
log.info('flags', [true, false]);

// All three: message, error, metadata
log.error('sign-in failed', err, { userId, provider: 'firebase' });

// Message + extra primitive + error (any order works — Error is recovered)
log.warn('failed to fetch boost', boostUri, err);
// console:  '[scope]' 'failed to fetch boost' Error('…') 'lc:boost:abc'
// Sentry:   warning breadcrumb with data: { value: 'lc:boost:abc', error: 'Error: …' }

// Multi-key context — prefer a meta object over positional pairs
log.warn('UID mismatch', { expected, got });
// ✗ avoid: log.warn('UID mismatch — expected', expected, 'got', got);
//   (still works — extras land in `values` — but the meta-object form makes Sentry easier to triage)
```

---

## PII and secret scrubbing

Field names are matched **case-insensitively as substrings**. PII and secrets have different policies:

- **PII** (`email`, `phone`, `name`, and exact key `did`) is scrubbed by default. Internal debug tooling may opt out with `allowPii: true`.
- **Secrets** are always scrubbed. `allowPii` can never expose them.

| Class      | Keywords / examples                                                                             | `allowPii` behavior |
| ---------- | ----------------------------------------------------------------------------------------------- | ------------------- |
| **PII**    | `email`, `phone`, `name`; exact key `did`                                                       | May be bypassed     |
| **Secret** | `seed`, `password`, `privateKey`, any `token`, any `share`, `recoveryKey`, `mnemonic`, `phrase` | Never bypassed      |

Scrubbing is **recursive** — nested objects and arrays are walked automatically, with a depth cap of 10 and cycle detection. Positional strings, metadata string values, and `Error.message` are also scanned for obvious secret shapes: JWTs, `Bearer <token>`, hex blobs of at least 32 characters, and base64url blobs of at least 40 characters. Matching content is replaced with `[REDACTED]`; the first positional log message remains intact unless it contains one of those shapes.

```ts
// Top-level field
log.error('lookup failed', { email: 'user@example.com', code: 404 });
// Sentry extra → { email: '[scrubbed]', code: 404 }

// Nested field — also scrubbed
log.error('lookup failed', { user: { email: 'user@example.com' }, code: 404 });
// Sentry extra → { user: { email: '[scrubbed]' }, code: 404 }

// Variant key name — also scrubbed
log.error('lookup failed', { userEmail: 'user@example.com', code: 404 });
// Sentry extra → { userEmail: '[scrubbed]', code: 404 }

// Bypass scrubbing for internal debug tooling only
log.warn('debug identity', { email: 'user@example.com', allowPii: true });
// Sentry breadcrumb data → { email: 'user@example.com' }  (allowPii itself is stripped)

// Secret fields remain protected even with allowPii
log.warn('debug identity', { seed: '...', allowPii: true });
// Sentry breadcrumb data → { seed: '[scrubbed]' }
```

> Never use `allowPii: true` in production code paths.

---

## Privacy gate

When `bugReportsEnabled` is `false` (user opted out), the logger sends **neither standalone events nor
breadcrumbs** to Sentry. Console warnings and errors still appear. The gate is wired automatically —
`useSentryIdentify` calls `configureLoggerContext({ bugReportsEnabled })` whenever user preferences change.

### File extraction diagnostics (LC-2202)

`helpers/fileExtraction.ts` validates `/credentials/parse-file` responses before treating a result
as empty or successful. Processing failures use application-owned codes and friendly copy, never
the server's arbitrary error text. Extraction and persistence are separate operational events.

These events require both bug-report opt-in and the authenticated-adult diagnostic collection gate.
They capture the active profile at operation start and suppress settlement events after a profile
switch or opt-out. Requests explicitly send that eligibility signal to AI Passport; a retry keeps
its random operation ID and receives a fresh attempt ID.

The feedback buffer accepts only the dedicated `file.extraction.completed` and
`file.persistence.completed` schemas: bounded stage/outcome/code, counts, duration, file-kind/size
bucket, operational UUIDs and audited version/model identifiers. It never retains filenames, file
bytes, credentials, extracted text, provider messages or arbitrary fields. Unrecognized model
identifiers become `unknown` in diagnostics. Other event sanitization stays unchanged.

Client info events remain breadcrumbs plus the memory-only feedback buffer, not a new analytics
store. AI Passport emits gated terminal operational logs; configure access and retention in the
deployment's existing logging service. Nothing attaches an uploaded source artifact to feedback
or authorizes its collection for investigation.

Document persistence and attachment-opening catches log fixed events, not credentials, raw
SDK errors or filenames. A bounded, memory-only attempt cache keeps correlation through manager
close/reopen; a new app session starts a new operation. If an earlier operation's diagnostic
owner is unknown or evicted, its retry stays opted out rather than rebinding to another profile.

---

## Sentry setup (apps)

Both `learn-card-app` and `scouts` wire up the transport in `constants/sentry.ts` immediately after `Sentry.init()`:

```ts
import { configureSentryTransport } from 'learn-card-base';

Sentry.init({ ... });

configureSentryTransport({
    captureException: (err, tags, extra) =>
        Sentry.withScope(scope => {
            if (tags) Object.entries(tags).forEach(([k, v]) => scope.setTag(k, v));
            if (extra) Object.entries(extra).forEach(([k, v]) => scope.setExtra(k, v));
            Sentry.captureException(err);
        }),
    captureMessage: (msg, level, tags, extra) =>
        Sentry.withScope(scope => {
            if (tags) Object.entries(tags).forEach(([k, v]) => scope.setTag(k, v));
            if (extra) Object.entries(extra).forEach(([k, v]) => scope.setExtra(k, v));
            Sentry.captureMessage(msg, level);
        }),
    addBreadcrumb: opts => Sentry.addBreadcrumb(opts),
    withScope: fn => Sentry.withScope(scope => fn({ setTag: scope.setTag.bind(scope), setExtra: scope.setExtra.bind(scope) })),
});
```

---

## Do / Don't

| Do                                                    | Don't                                                                                     |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `log.error(err)` or `log.error('msg', err)`           | `console.error('wallet init failed', err)` in app src                                     |
| `log.info(isEnabled)`                                 | `log.info('isEnabled', { isEnabled })` — primitives work directly                         |
| In catch: `log.error(e)` or `log.error('context', e)` | `log.error('failed', e instanceof Error ? e : new Error(String(e)))` — handled internally |
| `log.warn('...', { key })`                            | `Sentry.captureException(err)` directly                                                   |
| `{ allowPii: true }` in debug tooling only            | Log raw PII fields without the flag                                                       |

---

## ESLint

`no-console: 'warn'` is enabled for `apps/learn-card-app/src/**` and `apps/scouts/src/**`. Any remaining `console.*` call in those directories will surface as a lint warning until migrated to the logger.
