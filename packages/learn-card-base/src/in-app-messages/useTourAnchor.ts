import { useLayoutEffect, useRef, useState } from 'react';
import { createPath, parsePath, useLocation, useNavigate } from 'react-router';
import type { InAppMessageTourStep } from '@learncard/types';
import { isRouteSuppressed } from './routeSuppression';
import type { TourRect } from './tourPlacement';

const inViewport = (rect: TourRect): boolean =>
    rect.right > 0 &&
    rect.left < window.innerWidth &&
    rect.bottom > 0 &&
    rect.top < window.innerHeight;

const MISSING_ANCHOR_TIMEOUT_MS = 3_000;
const INITIAL_OR_NAVIGATION_TIMEOUT_MS = 20_000;

const findTourAnchor = (id: string): HTMLElement | undefined => {
    // The same control can exist in cached Ionic pages and responsive navigation.
    const matches = Array.from(
        document.querySelectorAll<HTMLElement>(`[data-iam-anchor="${id}"]`)
    ).filter(el => {
        if (el.closest('[hidden], [inert], [aria-hidden="true"], .ion-page-hidden')) return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility === 'visible';
    });
    return matches.find(el => inViewport(el.getBoundingClientRect())) ?? matches[0];
};

/** Resolve after route navigation, and rebind when a responsive layout replaces the target. */
export const useTourAnchor = (
    index: number,
    { anchor, route }: InAppMessageTourStep,
    reduced: boolean,
    suppressedRoutePrefixes: string[],
    onNavigate: (pathname: string) => void,
    onMissing: () => void
) => {
    const location = useLocation();
    const navigate = useNavigate();
    const routeContext = useRef({ location, navigate });
    const callbacks = useRef({ onNavigate, onMissing });
    useLayoutEffect(() => {
        // A route change should not restart measurement or navigate the current step again.
        routeContext.current = { location, navigate };
        callbacks.current = { onNavigate, onMissing };
    });
    const [target, setTarget] = useState<{
        index: number;
        element: HTMLElement;
        rect: TourRect;
    } | null>(null);

    useLayoutEffect(() => {
        const { location: currentLocation, navigate: navigateTo } = routeContext.current;
        const destination = route ? createPath(parsePath(route)) : undefined;
        const shouldNavigate = destination && destination !== createPath(currentLocation);
        if (route) {
            const { pathname = '/' } = parsePath(route);
            if (isRouteSuppressed(pathname, suppressedRoutePrefixes)) {
                callbacks.current.onMissing();
                return;
            }
            if (shouldNavigate) {
                callbacks.current.onNavigate(pathname);
                void navigateTo(route);
            }
        }
        let element: HTMLElement | undefined;
        let missingSince = Date.now();
        const initialDeadline = missingSince + INITIAL_OR_NAVIGATION_TIMEOUT_MS;
        let hasResolved = false;
        let timer: ReturnType<typeof setTimeout>;
        let frame = 0;
        let viewportResized = false;
        const observer = new ResizeObserver(() => schedule());
        const scrollRoots = new Set<ShadowRoot>();
        const detachScroll = () => {
            for (const root of scrollRoots) root.removeEventListener('scroll', schedule, true);
            scrollRoots.clear();
        };
        const measure = () => {
            clearTimeout(timer);
            // The origin can have the same anchor while the router is still navigating.
            const atDestination =
                !destination || destination === createPath(routeContext.current.location);
            const found = atDestination ? findTourAnchor(anchor) : undefined;
            const anchorChanged = element !== found;
            const shouldScroll =
                found &&
                (anchorChanged || (viewportResized && !inViewport(found.getBoundingClientRect())));
            viewportResized = false;
            if (shouldScroll) {
                found.scrollIntoView({
                    block: 'center',
                    inline: 'nearest',
                    behavior: reduced ? 'instant' : 'smooth',
                });
            }
            if (anchorChanged) {
                observer.disconnect();
                detachScroll();
                element = found;
                if (found) {
                    observer.observe(found);
                    // Ionic's scroll container lives in a shadow root around slotted page content.
                    for (let node: HTMLElement | null = found; node; node = node.parentElement) {
                        if (node.shadowRoot) scrollRoots.add(node.shadowRoot);
                    }
                    for (const root of scrollRoots) root.addEventListener('scroll', schedule, true);
                } else {
                    missingSince = Date.now();
                }
            }
            const rect = found?.getBoundingClientRect();
            if (found && rect && inViewport(rect)) {
                hasResolved = true;
                missingSince = Date.now();
                setTarget(prev =>
                    prev?.index === index &&
                    prev.element === found &&
                    prev.rect.left === rect.left &&
                    prev.rect.top === rect.top &&
                    prev.rect.width === rect.width &&
                    prev.rect.height === rect.height
                        ? prev
                        : { index, element: found, rect }
                );
            } else {
                setTarget(null);
                // The current route can commit before lazy content renders. Bound the
                // first target and navigation waits without delaying later missing targets.
                const timedOut =
                    (index === 0 || shouldNavigate) && !hasResolved
                        ? Date.now() >= initialDeadline
                        : Date.now() - missingSince >= MISSING_ANCHOR_TIMEOUT_MS;
                if (timedOut) {
                    callbacks.current.onMissing();
                    return;
                }
            }
            // A sibling's layout or a CSS transform can move the anchor without resizing it.
            timer = setTimeout(measure, 100);
        };
        function schedule() {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
        }
        if (shouldNavigate) schedule();
        else measure();
        const onResize = () => {
            // Recenter once after a viewport change; polling must not restart smooth scrolling.
            viewportResized = true;
            schedule();
        };
        window.addEventListener('resize', onResize);
        window.addEventListener('scroll', schedule, true);
        return () => {
            clearTimeout(timer);
            cancelAnimationFrame(frame);
            observer.disconnect();
            window.removeEventListener('resize', onResize);
            window.removeEventListener('scroll', schedule, true);
            detachScroll();
        };
    }, [anchor, index, reduced, route, suppressedRoutePrefixes]);
    return target?.index === index ? target : null;
};
