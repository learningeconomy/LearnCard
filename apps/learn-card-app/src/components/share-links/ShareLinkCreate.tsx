import { ShareCredentialPicker } from './ShareCredentialPicker';
import { downloadSharePdf } from './sharePdf';
import { ShareCredentialsIllustration } from './ShareCredentialsIllustration';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import {
    arrowBackOutline,
    arrowForwardOutline,
    checkmarkOutline,
    closeOutline,
    copyOutline,
    downloadOutline,
    eyeOffOutline,
    eyeOutline,
    lockClosedOutline,
    notificationsOutline,
} from 'learn-card-base/icons/ionicons';
import type { ShareLink, ShareRecoveryPlaintext, VC } from '@learncard/types';
import { QRCodeSVG } from 'qrcode.react';
import { Clipboard } from '@capacitor/clipboard';
import { useWallet, useGetSelfAssignedSkillsBoost } from 'learn-card-base';
import {
    getDefaultCategoryForCredential,
    SELF_ASSIGNED_SKILLS_BOOST_NAME,
} from 'learn-card-base/helpers/credentialHelpers';
import { isHiddenActivity } from '../../pages/wallet/activity-feed/activityFeed.helpers';
import { isShareLinkError } from 'learn-card-base/helpers/share-links';
import { environment } from '../../config/environment';
import { getAppBaseUrl } from '../../config/bootstrapTenantConfig';
import * as m from '../../paraglide/messages.js';
import {
    classifySharePublication,
    credentialText,
    DEFAULT_EXPIRY_CHOICE,
    EXPIRY_CHOICES,
    mapWithConcurrency,
    prepareShare,
    prepareShareUpdate,
    prepareShareMetadataUpdate,
    readShareRecovery,
    resolveExpiryIso,
    shareLinkOrigin,
    buildAppShareLinkUrl,
    shareWallet,
    type CredentialChoice,
    type ExpiryChoice,
    type PreparedShare,
    type PreparedShareUpdate,
    type ShareWallet,
} from './shareLinkFlow';
import { ShareLinkPreview } from './ShareLinkPreview';
import { ProtectedResumePreview } from './ProtectedResumePreview';
import { enterSharePrivacy } from './sharePrivacy';
import { hasProtectedResumePdf } from '../../helpers/resume-publishing/protectedPdf';

export const primary =
    'px-5 py-3 rounded-[20px] bg-grayscale-900 text-white text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-emerald-500';
export const secondary =
    'px-5 py-3 rounded-[20px] ring-1 ring-inset ring-grayscale-300 text-grayscale-700 text-sm font-medium hover:bg-grayscale-10 transition-colors disabled:opacity-40';
const inputClass =
    'w-full px-4 py-3 rounded-xl border border-grayscale-300 text-sm text-grayscale-900 bg-white placeholder:text-grayscale-400 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:border-transparent';
export const Busy = ({ children }: { children: React.ReactNode }) => (
    <span className="inline-flex items-center gap-2">
        <span
            aria-hidden
            className="h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin"
        />
        {children}
    </span>
);

/** Bounded read fan-out: never more than four LearnCloud reads at once. */
const READ_CONCURRENCY = 4;

type ShareLinkCreateProps = {
    onDismiss: () => void;
    onManage?: () => void;
    onComplete?: () => Promise<unknown> | void;
    editShare?: ShareLink;
    initialSelectedUri?: string;
};

const categoryOf = (choice: CredentialChoice) =>
    choice.category ||
    (choice.credential && getDefaultCategoryForCredential(choice.credential)) ||
    '';

