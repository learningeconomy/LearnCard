import { QRCodeSVG } from 'qrcode.react';
import { useIsLoggedIn, useModal, useWallet, ModalTypes, redirectStore } from 'learn-card-base';
import { switchedProfileStore, walletStore } from 'learn-card-base/stores/walletStore';
import LearnCardBrandMark from '../../assets/images/lca-brandmark.png';
import LearnCardTextLogo from '../svgs/LearnCardTextLogo';
import { ShareCredentialsIllustration } from './ShareCredentialsIllustration';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router';
import { AppIcon } from 'learn-card-base/ui/icon';
import {
    checkmarkOutline,
    closeOutline,
    copyOutline,
    documentTextOutline,
    downloadOutline,
    qrCodeOutline,
    lockClosedOutline,
    bookmarkOutline,
} from 'learn-card-base/icons/ionicons';
import { Clipboard } from '@capacitor/clipboard';
import type {
    ShareLinkPublicContentView,
    ShareLinkPublicState,
    SharePayload,
    VC,
} from '@learncard/types';
import { getBespokeLearnCard } from 'learn-card-base/helpers/walletHelpers';
import {
    buildShareLinkUrl,
    decryptSharePayload,
    validateShareManifest,
} from 'learn-card-base/helpers/share-links';
import { isClrCredential, unwrapBoostCredential } from 'learn-card-base/helpers/credentialHelpers';
import * as m from '../../paraglide/messages.js';
import {
    findSavedSharePresentation,
    readShareAddress,
    SAVED_SHARE_METADATA_TYPE,
    shareWallet,
    verifyCredentialTree,
    verifySharedPresentation,
    type ProofState,
} from './shareLinkFlow';
import { ProofBadge, ShareLinkPreview } from './ShareLinkPreview';
import { downloadSharePdf } from './sharePdf';
import { downloadSharePresentation } from './shareDownload';
import { enterSharePrivacy } from './sharePrivacy';
import { ProtectedResumePreview } from './ProtectedResumePreview';
import { readProtectedResumeChunk } from './protectedResumeReader';
import {
    hasProtectedResumePdf,
    downloadProtectedResumePdf,
} from '../../helpers/resume-publishing/protectedPdf';
import {
    createVerificationBudget,
    boundedVerification,
    createClrVerificationSnapshot,
    createUnavailableClrVerificationSnapshot,
    type ClrVerificationSnapshot,
} from 'learn-card-base/helpers/credentials/clr/verification';
import {
    normalizeClrTranscriptDisplayModel,
    type ClrTranscriptDisplayModel,
    ClrTranscriptSurface,
} from 'learn-card-base/helpers/credentials/clr/renderer';
import { ClrRenderer } from '../clr-renderer/ClrRenderer';
import type { ClrEndorsementView } from '../clr-renderer/ClrChildEndorsements';
import { createClrEndorsementBatchLookup } from '../clr-renderer/clrChildEndorsementSharing';
import {
    createClrCertificationCheck,
    getClrCredentialVerifier,
} from '../clr-transcript/verifyClrCredential';
import { AppContent, AppHeader, AppPage, AppToolbar } from 'learn-card-base/ui/chrome';

type Ready = {
    payload: SharePayload;
    metadata: Extract<ShareLinkPublicState, { state: 'active' }>;
    receipt: string;
    clrEndorsementAccess: ShareLinkPublicContentView['clrEndorsementAccess'];
    endorsementEnvelopeIv?: string;
};
type ViewState =
    | 'loading'
    | 'passcode_required'
    | 'try_later'
    | 'incomplete'
    | 'expired'
    | 'stopped'
    | 'not_found'
    | 'error'
    | 'corrupt'
    | 'updated'
    | 'ready';

const secondaryButton =
    'inline-flex items-center justify-center gap-2 px-3 py-3 rounded-[20px] border border-grayscale-300 text-grayscale-700 text-sm font-medium hover:bg-grayscale-10 transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

const SAVE_AFTER_SIGN_IN_KEY = 'learncard:share-link:save-after-sign-in';
const PRIVATE_RETURN_KEY = 'learncard:share-link:private-return';
const PRIVATE_RETURN_TTL_MS = 15 * 60 * 1000;

const isPasscodeRejection = (error: unknown): boolean => {
    if (typeof error !== 'object' || error === null) return false;
    const candidate = error as { data?: { code?: string }; message?: string };
    return (
        candidate.data?.code === 'UNAUTHORIZED' ||
        candidate.message?.includes('share-link passcode required') === true
    );
};

const isRateLimited = (error: unknown): boolean =>
    typeof error === 'object' &&
    error !== null &&
    (error as { data?: { code?: string } }).data?.code === 'TOO_MANY_REQUESTS';

