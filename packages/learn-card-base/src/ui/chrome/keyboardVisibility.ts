/**
 * Port of Ionic 8.7.2's keyboard controller (utils/keyboard/keyboard-controller.js), which
 * ion-footer used to drop its bottom safe-area padding while the native keyboard is up.
 *
 * Capacitor's Keyboard plugin fires `keyboardWillShow` / `keyboardWillHide` on window. When the
 * plugin resizes the web view, the hide is reported only once the resize container (the app root (`AppRoot`), or
 * the body) is back to the height it had before the keyboard opened, so the padding doesn't come
 * back while the page is still short.
 */

type KeyboardPlugin = { getResizeMode?: () => Promise<{ mode?: string } | undefined> };

type CapacitorGlobal = {
    isPluginAvailable?: (name: string) => boolean;
    Plugins?: { Keyboard?: KeyboardPlugin };
};

const getKeyboardPlugin = (): KeyboardPlugin | undefined => {
    const capacitor = (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor;
    return capacitor?.isPluginAvailable?.('Keyboard') ? capacitor.Plugins?.Keyboard : undefined;
};

const getResizeMode = async (): Promise<string | undefined> => {
    const plugin = getKeyboardPlugin();
    if (!plugin?.getResizeMode) return undefined;
    try {
        return (await plugin.getResizeMode())?.mode;
    } catch {
        // Ionic treats an unimplemented native method as "no plugin".
        return undefined;
    }
};

const getResizeContainer = (resizeMode: string | undefined): HTMLElement | null =>
    resizeMode === undefined || resizeMode === 'none'
        ? null
        : (document.querySelector<HTMLElement>('.app-root') ?? document.body);

/** Quiet time after the last container resize before a hide counts as settled. */
const SETTLE_MS = 150;

const getResizeContainerHeight = (resizeMode: string | undefined): number =>
    getResizeContainer(resizeMode)?.clientHeight ?? 0;

/**
 * Calls `onChange(visible)` on keyboard show and (resize-settled) hide. Returns a cleanup.
 *
 * The pre-keyboard height is captured on every keyboard presentation (`keyboardWillShow` while the
 * keyboard is closed), and on window resizes and orientation changes while it is closed, so a
 * rotation between two keyboard sessions doesn't leave the old height behind. If the screen rotates
 * while the keyboard is open, that height no longer applies: after `keyboardWillHide` the watcher
 * then waits for the container to stop resizing instead of waiting for the old height.
 */
export const watchKeyboardVisibility = (onChange: (visible: boolean) => void): (() => void) => {
    let disposed = false;
    let initialHeight: number | undefined;
    let keyboardOpen = false;
    let resizedWhileOpen = false;
    let resizeMode: string | undefined;
    let observer: ResizeObserver | undefined;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;

    const onShow = (): void => {
        if (!keyboardOpen) {
            initialHeight = getResizeContainerHeight(resizeMode);
            keyboardOpen = true;
            resizedWhileOpen = false;
        }
        observer?.disconnect();
        clearTimeout(settleTimer);
        onChange(true);
    };

    /**
     * `resize` also fires for the keyboard's own web view resize, so it can't tell a rotation apart.
     * It only refreshes the baseline while the keyboard is closed; while open it is ignored, and
     * `orientationchange` is what marks a rotation.
     */
    const onResize = (): void => {
        if (keyboardOpen) return;
        initialHeight = getResizeContainerHeight(resizeMode);
    };

    const onOrientationChange = (): void => {
        if (keyboardOpen) resizedWhileOpen = true;
        else initialHeight = getResizeContainerHeight(resizeMode);
    };

    const onHide = (): void => {
        keyboardOpen = false;
        const container = getResizeContainer(resizeMode);
        if (
            container === null ||
            initialHeight === 0 ||
            (!resizedWhileOpen && initialHeight === container.clientHeight) ||
            typeof ResizeObserver === 'undefined'
        ) {
            resizedWhileOpen = false;
            onChange(false);
            return;
        }
        observer?.disconnect();
        if (resizedWhileOpen) {
            resizedWhileOpen = false;
            // The pre-keyboard height belongs to the old orientation. Finish once the container
            // has gone SETTLE_MS without resizing (already settled counts too).
            const settle = (): void => {
                clearTimeout(settleTimer);
                settleTimer = setTimeout(() => {
                    observer?.disconnect();
                    if (!disposed && !keyboardOpen) onChange(false);
                }, SETTLE_MS);
            };
            observer = new ResizeObserver(settle);
            observer.observe(container);
            settle();
            return;
        }
        observer = new ResizeObserver(() => {
            if (container.clientHeight !== initialHeight) return;
            observer?.disconnect();
            if (!disposed) onChange(false);
        });
        observer.observe(container);
    };

    void getResizeMode().then(mode => {
        if (disposed) return;
        resizeMode = mode;
        window.addEventListener('keyboardWillShow', onShow);
        window.addEventListener('keyboardWillHide', onHide);
        window.addEventListener('resize', onResize);
        window.addEventListener('orientationchange', onOrientationChange);
    });

    return () => {
        disposed = true;
        observer?.disconnect();
        clearTimeout(settleTimer);
        window.removeEventListener('keyboardWillShow', onShow);
        window.removeEventListener('keyboardWillHide', onHide);
        window.removeEventListener('resize', onResize);
        window.removeEventListener('orientationchange', onOrientationChange);
    };
};