export const ShareLinkCreate = ({
    onDismiss,
    onManage,
    onComplete,
    editShare,
    initialSelectedUri,
}: ShareLinkCreateProps) => {
    const { initWallet } = useWallet();
    const { data: selfAssignedSkillsBoost } = useGetSelfAssignedSkillsBoost();
    const selfAssignedSkillsUriRef = useRef<string | undefined>(selfAssignedSkillsBoost?.uri);
    selfAssignedSkillsUriRef.current = selfAssignedSkillsBoost?.uri;
    const assetEdit = Boolean(editShare?.attachmentId);
    if (assetEdit) enterSharePrivacy();
    const qrExport = useRef<HTMLDivElement>(null);
    const [savingQr, setSavingQr] = useState(false);
    const [qrError, setQrError] = useState(false);
    const saveQr = async () => {
        if (!qrExport.current || savingQr) return;
        setSavingQr(true);
        setQrError(false);
        try {
            await downloadSharePdf(qrExport.current, `${title}-qr-code`);
        } catch {
            setQrError(true);
        } finally {
            setSavingQr(false);
        }
    };
    const [categoryFilter, setCategoryFilter] = useState('');
    const [selectedOnly, setSelectedOnly] = useState(false);
    const searchInput = useRef<HTMLInputElement>(null);
    const walletRef = useRef(initWallet);
    walletRef.current = initWallet;
    const [choices, setChoices] = useState<CredentialChoice[]>([]);
    const [selected, setSelected] = useState<string[]>(() =>
        initialSelectedUri ? [initialSelectedUri] : []
    );
    useEffect(() => {
        if (!selected.length) setSelectedOnly(false);
    }, [selected]);
    const [visibleCount, setVisibleCount] = useState(30);
    const [indexReady, setIndexReady] = useState(false);
    const attemptedReads = useRef(new Set<string>());
    const [failedReads, setFailedReads] = useState(new Set<string>());
    const readQueue = useRef(Promise.resolve());
    const [loading, setLoading] = useState(false);
    const [step, setStep] = useState<'choose' | 'details' | 'preview' | 'done'>(
        assetEdit ? 'details' : 'choose'
    );
    const [search, setSearch] = useState('');
    const [settledSearch, setSettledSearch] = useState('');
    const searchPending = search.trim() !== settledSearch;
    useEffect(() => {
        const timer = window.setTimeout(() => setSettledSearch(search.trim()), 300);
        return () => window.clearTimeout(timer);
    }, [search]);
    const [title, setTitle] = useState(editShare?.title ?? '');
    const [note, setNote] = useState(editShare?.note ?? '');
    const [error, setError] = useState(false);
    const [resumeOnly, setResumeOnly] = useState(false);
    const [tooLarge, setTooLarge] = useState(false);
    const [unsupportedBase, setUnsupportedBase] = useState(false);
    const [pending, setPending] = useState(false);
    const [link, setLink] = useState('');
    const [expiresAt, setExpiresAt] = useState<string | null>(null);
    const [expiryChoice, setExpiryChoice] = useState<ExpiryChoice>(DEFAULT_EXPIRY_CHOICE);
    const [passcodeEnabled, setPasscodeEnabled] = useState(editShare?.passcodeProtected ?? false);
    const [passcode, setPasscode] = useState('');
    const [showPasscode, setShowPasscode] = useState(false);
    const [notifyOnView, setNotifyOnView] = useState(editShare?.notifyOnView ?? false);
    const [copied, setCopied] = useState(false);
    const [publicationStarted, setPublicationStarted] = useState(false);
    const [retryingEndorsements, setRetryingEndorsements] = useState(false);
    const prepared = useRef<PreparedShare | PreparedShareUpdate>(undefined);
    const editRecovery = useRef<ShareRecoveryPlaintext>(undefined);
    const operation = useRef<{ id: string; operationId: string }>(undefined);
    const busy = useRef(false);
    const alive = useRef(true);
    const passcodeIsInvalid =
        passcodeEnabled &&
        passcode.length < 8 &&
        (!editShare?.passcodeProtected || passcode.length > 0);

    const load = async () => {
        if (busy.current) return;
        busy.current = true;
        setLoading(true);
        setError(false);
        setResumeOnly(false);
        try {
            const wallet = shareWallet(await walletRef.current());
            const editRows: CredentialChoice[] = [];
            if (editShare) {
                const recovery = await readShareRecovery(wallet, editShare);
                editRecovery.current = recovery;
                if (assetEdit) {
                    if (alive.current) {
                        setSelected(recovery.selection.map(item => item.ref));
                        setIndexReady(true);
                        setStep('details');
                    }
                    return;
                }
                const refs = [...recovery.selection]
                    .sort((a, b) => a.order - b.order)
                    .map(item => item.ref);
                const hydratedRows = await mapWithConcurrency(refs, READ_CONCURRENCY, async uri => {
                    try {
                        return {
                            uri,
                            credential: (await wallet.read.get(uri)) as VC | undefined,
                        };
                    } catch {
                        return { uri };
                    }
                });
                editRows.push(...hydratedRows);
                if (alive.current) {
                    const availableRefs = hydratedRows
                        .filter(row => row.credential)
                        .map(row => row.uri);
                    const missingRefs = hydratedRows
                        .filter(row => !row.credential)
                        .map(row => row.uri);
                    setSelected(availableRefs);
                    setFailedReads(new Set(missingRefs));
                }
            }
            const records: CredentialChoice[] = [];
            let pageCursor: string | undefined;
            const seenCursors = new Set<string>();
            do {
                const page = await wallet.index.LearnCloud.getPage(undefined, {
                    cursor: pageCursor,
                    limit: 100,
                });
                if (!alive.current) return;
                if (!page || (page.hasMore && (!page.cursor || seenCursors.has(page.cursor))))
                    throw new Error('page');
                records.push(
                    ...page.records.filter(record => {
                        if (initialSelectedUri && record.uri === initialSelectedUri) return true;
                        if (record.id?.startsWith('__verifiable_data_')) return false;
                        if (isHiddenActivity(record.category)) return false;
                        if (
                            selfAssignedSkillsUriRef.current &&
                            record.uri === selfAssignedSkillsUriRef.current
                        )
                            return false;
                        if (record.title?.trim() === SELF_ASSIGNED_SKILLS_BOOST_NAME) return false;
                        return true;
                    })
                );
                if (!page.hasMore) break;
                pageCursor = page.cursor;
                seenCursors.add(pageCursor!);
            } while (alive.current);
            // Legacy records may predate title metadata. Resolve those once for
            // this session so they remain searchable; titled records need no VC read.
            const indexed = await mapWithConcurrency(records, READ_CONCURRENCY, async record => {
                if (record.title?.trim()) return record;
                try {
                    const credential = (await wallet.read.get(record.uri)) as VC | undefined;
                    return { ...record, credential, title: credentialText(credential).name };
                } catch {
                    return record;
                }
            });
            if (!alive.current) return;
            // Keep detail/update entry points visible and hydrate them in the first batch.
            const pinned = new Set([
                ...editRows.map(row => row.uri),
                ...(initialSelectedUri ? [initialSelectedUri] : []),
            ]);
            const merged = [...editRows, ...indexed];
            merged.sort((a, b) => Number(pinned.has(b.uri)) - Number(pinned.has(a.uri)));
            setChoices(previous => {
                const cached = new Map(previous.map(row => [row.uri, row.credential]));
                return [
                    ...new Map(
                        merged.map(row => [
                            row.uri,
                            { ...row, credential: row.credential ?? cached.get(row.uri) },
                        ])
                    ).values(),
                ];
            });
            setIndexReady(true);
        } catch {
            if (alive.current) setError(true);
        } finally {
            busy.current = false;
            if (alive.current) setLoading(false);
        }
    };
    const retryUnavailable = async () => {
        if (busy.current) return;
        busy.current = true;
        setLoading(true);
        setError(false);
        setResumeOnly(false);
        setTooLarge(false);
        try {
            const wallet = shareWallet(await walletRef.current());
            const missing = filtered.filter(choice => !choice.credential);
            const replacements = await mapWithConcurrency(missing, READ_CONCURRENCY, async row => {
                const credential = await wallet.read.get(row.uri);
                if (!credential) throw new Error('credential');
                return [row.uri, credential as VC] as const;
            });
            if (alive.current) {
                const map = new Map(replacements);
                setChoices(current =>
                    current.map(row => ({
                        ...row,
                        credential: map.get(row.uri) ?? row.credential,
                    }))
                );
            }
        } catch {
            if (alive.current) setError(true);
        } finally {
            busy.current = false;
            if (alive.current) setLoading(false);
        }
    };
    useEffect(() => {
        alive.current = true;
        // The masked surface and sanitized errors protect the draft without
        // changing the signed-in session's telemetry preferences.
        void load();
        return () => {
            alive.current = false;
        };
    }, [editShare?.id, initialSelectedUri]);

    /** A draft is only valid until any input that feeds it changes. */
    const invalidateDraft = () => {
        if (!publicationStarted) prepared.current = undefined;
    };
    const guardBase = (): string | undefined => {
        const host = shareLinkOrigin(getAppBaseUrl(), environment.DEV);
        setUnsupportedBase(!host);
        if (!host) setError(true);
        return host;
    };

    const prepareDraft = async () => {
        if (busy.current) return;
        busy.current = true;
        setLoading(true);
        setError(false);
        setResumeOnly(false);
        setTooLarge(false);
        setUnsupportedBase(false);
        try {
            if (!guardBase()) return;
            const wallet = shareWallet(await walletRef.current());
            // Preserve missing snapshots as null so recipients can infer categories for legacy credentials.
            const credentialCategories = selected.map(
                uri => choices.find(choice => choice.uri === uri)?.category || null
            );
            prepared.current =
                editShare && assetEdit
                    ? await prepareShareMetadataUpdate(
                          wallet,
                          editShare,
                          editRecovery.current ?? (await readShareRecovery(wallet, editShare)),
                          title,
                          note,
                          {
                              ...(passcodeEnabled
                                  ? passcode
                                      ? { passcode }
                                      : {}
                                  : { passcode: null }),
                              notifyOnView,
                          }
                      )
                    : editShare
                      ? await prepareShareUpdate(
                            wallet,
                            editShare,
                            editRecovery.current ?? (await readShareRecovery(wallet, editShare)),
                            selected,
                            title,
                            note,
                            {
                                ...(passcodeEnabled
                                    ? passcode
                                        ? { passcode }
                                        : {}
                                    : { passcode: null }),
                                notifyOnView,
                                credentialCategories,
                            }
                        )
                      : await prepareShare(
                            wallet,
                            selected,
                            title,
                            note,
                            resolveExpiryIso(expiryChoice),
                            {
                                ...(passcodeEnabled ? { passcode } : {}),
                                notifyOnView,
                                credentialCategories,
                            }
                        );
            if (!alive.current) return;
            setStep('preview');
        } catch (cause) {
            if (alive.current) {
                setResumeOnly(cause instanceof Error && cause.message === 'managed-resume');
                setError(true);
                setTooLarge(
                    isShareLinkError(cause) &&
                        ['CIPHERTEXT_TOO_LARGE', 'RECOVERY_TOO_LARGE'].includes(cause.code)
                );
            }
        } finally {
            busy.current = false;
            if (alive.current) setLoading(false);
        }
    };

    const retryEndorsements = async () => {
        const draft = prepared.current;
        if (busy.current || publicationStarted || !draft?.retryEndorsements) return;
        busy.current = true;
        setRetryingEndorsements(true);
        try {
            const wallet = shareWallet(await walletRef.current());
            if (!alive.current || wallet.id.did() !== draft.ownerDid) return;
            await draft.retryEndorsements(wallet);
            draft.retryEndorsements = undefined;
        } catch {
            // Keep the warning and the same preview available for another attempt.
        } finally {
            busy.current = false;
            if (alive.current) setRetryingEndorsements(false);
        }
    };

    const succeed = (host: string, expiresAt: string | null) => {
        const value = prepared.current!;
        setLink(buildAppShareLinkUrl(host, value.input.id, value.key, environment.DEV));
        setExpiresAt(expiresAt);
        setStep('done');
        void Promise.resolve()
            .then(() => onComplete?.())
            .catch(() => undefined);
    };

    const publishPrepared = (wallet: ShareWallet) =>
        editShare
            ? wallet.invoke.updateShareLink((prepared.current as PreparedShareUpdate).input)
            : wallet.invoke.createShareLink((prepared.current as PreparedShare).input);

    /**
     * One publication attempt. `abandoned` (a pending operation whose reservation
     * no longer exists) replays the original prepared input through the matching
     * create/update operation. A pending result is retried by operation key and is
     * never sent as a fresh mutation.
     */
    const commit = async (
        wallet: ShareWallet,
        host: string,
        allowReplay: boolean
    ): Promise<void> => {
        const result = operation.current
            ? await wallet.invoke.retryShareLinkOperation(operation.current)
            : await publishPrepared(wallet);
        const outcome = classifySharePublication(result);
        if (outcome.status === 'pending') {
            operation.current = outcome.operation;
            if (alive.current) setPending(true);
            return;
        }
        if (outcome.status === 'abandoned') {
            if (!alive.current) return;
            operation.current = undefined;
            if (!allowReplay) throw new Error('abandoned');
            const replay = await publishPrepared(wallet);
            const replayed = classifySharePublication(replay);
            if (replayed.status === 'pending') {
                operation.current = replayed.operation;
                if (alive.current) setPending(true);
                return;
            }
            if (replayed.status === 'abandoned') throw new Error('abandoned');
            if (replayed.status === 'inactive') throw new Error('inactive');
            if (alive.current) succeed(host, replayed.share.expiresAt);
            return;
        }
        if (outcome.status === 'inactive') throw new Error('inactive');
        if (alive.current) succeed(host, outcome.share.expiresAt);
    };

    const publish = async () => {
        if (busy.current || !prepared.current) return;
        busy.current = true;
        setLoading(true);
        setError(false);
        setResumeOnly(false);
        setTooLarge(false);
        setPending(false);
        try {
            const host = guardBase();
            if (!host) return;
            const wallet = shareWallet(await walletRef.current());
            if (!alive.current) return;
            if (prepared.current.ownerDid !== wallet.id.did()) throw new Error('identity');
            setPublicationStarted(true);
            await commit(wallet, host, true);
        } catch (cause) {
            if (alive.current) {
                setError(true);
                setTooLarge(
                    isShareLinkError(cause) &&
                        ['CIPHERTEXT_TOO_LARGE', 'RECOVERY_TOO_LARGE'].includes(cause.code)
                );
            }
        } finally {
            busy.current = false;
            if (alive.current) {
                setLoading(false);
            }
        }
    };
    const copy = async () => {
        setLoading(true);
        setError(false);
        setResumeOnly(false);
        try {
            await Clipboard.write({ string: link });
            setCopied(true);
        } catch {
            setError(true);
        } finally {
            setLoading(false);
        }
    };
    const categories = [...new Set(choices.map(categoryOf).filter(Boolean))];
    const selectedCategoryCount = new Set(
        choices
            .filter(choice => selected.includes(choice.uri))
            .map(categoryOf)
            .filter(Boolean)
    ).size;
    const matches = useMemo(
        () =>
            choices.filter(choice =>
                selectedOnly
                    ? selected.includes(choice.uri)
                    : (!categoryFilter || categoryOf(choice) === categoryFilter) &&
                      (choice.title || credentialText(choice.credential).name)
                          .toLocaleLowerCase()
                          .includes(settledSearch.toLocaleLowerCase())
            ),
        [choices, settledSearch, categoryFilter, selectedOnly, selected]
    );
    const filtered = useMemo(
        () => (selectedOnly ? matches : matches.slice(0, visibleCount)),
        [matches, visibleCount, selectedOnly]
    );
    const hasMore = !selectedOnly && matches.length > visibleCount;
    useEffect(() => {
        setVisibleCount(30);
    }, [settledSearch, categoryFilter]);
    useEffect(() => {
        const missing = filtered.filter(
            row => !row.credential && !attemptedReads.current.has(row.uri)
        );
        if (!missing.length || !indexReady) return;
        missing.forEach(row => attemptedReads.current.add(row.uri));
        readQueue.current = readQueue.current.then(async () => {
            if (!alive.current) return;
            try {
                const wallet = shareWallet(await walletRef.current());
                const resolved = await mapWithConcurrency(missing, READ_CONCURRENCY, async row => {
                    try {
                        return [
                            row.uri,
                            (await wallet.read.get(row.uri)) as VC | undefined,
                        ] as const;
                    } catch {
                        return [row.uri, undefined] as const;
                    }
                });
                if (!alive.current) return;
                setFailedReads(
                    current =>
                        new Set([
                            ...current,
                            ...resolved.filter(([, credential]) => !credential).map(([uri]) => uri),
                        ])
                );
                const byUri = new Map(resolved);
                setChoices(current =>
                    current.map(row =>
                        byUri.get(row.uri) ? { ...row, credential: byUri.get(row.uri) } : row
                    )
                );
            } catch {
                if (alive.current) setError(true);
            }
        });
    }, [filtered, indexReady]);
    const fieldsLocked = publicationStarted || loading;
    const effectiveExpiry = prepared.current?.input.expiresAt ?? resolveExpiryIso(expiryChoice);
    return (
        <section
            className="sentry-block ph-no-capture font-poppins bg-white text-grayscale-900 h-full flex flex-col"
            data-html2canvas-ignore
        >
            <header className="px-6 py-5 flex items-center justify-between border-b border-grayscale-100">
                <span className="text-xs font-medium text-grayscale-600">
                    {m['shareLinks.share']()}
                </span>
                <button
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full p-0 hover:bg-grayscale-100 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                    aria-label={m['shareLinks.close']()}
                    onClick={onDismiss}
                >
                    <AppIcon icon={closeOutline} className="w-6 h-6" />
                </button>
            </header>
            <div className="flex-1 overflow-y-auto px-6 py-8 md:py-12">
                <div className="max-w-2xl mx-auto space-y-v3-6">
                    <ShareCredentialsIllustration complete={step === 'done'} />
                    <div>
                        <p className="text-xs font-medium text-grayscale-500 mb-2">
                            {step === 'done'
                                ? m['shareLinks.ready']()
                                : m['shareLinks.step']({
                                      current:
                                          step === 'choose' ? '1' : step === 'details' ? '2' : '3',
                                  })}
                        </p>
                        <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">
                            {step === 'choose'
                                ? editShare
                                    ? m['shareLinks.updateChoose']()
                                    : m['shareLinks.choose']()
                                : step === 'details'
                                  ? editShare
                                      ? m['shareLinks.updateDetails']()
                                      : m['shareLinks.details']()
                                  : step === 'preview'
                                    ? m['shareLinks.previewTitle']()
                                    : editShare
                                      ? m['shareLinks.updated']()
                                      : m['shareLinks.done']()}
                        </h1>
                        <p className="text-sm text-grayscale-600 leading-relaxed mt-3">
                            {step === 'choose'
                                ? editShare
                                    ? m['shareLinks.updateChooseHint']()
                                    : m['shareLinks.chooseHint']()
                                : step === 'details'
                                  ? m['shareLinks.detailsHint']()
                                  : step === 'preview'
                                    ? m['shareLinks.previewHint']()
                                    : m['shareLinks.linkHint']()}
                        </p>
                    </div>
                    {(error || unsupportedBase) && (
                        <p role="alert" className="p-4 rounded-2xl bg-red-50 text-red-700 text-sm">
                            {unsupportedBase
                                ? m['shareLinks.unsupportedBase']()
                                : resumeOnly
                                  ? m['resumePublishing.publishInBuilder']()
                                  : tooLarge
                                    ? m['shareLinks.tooLarge']()
                                    : m['shareLinks.error']()}
                        </p>
                    )}
                    {step === 'choose' && (
                        <>
                            <ShareCredentialPicker
                                filtered={filtered}
                                selected={selected}
                                onToggle={uri => {
                                    invalidateDraft();
                                    setSelected(current =>
                                        current.includes(uri)
                                            ? current.filter(item => item !== uri)
                                            : [...current, uri]
                                    );
                                }}
                                onDeselectAll={() => {
                                    invalidateDraft();
                                    setSelected([]);
                                    setSelectedOnly(false);
                                }}
                                selectedOnly={selectedOnly}
                                setSelectedOnly={setSelectedOnly}
                                selectedCategoryCount={selectedCategoryCount}
                                selectionLimit={50}
                                search={search}
                                setSearch={setSearch}
                                onClearSearch={() => {
                                    setSearch('');
                                    setSettledSearch('');
                                }}
                                searchInput={searchInput}
                                settledSearch={settledSearch}
                                searchPending={searchPending}
                                categoryFilter={categoryFilter}
                                setCategoryFilter={setCategoryFilter}
                                categories={categories}
                                indexReady={indexReady}
                                loading={loading}
                                failedReads={failedReads}
                            />
                            {filtered.some(
                                choice => !choice.credential && failedReads.has(choice.uri)
                            ) && (
                                <button
                                    className={secondary}
                                    disabled={loading}
                                    onClick={() => void retryUnavailable()}
                                >
                                    {loading ? (
                                        <Busy>{m['shareLinks.loading']()}</Busy>
                                    ) : (
                                        m['shareLinks.retryUnavailable']()
                                    )}
                                </button>
                            )}
                            {(hasMore || error) && (
                                <button
                                    className={secondary}
                                    disabled={loading}
                                    onClick={() =>
                                        error ? void load() : setVisibleCount(count => count + 30)
                                    }
                                >
                                    {loading ? (
                                        <Busy>{m['shareLinks.loading']()}</Busy>
                                    ) : (
                                        m['shareLinks.loadMore']()
                                    )}
                                </button>
                            )}
                        </>
                    )}
                    {step === 'details' && (
                        <div className="space-y-v3-5">
                            {assetEdit && (
                                <p className="rounded-[20px] border border-grayscale-200 bg-grayscale-100 p-4 text-sm text-grayscale-700">
                                    {m['resumePublishing.manageContent']()}
                                </p>
                            )}
                            <div className="p-4 rounded-2xl bg-grayscale-100 text-sm">
                                <p>
                                    {m['shareLinks.selected']({ count: String(selected.length) })}
                                </p>
                                {selectedCategoryCount > 0 && (
                                    <p className="mt-1 text-xs text-grayscale-600">
                                        {selectedCategoryCount === 1
                                            ? m['shareLinks.oneCategory']()
                                            : m['shareLinks.categoryCount']({
                                                  count: String(selectedCategoryCount),
                                              })}
                                    </p>
                                )}
                            </div>
                            <section className="rounded-[20px] border border-grayscale-200 p-5 space-y-v3-4">
                                <div className="flex gap-3">
                                    <AppIcon
                                        icon={lockClosedOutline}
                                        className="mt-0.5 text-grayscale-600 shrink-0"
                                    />
                                    <div className="flex-1">
                                        <span className="flex items-center justify-between gap-4">
                                            <span className="text-sm font-medium text-grayscale-900">
                                                {m['shareLinks.passcodeTitle']()}
                                            </span>
                                            <button
                                                type="button"
                                                role="switch"
                                                aria-label={m['shareLinks.passcodeTitle']()}
                                                aria-checked={passcodeEnabled}
                                                disabled={fieldsLocked}
                                                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${passcodeEnabled ? 'bg-emerald-600' : 'bg-grayscale-300'}`}
                                                onClick={() => {
                                                    invalidateDraft();
                                                    setPasscodeEnabled(enabled => !enabled);
                                                }}
                                            >
                                                <span
                                                    aria-hidden="true"
                                                    className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${passcodeEnabled ? 'translate-x-5' : 'translate-x-0'}`}
                                                />
                                            </button>
                                        </span>
                                        <span className="block mt-1 text-xs text-grayscale-600 leading-relaxed">
                                            {m['shareLinks.passcodeHint']()}
                                        </span>
                                    </div>
                                </div>
                                {passcodeEnabled && (
                                    <label className="block text-xs font-medium text-grayscale-700">
                                        {m['shareLinks.passcodeLabel']()}
                                        <span className="relative mt-2 block">
                                            <input
                                                type={showPasscode ? 'text' : 'password'}
                                                minLength={8}
                                                maxLength={64}
                                                autoComplete="new-password"
                                                disabled={fieldsLocked}
                                                className={`${inputClass} pe-12`}
                                                value={passcode}
                                                onChange={event => {
                                                    invalidateDraft();
                                                    setPasscode(event.target.value);
                                                }}
                                                placeholder={
                                                    editShare?.passcodeProtected
                                                        ? m['shareLinks.passcodeKeepPlaceholder']()
                                                        : m['shareLinks.passcodePlaceholder']()
                                                }
                                            />
                                            <button
                                                type="button"
                                                aria-label={
                                                    showPasscode
                                                        ? m['shareLinks.hidePasscode']()
                                                        : m['shareLinks.showPasscode']()
                                                }
                                                aria-pressed={showPasscode}
                                                disabled={fieldsLocked}
                                                onClick={() => setShowPasscode(shown => !shown)}
                                                className="absolute inset-y-0 inset-e-1 my-auto inline-flex h-10 w-10 items-center justify-center rounded-full text-lg text-grayscale-600 transition-colors hover:bg-grayscale-100 hover:text-grayscale-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-40"
                                            >
                                                <AppIcon
                                                    aria-hidden="true"
                                                    icon={showPasscode ? eyeOffOutline : eyeOutline}
                                                />
                                            </button>
                                        </span>
                                        <span className="block mt-1.5 text-xs font-normal text-grayscale-500">
                                            {editShare?.passcodeProtected
                                                ? m['shareLinks.passcodeKeepHint']()
                                                : m['shareLinks.passcodeShareHint']()}
                                        </span>
                                    </label>
                                )}
                                <div className="border-t border-grayscale-100 pt-4 flex gap-3">
                                    <AppIcon
                                        icon={notificationsOutline}
                                        className="mt-0.5 text-grayscale-600 shrink-0"
                                    />
                                    <div className="flex-1">
                                        <span className="flex items-center justify-between gap-4">
                                            <span className="text-sm font-medium text-grayscale-900">
                                                {m['shareLinks.viewNotificationsTitle']()}
                                            </span>
                                            <button
                                                type="button"
                                                role="switch"
                                                aria-label={m[
                                                    'shareLinks.viewNotificationsTitle'
                                                ]()}
                                                aria-checked={notifyOnView}
                                                disabled={fieldsLocked}
                                                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${notifyOnView ? 'bg-emerald-600' : 'bg-grayscale-300'}`}
                                                onClick={() => {
                                                    invalidateDraft();
                                                    setNotifyOnView(enabled => !enabled);
                                                }}
                                            >
                                                <span
                                                    aria-hidden="true"
                                                    className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${notifyOnView ? 'translate-x-5' : 'translate-x-0'}`}
                                                />
                                            </button>
                                        </span>
                                        <span className="block mt-1 text-xs text-grayscale-600 leading-relaxed">
                                            {m['shareLinks.viewNotificationsHint']()}
                                        </span>
                                    </div>
                                </div>
                            </section>
                            <label className="block text-xs font-medium text-grayscale-700">
                                {m['shareLinks.title']()}
                                <input
                                    autoFocus
                                    maxLength={120}
                                    disabled={fieldsLocked}
                                    className={`${inputClass} mt-2`}
                                    placeholder={m['shareLinks.titlePlaceholder']()}
                                    value={title}
                                    onChange={event => {
                                        invalidateDraft();
                                        setTitle(event.target.value);
                                    }}
                                />
                            </label>
                            <label className="block text-xs font-medium text-grayscale-700">
                                {m['shareLinks.note']()}
                                <textarea
                                    maxLength={500}
                                    disabled={fieldsLocked}
                                    rows={3}
                                    className={`${inputClass} mt-2 resize-y`}
                                    placeholder={m['shareLinks.notePlaceholder']()}
                                    value={note}
                                    onChange={event => {
                                        invalidateDraft();
                                        setNote(event.target.value);
                                    }}
                                />
                            </label>
                            {editShare ? (
                                <p className="rounded-2xl bg-grayscale-100 p-4 text-sm text-grayscale-700">
                                    {editShare.expiresAt
                                        ? m['shareLinks.expires']({
                                              date: new Date(
                                                  editShare.expiresAt
                                              ).toLocaleDateString(),
                                          })
                                        : m['shareLinks.neverExpires']()}
                                </p>
                            ) : (
                                <fieldset className="space-y-v3-2">
                                    <legend className="text-xs font-medium text-grayscale-700">
                                        {m['shareLinks.expiry']()}
                                    </legend>
                                    <div className="flex flex-wrap gap-2">
                                        {EXPIRY_CHOICES.map(choice => (
                                            <label
                                                key={choice}
                                                className={`inline-flex items-center gap-2 px-4 py-2 rounded-[20px] border text-sm cursor-pointer ${expiryChoice === choice ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-grayscale-300 text-grayscale-700'}`}
                                            >
                                                <input
                                                    type="radio"
                                                    name="share-link-expiry"
                                                    className="accent-emerald-600"
                                                    disabled={fieldsLocked}
                                                    checked={expiryChoice === choice}
                                                    onChange={() => {
                                                        invalidateDraft();
                                                        setExpiryChoice(choice);
                                                    }}
                                                />
                                                {choice === '7'
                                                    ? m['shareLinks.expiry7']()
                                                    : choice === '30'
                                                      ? m['shareLinks.expiry30']()
                                                      : choice === '365'
                                                        ? m['shareLinks.expiry365']()
                                                        : m['shareLinks.expiryNever']()}
                                            </label>
                                        ))}
                                    </div>
                                    <p className="text-xs text-grayscale-600">
                                        {effectiveExpiry
                                            ? m['shareLinks.expires']({
                                                  date: new Date(
                                                      effectiveExpiry
                                                  ).toLocaleDateString(),
                                              })
                                            : m['shareLinks.neverExpires']()}
                                    </p>
                                </fieldset>
                            )}
                            <p className="text-xs text-grayscale-600 leading-relaxed">
                                {m['shareLinks.privacyHint']()}
                            </p>
                        </div>
                    )}
                    {step === 'preview' && prepared.current && (
                        <div className="space-y-v3-5">
                            {prepared.current.retryEndorsements && (
                                <div
                                    role="alert"
                                    className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900"
                                >
                                    <p>{m['shareLinks.endorsementsUnavailable']()}</p>
                                    {!publicationStarted && (
                                        <button
                                            type="button"
                                            className={`${secondary} mt-3 bg-white`}
                                            disabled={retryingEndorsements || loading}
                                            onClick={() => void retryEndorsements()}
                                        >
                                            {retryingEndorsements ? (
                                                <Busy>
                                                    {m['shareLinks.retryingEndorsements']()}
                                                </Busy>
                                            ) : (
                                                m['shareLinks.retry']()
                                            )}
                                        </button>
                                    )}
                                </div>
                            )}
                            <ShareLinkPreview
                                heading={m['shareLinks.previewHeading']()}
                                title={prepared.current.input.title ?? editShare?.title ?? title}
                                note={prepared.current.input.note ?? undefined}
                                sharerName={prepared.current.payload.sharer.displayName}
                                expiresAt={
                                    editShare?.expiresAt ?? prepared.current.input.expiresAt ?? null
                                }
                                payload={prepared.current.payload}
                                renderCredential={credential =>
                                    hasProtectedResumePdf(credential) ? (
                                        <ProtectedResumePreview credential={credential} />
                                    ) : undefined
                                }
                            />
                            <p className="text-xs text-grayscale-600 leading-relaxed">
                                {m['shareLinks.privacyHint']()}
                            </p>
                            {pending && (
                                <p
                                    role="status"
                                    className="p-4 rounded-2xl bg-amber-50 text-amber-800 text-sm"
                                >
                                    {m['shareLinks.pending']()}
                                </p>
                            )}
                        </div>
                    )}
                    {step === 'done' && (
                        <div ref={qrExport} className="space-y-v3-5">
                            <section className="p-5 rounded-[20px] border border-grayscale-200">
                                <p className="font-medium wrap-break-word">{title}</p>
                                <p className="text-xs text-grayscale-500 mt-2">
                                    {m['shareLinks.selected']({ count: String(selected.length) })}
                                </p>
                                {expiresAt ? (
                                    <p className="text-xs text-grayscale-600 mt-3">
                                        {m['shareLinks.expires']({
                                            date: new Date(expiresAt).toLocaleDateString(),
                                        })}
                                    </p>
                                ) : (
                                    <p className="text-xs text-grayscale-600 mt-3">
                                        {m['shareLinks.neverExpires']()}
                                    </p>
                                )}
                            </section>
                            <figure className="flex flex-col items-center gap-3 rounded-[20px] border border-grayscale-200 bg-white p-5">
                                <QRCodeSVG
                                    value={link}
                                    size={224}
                                    level="M"
                                    includeMargin
                                    bgColor="#FFFFFF"
                                    fgColor="#18224E"
                                    role="img"
                                    aria-label={m['shareLinks.qrLabel']()}
                                    className="h-auto max-w-full"
                                />
                                <figcaption className="text-sm text-grayscale-600 text-center">
                                    {m['shareLinks.qrHint']()}
                                </figcaption>
                                <button
                                    type="button"
                                    className={`${secondary} inline-flex items-center gap-2`}
                                    disabled={savingQr}
                                    onClick={() => void saveQr()}
                                >
                                    {savingQr ? (
                                        <Busy>{m['shareLinks.preparingPdf']()}</Busy>
                                    ) : (
                                        <>
                                            <AppIcon icon={downloadOutline} />
                                            {m['shareLinks.downloadQrPdf']()}
                                        </>
                                    )}
                                </button>
                                {qrError && (
                                    <p
                                        role="alert"
                                        data-share-export-exclude
                                        className="text-sm text-red-700"
                                    >
                                        {m['shareLinks.downloadError']()}
                                    </p>
                                )}
                            </figure>
                            <label className="block text-xs font-medium text-grayscale-700">
                                {m['shareLinks.privateLink']()}
                                <input
                                    className={`${inputClass} mt-2`}
                                    readOnly
                                    value={link}
                                    onFocus={event => event.target.select()}
                                />
                            </label>
                            <button
                                className={primary}
                                disabled={loading}
                                onClick={() => void copy()}
                            >
                                {loading ? (
                                    <Busy>{m['shareLinks.copying']()}</Busy>
                                ) : (
                                    <span className="flex items-center gap-2">
                                        <AppIcon icon={copied ? checkmarkOutline : copyOutline} />
                                        {copied ? m['shareLinks.copied']() : m['shareLinks.copy']()}
                                    </span>
                                )}
                            </button>
                        </div>
                    )}
                </div>
            </div>
            <footer className="border-t border-grayscale-100 px-6 py-5">
                <div className="max-w-2xl mx-auto flex justify-between gap-3">
                    {step === 'details' && !assetEdit ? (
                        <button
                            disabled={loading}
                            className={`${secondary} inline-flex items-center justify-center gap-2`}
                            onClick={() => {
                                setStep('choose');
                                setError(false);
                                setResumeOnly(false);
                                setUnsupportedBase(false);
                            }}
                        >
                            <AppIcon
                                aria-hidden="true"
                                icon={arrowBackOutline}
                                className="h-4 w-4 shrink-0"
                            />{' '}
                            {m['shareLinks.back']()}
                        </button>
                    ) : step === 'preview' ? (
                        <button
                            disabled={loading || publicationStarted || retryingEndorsements}
                            className={`${secondary} inline-flex items-center justify-center gap-2`}
                            onClick={() => {
                                prepared.current = undefined;
                                operation.current = undefined;
                                setPending(false);
                                setStep('details');
                                setError(false);
                                setResumeOnly(false);
                            }}
                        >
                            <AppIcon
                                aria-hidden="true"
                                icon={arrowBackOutline}
                                className="h-4 w-4 shrink-0"
                            />{' '}
                            {m['shareLinks.edit']()}
                        </button>
                    ) : (
                        <span />
                    )}
                    {step === 'choose' && (
                        <button
                            className={`${primary} inline-flex items-center justify-center gap-2`}
                            disabled={!selected.length || loading}
                            onClick={() => {
                                setStep('details');
                                setError(false);
                                setResumeOnly(false);
                            }}
                        >
                            {m['shareLinks.continue']()}{' '}
                            <AppIcon
                                aria-hidden="true"
                                icon={arrowForwardOutline}
                                className="h-4 w-4 shrink-0"
                            />
                        </button>
                    )}
                    {step === 'details' && (
                        <button
                            className={`${primary} inline-flex items-center justify-center gap-2`}
                            disabled={loading || !title.trim() || passcodeIsInvalid}
                            onClick={() => void prepareDraft()}
                        >
                            {loading ? (
                                <Busy>{m['shareLinks.preparing']()}</Busy>
                            ) : (
                                <>
                                    {m['shareLinks.preview']()}{' '}
                                    <AppIcon
                                        aria-hidden="true"
                                        icon={arrowForwardOutline}
                                        className="h-4 w-4 shrink-0"
                                    />
                                </>
                            )}
                        </button>
                    )}
                    {step === 'preview' && (
                        <button
                            className={primary}
                            disabled={
                                loading ||
                                retryingEndorsements ||
                                !prepared.current ||
                                passcodeIsInvalid
                            }
                            onClick={() => void publish()}
                        >
                            {loading ? (
                                <Busy>
                                    {editShare
                                        ? m['shareLinks.updating']()
                                        : m['shareLinks.creating']()}
                                </Busy>
                            ) : pending ? (
                                m['shareLinks.checkAgain']()
                            ) : editShare ? (
                                m['shareLinks.update']()
                            ) : (
                                m['shareLinks.create']()
                            )}
                        </button>
                    )}
                    {step === 'done' && (
                        <div className="flex flex-wrap justify-end gap-3">
                            {onManage && (
                                <button className={secondary} onClick={onManage}>
                                    {m['shareLinks.manage']()}
                                </button>
                            )}
                            <button className={primary} onClick={onDismiss}>
                                {m['shareLinks.finish']()}
                            </button>
                        </div>
                    )}
                </div>
            </footer>
        </section>
    );
};
export default ShareLinkCreate;