const ShareLinkViewerContent = ({ id }: { id: string }) => {
    enterSharePrivacy();
    const location = useLocation();
    const navigate = useNavigate();
    const { hash } = location;
    const isLoggedIn = useIsLoggedIn();
    const { initWallet } = useWallet();
    const [state, setState] = useState<ViewState>('loading');
    const [ready, setReady] = useState<Ready>();
    const [attempt, setAttempt] = useState(0);
    const [proofs, setProofs] = useState<ProofState[]>([]);
    const [holder, setHolder] = useState<ProofState>('checking');
    const [verificationAttempt, setVerificationAttempt] = useState(0);
    const [clrVerifications, setClrVerifications] = useState<
        Record<number, ClrVerificationSnapshot>
    >({});
    const clrModels = useMemo(() => {
        const models = new Map<
            number,
            {
                model: ClrTranscriptDisplayModel;
                boost: VC;
                certifiedWrapper?: VC;
                pending: ClrVerificationSnapshot;
            }
        >();
        ready?.payload.presentation.verifiableCredential.forEach((credential, index) => {
            const inner = unwrapBoostCredential(credential);
            if (inner && isClrCredential(inner)) {
                const model = normalizeClrTranscriptDisplayModel(inner);
                const certifiedWrapper = inner === credential ? undefined : credential;
                models.set(index, {
                    model,
                    boost: inner,
                    certifiedWrapper,
                    pending: createClrVerificationSnapshot(model.canonical, !!certifiedWrapper),
                });
            }
        });
        return models;
    }, [ready]);
    const [link, setLink] = useState('');
    const { newModal, closeModal } = useModal({
        desktop: ModalTypes.Center,
        mobile: ModalTypes.Center,
    });
    const [copyState, setCopyState] = useState<'idle' | 'copying' | 'copied'>('idle');
    const [downloading, setDownloading] = useState(false);
    const [pdfDownloading, setPdfDownloading] = useState(false);
    const [actionError, setActionError] = useState<'copy' | 'download' | 'try_later'>();
    const [passcode, setPasscode] = useState('');
    const [submittedPasscode, setSubmittedPasscode] = useState<string>();
    const endorsementView = useMemo<ClrEndorsementView | undefined>(() => {
        if (!ready) return;
        const { contentVersion } = ready.payload;
        const { endorsementEnvelopeIv } = ready;
        let access = ready.clrEndorsementAccess;
        let renewal: Promise<string | undefined> | undefined;
        const getAccessToken =
            access &&
            (async (rejectedToken?: string): Promise<string | undefined> => {
                if (renewal) return renewal;
                if (
                    access &&
                    access.token !== rejectedToken &&
                    access.expiresAt > Date.now() + 15_000
                )
                    return access.token;
                renewal = getBespokeLearnCard('a')
                    .then(wallet =>
                        shareWallet(wallet).invoke.getShareLinkContent(id, submittedPasscode)
                    )
                    .then(content => {
                        if (
                            content.id !== id ||
                            content.contentVersion !== contentVersion ||
                            (content.clrEndorsementsBound ? content.envelope.iv : undefined) !==
                                endorsementEnvelopeIv ||
                            !content.clrEndorsementAccess
                        )
                            throw new Error(
                                'The shared credential or its endorsement access changed'
                            );
                        access = content.clrEndorsementAccess;
                        return access.token;
                    })
                    .finally(() => {
                        renewal = undefined;
                    });
                return renewal;
            });
        return {
            kind: 'shared',
            access: {
                share: {
                    kind: 'managed',
                    id,
                    contentVersion,
                    ...(endorsementEnvelopeIv && { envelopeIv: endorsementEnvelopeIv }),
                },
                linkSecret: endorsementEnvelopeIv
                    ? `${hash.slice(1)}:${endorsementEnvelopeIv}`
                    : hash.slice(1),
                passcode: submittedPasscode,
                getAccessToken,
                getBatches: createClrEndorsementBatchLookup(
                    Array.from(clrModels.values(), clr => clr.model.canonical)
                ),
            },
        };
    }, [id, hash, ready, submittedPasscode, clrModels]);
    const [passcodeError, setPasscodeError] = useState(false);
    const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
    const saveButtonRef = useRef<HTMLButtonElement>(null);
    const destinationButtonRef = useRef<HTMLButtonElement>(null);
    const restoreSaveFocus = useRef(false);
    const visible = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (saveState !== 'saved' && saveState !== 'error') return;
        const ownedFocus = restoreSaveFocus.current;
        restoreSaveFocus.current = false;
        // Do not take focus back if the user moved to another control while saving.
        if (ownedFocus && document.activeElement === document.body) {
            (saveState === 'saved' ? destinationButtonRef.current : saveButtonRef.current)?.focus({
                preventScroll: true,
            });
        }
    }, [saveState]);
    const acknowledged = useRef(new Set<string>());
    const currentReady = useRef(ready);
    currentReady.current = ready;
    const protectedResume = ready?.payload.selection
        .map(
            ({ credentialIndex }) =>
                ready.payload.presentation.verifiableCredential[credentialIndex]
        )
        .find(credential => hasProtectedResumePdf(credential));

    const invalidate = useCallback((next: ViewState) => {
        currentReady.current = undefined;
        setReady(undefined);
        setProofs([]);
        setHolder('checking');
        setState(next);
    }, []);

    // Re-authorize cached plaintext before a deliberate download. Metadata and
    // the content snapshot must both still describe the version we decrypted.
    const ensureCurrent = useCallback(
        async (checkContent = true): Promise<boolean> => {
            const snapshot = currentReady.current;
            if (!snapshot) return false;
            const expired = () =>
                snapshot.metadata.expiresAt !== null &&
                Date.parse(snapshot.metadata.expiresAt) <= Date.now();
            if (expired()) {
                invalidate('expired');
                return false;
            }
            try {
                const wallet = shareWallet(await getBespokeLearnCard('a'));
                const metadata = await wallet.invoke.resolveShareLink(id, submittedPasscode);
                if (currentReady.current !== snapshot) return false;
                if (metadata.state !== 'active') {
                    invalidate(metadata.state);
                    return false;
                }
                if (metadata.contentVersion !== snapshot.metadata.contentVersion) {
                    invalidate('updated');
                    return false;
                }
                if (checkContent) {
                    const content = await wallet.invoke.getShareLinkContent(id, submittedPasscode);
                    if (currentReady.current !== snapshot) return false;
                    if (
                        content.id !== id ||
                        content.contentVersion !== snapshot.metadata.contentVersion
                    ) {
                        invalidate('updated');
                        return false;
                    }
                }
                if (
                    expired() ||
                    (metadata.expiresAt !== null && Date.parse(metadata.expiresAt) <= Date.now())
                ) {
                    invalidate('expired');
                    return false;
                }
                return currentReady.current === snapshot;
            } catch (error) {
                if (currentReady.current === snapshot)
                    invalidate(
                        isRateLimited(error)
                            ? 'try_later'
                            : isPasscodeRejection(error)
                              ? 'passcode_required'
                              : 'error'
                    );
                return false;
            }
        },
        [id, submittedPasscode, invalidate]
    );

    const fetchProtectedChunk = useCallback(
        async (request: Parameters<typeof readProtectedResumeChunk>[0]) => {
            const snapshot = currentReady.current;
            if (
                !snapshot ||
                request.id !== id ||
                request.contentVersion !== snapshot.metadata.contentVersion
            )
                throw new Error('Resume unavailable');
            const chunk = await readProtectedResumeChunk(request, submittedPasscode);
            if (currentReady.current !== snapshot) throw new Error('Resume unavailable');
            return chunk;
        },
        [id, submittedPasscode]
    );

    useEffect(() => {
        if (!ready || state !== 'ready') return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const scheduleExpiry = () => {
            if (ready.metadata.expiresAt === null) return;
            const remaining = Date.parse(ready.metadata.expiresAt) - Date.now();
            if (remaining <= 0) {
                invalidate('expired');
                return;
            }
            timer = setTimeout(scheduleExpiry, Math.min(remaining, 2147483647));
        };
        scheduleExpiry();
        const checkVisible = () => {
            if (document.visibilityState === 'visible') void ensureCurrent(false);
        };
        document.addEventListener('visibilitychange', checkVisible);
        return () => {
            if (timer) clearTimeout(timer);
            document.removeEventListener('visibilitychange', checkVisible);
        };
    }, [ready, state, ensureCurrent, invalidate]);

    useEffect(() => {
        enterSharePrivacy();
        let cancelled = false;
        currentReady.current = undefined;
        setReady(undefined);
        setState('loading');
        setProofs([]);
        setHolder('checking');
        setLink('');
        setSaveState('idle');
        restoreSaveFocus.current = false;
        setCopyState('idle');
        setActionError(undefined);
        if (!hash && id) {
            try {
                const saved = JSON.parse(sessionStorage.getItem(PRIVATE_RETURN_KEY) ?? 'null');
                if (
                    saved?.id === id &&
                    typeof saved.hash === 'string' &&
                    typeof saved.createdAt === 'number' &&
                    Date.now() - saved.createdAt <= PRIVATE_RETURN_TTL_MS &&
                    readShareAddress(id, saved.hash)
                ) {
                    sessionStorage.removeItem(PRIVATE_RETURN_KEY);
                    navigate({ pathname: location.pathname, hash: saved.hash }, { replace: true });
                    return () => {
                        cancelled = true;
                    };
                }
                if (
                    saved?.id === id ||
                    typeof saved?.createdAt !== 'number' ||
                    Date.now() - saved.createdAt > PRIVATE_RETURN_TTL_MS
                )
                    sessionStorage.removeItem(PRIVATE_RETURN_KEY);
            } catch {
                // A private return is optional; a malformed entry cannot grant access.
            }
        }
        const address = readShareAddress(id, hash);
        if (!address) {
            setState('incomplete');
            return () => {
                cancelled = true;
            };
        }
        try {
            // Rebuild the full private link (fragment included) only for a
            // deliberate copy gesture; it is never rendered or logged.
            setLink(buildShareLinkUrl(window.location.host, id, address.key));
        } catch {
            setLink('');
        }
        const load = async () => {
            try {
                // Anonymous configured client: no account/key lookup or sign-in prerequisite.
                const wallet = shareWallet(await getBespokeLearnCard('a'));
                const metadata = await wallet.invoke.resolveShareLink(id, submittedPasscode);
                if (cancelled) return;
                if (metadata.state === 'passcode_required') {
                    setPasscodeError(previous => previous || Boolean(submittedPasscode));
                    setState('passcode_required');
                    return;
                }
                if (metadata.state === 'try_later') {
                    setState('try_later');
                    return;
                }
                if (metadata.state !== 'active') {
                    setState(metadata.state);
                    return;
                }
                let content: Awaited<ReturnType<typeof wallet.invoke.getShareLinkContent>>;
                try {
                    content = await wallet.invoke.getShareLinkContent(id, submittedPasscode);
                } catch (error) {
                    if (!cancelled && isRateLimited(error)) {
                        setState('try_later');
                        return;
                    }
                    if (!cancelled && submittedPasscode && isPasscodeRejection(error)) {
                        setPasscodeError(true);
                        setSubmittedPasscode(undefined);
                        setState('passcode_required');
                        return;
                    }
                    throw error;
                }
                if (cancelled) return;
                try {
                    if (content.id !== id || content.contentVersion !== metadata.contentVersion)
                        throw new Error('version');
                    const plaintext = await decryptSharePayload({
                        shareId: id,
                        contentVersion: content.contentVersion,
                        key: address.key,
                        envelope: content.envelope,
                    });
                    const validated = validateShareManifest(plaintext, {
                        shareId: id,
                        contentVersion: content.contentVersion,
                    });
                    if (
                        !validated.ok ||
                        validated.manifest.selection.length !== metadata.selectedCount
                    )
                        throw new Error('manifest');
                    if (cancelled) return;
                    const payload = validated.manifest;
                    const members = payload.presentation.verifiableCredential;
                    setReady({
                        payload,
                        metadata,
                        receipt: content.receipt,
                        clrEndorsementAccess: content.clrEndorsementAccess,
                        endorsementEnvelopeIv: content.clrEndorsementsBound
                            ? content.envelope.iv
                            : undefined,
                    });
                    setProofs(members.map(() => 'checking'));
                    setState('ready');
                } catch {
                    if (!cancelled) setState('corrupt');
                }
            } catch {
                if (!cancelled) setState('error');
            }
        };
        void load();
        return () => {
            cancelled = true;
            currentReady.current = undefined;
        };
    }, [id, hash, attempt, submittedPasscode, navigate, location.pathname]);

    useEffect(() => {
        if (!ready || state !== 'ready') return;
        let cancelled = false;
        const budget = createVerificationBudget();
        const members = ready.payload.presentation.verifiableCredential;
        setProofs(members.map(() => 'checking'));
        setHolder('checking');
        setClrVerifications(
            Object.fromEntries([...clrModels].map(([index, { pending }]) => [index, pending]))
        );
        const verify = async (): Promise<void> => {
            try {
                const wallet = shareWallet(
                    await boundedVerification(getBespokeLearnCard('a'), budget)
                );
                if (cancelled) return;
                void verifySharedPresentation(wallet, ready.payload, budget).then(result => {
                    if (!cancelled) setHolder(result);
                });
                for (let index = 0; index < members.length; index++) {
                    if (cancelled) return;
                    const clr = clrModels.get(index);
                    const verifyClr = clr
                        ? await boundedVerification(getClrCredentialVerifier(), budget).catch(
                              () => undefined
                          )
                        : undefined;
                    if (cancelled) return;
                    if (clr && !verifyClr) {
                        setProofs(previous =>
                            previous.map((value, i) => (i === index ? 'unavailable' : value))
                        );
                        setClrVerifications(previous => ({
                            ...previous,
                            [index]: createUnavailableClrVerificationSnapshot(
                                clr.model.canonical,
                                !!clr.certifiedWrapper
                            ),
                        }));
                        continue;
                    }
                    const result = await verifyCredentialTree(
                        verifyClr ?? (value => wallet.invoke.verifyCredential(value)),
                        clr?.boost ?? members[index],
                        budget,
                        snapshot => {
                            if (!cancelled)
                                setClrVerifications(previous => ({
                                    ...previous,
                                    [index]: snapshot,
                                }));
                        },
                        clr?.certifiedWrapper && createClrCertificationCheck(clr.certifiedWrapper)
                    );
                    if (!cancelled)
                        setProofs(previous =>
                            previous.map((value, i) => (i === index ? result : value))
                        );
                }
            } catch {
                if (!cancelled) {
                    setHolder('unavailable');
                    setProofs(members.map(() => 'unavailable'));
                    setClrVerifications(
                        Object.fromEntries(
                            [...clrModels].map(([index, { model, certifiedWrapper }]) => [
                                index,
                                createUnavailableClrVerificationSnapshot(
                                    model.canonical,
                                    !!certifiedWrapper
                                ),
                            ])
                        )
                    );
                }
            }
        };
        void verify();
        return () => {
            cancelled = true;
            budget.cancel();
        };
    }, [ready, state, clrModels, verificationAttempt]);

    useEffect(() => {
        if (state !== 'ready' || !ready || !visible.current) return;
        const receipt = ready.receipt;
        let disposed = false;
        let pending = false;
        let frame = 0;
        let intersecting = false;
        const schedule = () => {
            if (disposed || pending || !intersecting) return;
            if (document.visibilityState !== 'visible' || acknowledged.current.has(receipt)) return;
            pending = true;
            frame = requestAnimationFrame(() => {
                pending = false;
                if (
                    disposed ||
                    !intersecting ||
                    document.visibilityState !== 'visible' ||
                    acknowledged.current.has(receipt)
                )
                    return;
                acknowledged.current.add(receipt);
                void getBespokeLearnCard('a')
                    .then(wallet => {
                        if (!disposed) return wallet.invoke.acknowledgeShareLinkView(receipt);
                    })
                    .catch(() => {
                        // No new receipt or content fetch on an acknowledgement failure.
                    });
            });
        };
        const observer = new IntersectionObserver(entries => {
            intersecting = entries.some(entry => entry.isIntersecting);
            schedule();
        });
        observer.observe(visible.current);
        document.addEventListener('visibilitychange', schedule);
        return () => {
            disposed = true;
            observer.disconnect();
            if (frame) cancelAnimationFrame(frame);
            frame = 0;
            document.removeEventListener('visibilitychange', schedule);
        };
    }, [ready, state]);

    const proofRecord = useMemo(
        () =>
            Object.fromEntries(proofs.map((value, index) => [index, value])) as Record<
                number,
                ProofState
            >,
        [proofs]
    );

    const copyLink = async () => {
        if (!link || copyState === 'copying') return;
        setCopyState('copying');
        setActionError(undefined);
        try {
            await Clipboard.write({ string: link });
            setCopyState('copied');
        } catch {
            setCopyState('idle');
            setActionError('copy');
        }
    };

    const download = async () => {
        if (!ready || downloading) return;
        setDownloading(true);
        setActionError(undefined);
        try {
            if (!(await ensureCurrent())) return;
            downloadSharePresentation(ready.payload, ready.metadata.title);
        } catch (error) {
            setActionError(isRateLimited(error) ? 'try_later' : 'download');
        } finally {
            setDownloading(false);
        }
    };

    const downloadPdf = async () => {
        if (!ready || !visible.current || pdfDownloading) return;
        setPdfDownloading(true);
        setActionError(undefined);
        try {
            if (protectedResume) {
                await downloadProtectedResumePdf(
                    protectedResume,
                    ready.metadata.title,
                    () => ensureCurrent(false),
                    fetchProtectedChunk
                );
            } else {
                await downloadSharePdf(visible.current, ready.metadata.title);
            }
        } catch (error) {
            setActionError(isRateLimited(error) ? 'try_later' : 'download');
        } finally {
            setPdfDownloading(false);
        }
    };

    const saveToLearnCard = useCallback(async () => {
        if (!ready || !isLoggedIn || saveState === 'saving' || saveState === 'saved') return;
        restoreSaveFocus.current = document.activeElement === saveButtonRef.current;
        setSaveState('saving');
        try {
            const wallet = shareWallet(await initWallet());
            const profile = await wallet.invoke.getProfile();
            if (!profile?.profileId) throw new Error('profile');
            const alreadySaved = await findSavedSharePresentation(
                wallet,
                await wallet.invoke.getReceivedPresentations(),
                ready.payload,
                profile.profileId
            );
            if (currentReady.current !== ready) return;
            if (alreadySaved) {
                setSaveState('saved');
                return;
            }
            const pendingSave = await findSavedSharePresentation(
                wallet,
                await wallet.invoke.getIncomingPresentations(),
                ready.payload,
                profile.profileId
            );
            if (currentReady.current !== ready) return;
            if (pendingSave) {
                if (!(await wallet.invoke.acceptPresentation(pendingSave.uri)))
                    throw new Error('accept');
                if (currentReady.current === ready) setSaveState('saved');
                return;
            }
            const savedMetadata = {
                type: SAVED_SHARE_METADATA_TYPE,
                shareId: ready.payload.shareId,
                title: ready.metadata.title,
                ...(ready.metadata.note ? { note: ready.metadata.note } : {}),
                sharer: {
                    profileId: ready.payload.sharer.profileId,
                    displayName: ready.metadata.sharer.displayName,
                },
            };
            const uri = await wallet.invoke.sendPresentation(
                profile.profileId,
                ready.payload.presentation,
                savedMetadata,
                true
            );
            if (!(await wallet.invoke.acceptPresentation(uri))) throw new Error('accept');
            if (currentReady.current === ready) setSaveState('saved');
        } catch {
            if (currentReady.current === ready) setSaveState('error');
        }
    }, [initWallet, isLoggedIn, ready, saveState]);

    useEffect(() => {
        if (!ready || !isLoggedIn || saveState !== 'idle') return;
        let cancelled = false;
        void initWallet()
            .then(async rawWallet => {
                const wallet = shareWallet(rawWallet);
                const profile = await wallet.invoke.getProfile();
                if (!profile?.profileId || cancelled) return;
                const saved = await findSavedSharePresentation(
                    wallet,
                    await wallet.invoke.getReceivedPresentations(),
                    ready.payload,
                    profile.profileId
                );
                if (!cancelled && saved) setSaveState('saved');
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [initWallet, isLoggedIn, ready, saveState]);

    useEffect(() => {
        if (!id || !ready || !isLoggedIn || saveState !== 'idle') return;

        try {
            if (sessionStorage.getItem(SAVE_AFTER_SIGN_IN_KEY) !== id) return;
            sessionStorage.removeItem(SAVE_AFTER_SIGN_IN_KEY);
            void saveToLearnCard();
        } catch {
            // Storage can be unavailable in hardened browsers. The manual save
            // action remains available after sign-in in that case.
        }
    }, [id, isLoggedIn, ready, saveState, saveToLearnCard]);

    const stateCopy = {
        loading: [m['shareLinks.opening'](), m['shareLinks.openingHint']()],
        passcode_required: [
            m['shareLinks.passcodeRequired'](),
            m['shareLinks.passcodeRequiredHint'](),
        ],
        try_later: [m['shareLinks.tryLater'](), m['shareLinks.tryLaterHint']()],
        incomplete: [m['shareLinks.incomplete'](), m['shareLinks.incompleteHint']()],
        expired: [m['shareLinks.expired'](), m['shareLinks.askNew']()],
        stopped: [m['shareLinks.stopped'](), m['shareLinks.askNew']()],
        not_found: [m['shareLinks.notFound'](), m['shareLinks.askNew']()],
        error: [m['shareLinks.connection'](), m['shareLinks.error']()],
        corrupt: [m['shareLinks.corrupt'](), m['shareLinks.incompleteHint']()],
        updated: [m['resumePublishing.updated'](), m['resumePublishing.updatedHint']()],
        ready: ['', ''],
    }[state];
    return (
        <AppPage className="sentry-block ph-no-capture font-poppins" data-html2canvas-ignore>
            <AppHeader className="ion-no-border border-b border-grayscale-200">
                <AppToolbar style={{ '--background': 'white' }}>
                    <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between gap-4 text-xs font-medium text-grayscale-600">
                        <a
                            href="/login"
                            aria-label="LearnCard"
                            rel="noreferrer"
                            className="flex items-center gap-2.5 shrink-0 rounded-sm text-grayscale-900 transition-opacity hover:opacity-70 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                            <img
                                src={LearnCardBrandMark}
                                alt=""
                                className="h-8 w-8 sm:h-9 sm:w-9 object-contain"
                            />
                            <LearnCardTextLogo className="w-28 sm:w-40 h-auto" />
                        </a>
                        <div className="flex items-center gap-4">
                            <span className="hidden sm:flex items-center gap-2 text-right">
                                <AppIcon icon={lockClosedOutline} className="shrink-0" />
                                {m['shareLinks.sharedCredentials']()}
                            </span>
                            <a
                                href="/login"
                                rel="noreferrer"
                                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-[20px] border border-grayscale-300 px-4 py-3 text-sm font-medium text-grayscale-700 transition-colors hover:bg-grayscale-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
                            >
                                <span>{m['shareLinks.close']()}</span>
                                <AppIcon
                                    icon={closeOutline}
                                    aria-hidden="true"
                                    className="h-4 w-4 shrink-0"
                                />
                            </a>
                        </div>
                    </div>
                </AppToolbar>
            </AppHeader>
            <AppContent>
                <main className="bg-grayscale-100 text-grayscale-900 min-h-full">
                    <div className="max-w-3xl mx-auto px-5 py-8 md:py-14 space-y-v3-5">
                        {state !== 'ready' || !ready ? (
                            <section
                                role="status"
                                className="bg-white rounded-[20px] p-8 md:p-12 text-center space-y-v3-4"
                            >
                                <span className="inline-flex p-4 rounded-2xl bg-grayscale-100 text-grayscale-600">
                                    <AppIcon
                                        icon={
                                            state === 'loading'
                                                ? documentTextOutline
                                                : lockClosedOutline
                                        }
                                        className="w-7 h-7"
                                    />
                                </span>
                                <h1 className="text-xl font-semibold">{stateCopy[0]}</h1>
                                <p className="text-sm text-grayscale-600 leading-relaxed">
                                    {stateCopy[1]}
                                </p>
                                {state === 'loading' && (
                                    <div
                                        aria-hidden
                                        className="mx-auto h-5 w-5 rounded-full border-2 border-grayscale-300 border-t-grayscale-900 animate-spin"
                                    />
                                )}
                                {state === 'try_later' && (
                                    <button
                                        type="button"
                                        onClick={() => setAttempt(value => value + 1)}
                                        className={secondaryButton}
                                    >
                                        {m['shareLinks.retry']()}
                                    </button>
                                )}
                                {state === 'passcode_required' && (
                                    <form
                                        className="mx-auto max-w-sm space-y-v3-4 text-left"
                                        onSubmit={event => {
                                            event.preventDefault();
                                            if (passcode.length < 4) return;
                                            setPasscodeError(false);
                                            setSubmittedPasscode(passcode);
                                            setAttempt(value => value + 1);
                                        }}
                                    >
                                        <label className="block text-xs font-medium text-grayscale-700">
                                            {m['shareLinks.passcodeLabel']()}
                                            <input
                                                autoFocus
                                                type="password"
                                                minLength={4}
                                                maxLength={64}
                                                autoComplete="current-password"
                                                value={passcode}
                                                onChange={event => {
                                                    setPasscode(event.target.value);
                                                    setPasscodeError(false);
                                                }}
                                                className="mt-2 w-full rounded-xl border border-grayscale-300 bg-white px-4 py-3 text-sm text-grayscale-900 placeholder:text-grayscale-400 focus:border-transparent focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                                                placeholder={m['shareLinks.passcodeLabel']()}
                                            />
                                        </label>
                                        {passcodeError && (
                                            <p role="alert" className="text-sm text-red-700">
                                                {m['shareLinks.passcodeIncorrect']()}
                                            </p>
                                        )}
                                        <button
                                            type="submit"
                                            disabled={passcode.length < 4}
                                            className="w-full rounded-[20px] bg-grayscale-900 px-5 py-3 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                                        >
                                            {m['shareLinks.unlock']()}
                                        </button>
                                    </form>
                                )}
                                {state === 'error' && (
                                    <button
                                        className="px-5 py-3 rounded-[20px] bg-grayscale-900 text-white text-sm"
                                        onClick={() => setAttempt(value => value + 1)}
                                    >
                                        {m['shareLinks.retry']()}
                                    </button>
                                )}
                            </section>
                        ) : (
                            <>
                                <div ref={visible}>
                                    <ShareLinkPreview
                                        summaryIllustration={<ShareCredentialsIllustration />}
                                        payload={ready.payload}
                                        title={ready.metadata.title}
                                        note={ready.metadata.note}
                                        sharerName={ready.metadata.sharer.displayName}
                                        sharerAvatar={ready.metadata.sharer.avatar}
                                        sharedAt={ready.metadata.createdAt}
                                        expiresAt={ready.metadata.expiresAt}
                                        proofs={proofRecord}
                                        showOriginal
                                        showCustomCredentialDetails={(_credential, index) =>
                                            clrModels.has(index)
                                        }
                                        renderCredential={(credential, index, proof) => {
                                            const clr = clrModels.get(index);
                                            if (clr)
                                                return (
                                                    <ClrRenderer
                                                        model={clr.model}
                                                        boost={clr.boost}
                                                        options={{
                                                            viewer: 'employer',
                                                            surface: ClrTranscriptSurface.Full,
                                                        }}
                                                        verification={
                                                            clrVerifications[index] ?? clr.pending
                                                        }
                                                        endorsementView={endorsementView}
                                                        onRetryVerification={() =>
                                                            setVerificationAttempt(
                                                                value => value + 1
                                                            )
                                                        }
                                                    />
                                                );
                                            return hasProtectedResumePdf(credential) ? (
                                                <ProtectedResumePreview
                                                    credential={credential}
                                                    onDownload={downloadPdf}
                                                    downloading={pdfDownloading}
                                                    proof={
                                                        proof ? (
                                                            <ProofBadge state={proof} />
                                                        ) : undefined
                                                    }
                                                />
                                            ) : undefined;
                                        }}
                                        summaryExtra={
                                            <>
                                                <section
                                                    data-share-export-exclude
                                                    className="pt-4 border-t border-grayscale-100 space-y-v3-3"
                                                >
                                                    <div className="flex items-start gap-3">
                                                        <AppIcon
                                                            icon={bookmarkOutline}
                                                            className="mt-0.5 text-grayscale-600 shrink-0"
                                                        />
                                                        <p className="text-xs text-grayscale-500 leading-relaxed">
                                                            {m['shareLinks.saveHint']()}
                                                        </p>
                                                    </div>
                                                    {isLoggedIn && saveState === 'saved' ? (
                                                        <div
                                                            role="status"
                                                            className="flex flex-col gap-4 text-sm text-grayscale-700"
                                                        >
                                                            <div className="space-y-1">
                                                                <p>
                                                                    {m[
                                                                        'shareLinks.savedCollectionStatus'
                                                                    ]()}
                                                                </p>
                                                                <p>
                                                                    {m[
                                                                        'shareLinks.savedCollectionDestination'
                                                                    ]()}
                                                                </p>
                                                            </div>
                                                            <button
                                                                ref={destinationButtonRef}
                                                                type="button"
                                                                onClick={() =>
                                                                    navigate(
                                                                        '/privacy-and-data?view=saved'
                                                                    )
                                                                }
                                                                className="w-full rounded-[20px] bg-grayscale-900 px-5 py-3 text-sm font-medium text-white transition-opacity hover:opacity-90"
                                                            >
                                                                {m[
                                                                    'shareLinks.viewSavedCollections'
                                                                ]()}
                                                            </button>
                                                        </div>
                                                    ) : isLoggedIn ? (
                                                        <button
                                                            ref={saveButtonRef}
                                                            type="button"
                                                            onClick={() => void saveToLearnCard()}
                                                            disabled={saveState === 'saving'}
                                                            className="w-full rounded-[20px] bg-grayscale-900 px-5 py-3 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                                                        >
                                                            {saveState === 'saving'
                                                                ? m[
                                                                      'shareLinks.savingToLearnCard'
                                                                  ]()
                                                                : m['shareLinks.saveToLearnCard']()}
                                                        </button>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                if (!id) return;
                                                                try {
                                                                    sessionStorage.setItem(
                                                                        SAVE_AFTER_SIGN_IN_KEY,
                                                                        id
                                                                    );
                                                                    sessionStorage.setItem(
                                                                        PRIVATE_RETURN_KEY,
                                                                        JSON.stringify({
                                                                            id,
                                                                            hash,
                                                                            createdAt: Date.now(),
                                                                        })
                                                                    );
                                                                } catch {
                                                                    // Storage may be unavailable in hardened browsers.
                                                                }
                                                                // The persisted auth redirect contains only the public
                                                                // route. The decryption key stays in this tab's session.
                                                                redirectStore.set.authRedirect(
                                                                    location.pathname
                                                                );
                                                                navigate('/login');
                                                            }}
                                                            className="block w-full rounded-[20px] bg-grayscale-900 px-5 py-3 text-center text-sm font-medium text-white transition-opacity hover:opacity-90"
                                                        >
                                                            {m['shareLinks.signInToSave']()}
                                                        </button>
                                                    )}
                                                    {saveState === 'error' && (
                                                        <p
                                                            role="alert"
                                                            className="text-sm text-red-700"
                                                        >
                                                            {m['shareLinks.saveError']()}
                                                        </p>
                                                    )}
                                                </section>
                                                <div className="pt-4 border-t border-grayscale-100 space-y-v3-2">
                                                    <p className="text-xs font-medium text-grayscale-700">
                                                        {m['shareLinks.presentationProof']()}
                                                    </p>
                                                    <ProofBadge state={holder} />
                                                    <p className="text-xs text-grayscale-500 leading-relaxed">
                                                        {m['shareLinks.proofHint']()}
                                                    </p>
                                                </div>
                                                <section
                                                    data-share-export-exclude
                                                    className="pt-4 border-t border-grayscale-100 space-y-v3-3"
                                                >
                                                    <p className="text-xs text-grayscale-500 leading-relaxed">
                                                        {m['shareLinks.downloadHint']()}
                                                    </p>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
                                                        <button
                                                            type="button"
                                                            className={secondaryButton}
                                                            disabled={
                                                                !link || copyState === 'copying'
                                                            }
                                                            onClick={() => void copyLink()}
                                                        >
                                                            <AppIcon
                                                                icon={
                                                                    copyState === 'copied'
                                                                        ? checkmarkOutline
                                                                        : copyOutline
                                                                }
                                                            />
                                                            {copyState === 'copied'
                                                                ? m['shareLinks.copied']()
                                                                : copyState === 'copying'
                                                                  ? m['shareLinks.copying']()
                                                                  : m['shareLinks.copy']()}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className={secondaryButton}
                                                            disabled={downloading}
                                                            onClick={() => void download()}
                                                        >
                                                            <AppIcon icon={downloadOutline} />
                                                            {downloading
                                                                ? m['shareLinks.downloading']()
                                                                : m['shareLinks.download']()}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className={secondaryButton}
                                                            disabled={!link}
                                                            onClick={() =>
                                                                newModal(
                                                                    <div
                                                                        className="sentry-block ph-no-capture bg-white p-6 font-poppins text-grayscale-900 text-center space-y-v3-5"
                                                                        data-html2canvas-ignore
                                                                    >
                                                                        <h2 className="text-xl font-semibold wrap-break-word">
                                                                            {ready.metadata.title}
                                                                        </h2>
                                                                        <QRCodeSVG
                                                                            value={link}
                                                                            size={256}
                                                                            level="M"
                                                                            includeMargin
                                                                            bgColor="#FFFFFF"
                                                                            fgColor="#18224E"
                                                                            role="img"
                                                                            aria-label={m[
                                                                                'shareLinks.qrLabel'
                                                                            ]()}
                                                                            className="mx-auto h-auto max-w-full"
                                                                        />
                                                                        <p className="text-sm text-grayscale-600">
                                                                            {m[
                                                                                'shareLinks.qrHint'
                                                                            ]()}
                                                                        </p>
                                                                        <button
                                                                            type="button"
                                                                            className="rounded-[20px] bg-grayscale-900! text-white! px-5 py-3 text-sm font-medium"
                                                                            onClick={closeModal}
                                                                        >
                                                                            {m[
                                                                                'shareLinks.close'
                                                                            ]()}
                                                                        </button>
                                                                    </div>
                                                                )
                                                            }
                                                        >
                                                            <AppIcon icon={qrCodeOutline} />
                                                            {m['shareLinks.showQr']()}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className={secondaryButton}
                                                            disabled={pdfDownloading}
                                                            onClick={() => void downloadPdf()}
                                                        >
                                                            <AppIcon icon={downloadOutline} />
                                                            {pdfDownloading
                                                                ? m['shareLinks.preparingPdf']()
                                                                : protectedResume
                                                                  ? m[
                                                                        'resumePublishing.downloadExact'
                                                                    ]()
                                                                  : m['shareLinks.downloadPdf']()}
                                                        </button>
                                                    </div>
                                                    {actionError && (
                                                        <p
                                                            role="alert"
                                                            className="text-sm text-red-700"
                                                        >
                                                            {actionError === 'try_later'
                                                                ? m['shareLinks.tryLaterHint']()
                                                                : actionError === 'copy'
                                                                  ? m['shareLinks.copyError']()
                                                                  : m['shareLinks.downloadError']()}
                                                        </p>
                                                    )}
                                                </section>
                                            </>
                                        }
                                    />
                                </div>
                                <p className="text-center text-xs text-grayscale-500 px-4 leading-relaxed">
                                    {protectedResume
                                        ? m['resumePublishing.limits']()
                                        : m['shareLinks.recipientHint']()}
                                </p>
                            </>
                        )}
                    </div>
                </main>
            </AppContent>
        </AppPage>
    );
};

// Discard private link state and in-flight save results when the route or
// active account changes, including organization/profile switches.
const ShareLinkViewer = () => {
    const { id } = useParams() as { id: string };
    const isLoggedIn = useIsLoggedIn();
    const wallet = walletStore.use.wallet();
    const switchedDid = switchedProfileStore.use.switchedDid();
    // Login state is restored before the wallet. Do not accept a passcode in a
    // viewer that would be discarded when that wallet supplies its identity.
    if (isLoggedIn && !wallet) {
        return (
            <AppPage className="sentry-block ph-no-capture font-poppins">
                <AppContent>
                    <main className="min-h-full bg-grayscale-100 px-5 py-14 text-center">
                        <section role="status" className="mx-auto max-w-3xl space-y-4">
                            <h1 className="text-xl font-semibold text-grayscale-900">
                                {m['shareLinks.opening']()}
                            </h1>
                            <p className="text-sm text-grayscale-600">
                                {m['shareLinks.openingHint']()}
                            </p>
                        </section>
                    </main>
                </AppContent>
            </AppPage>
        );
    }
    const account = isLoggedIn ? `${wallet?.id.did() ?? ''}:${switchedDid ?? ''}` : 'anonymous';
    return <ShareLinkViewerContent key={`${id}:${account}`} id={id} />;
};

export default ShareLinkViewer;
