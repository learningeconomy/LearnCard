import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { setLocale } from '../../../paraglide/runtime.js';
import { buildWagePresentation } from './wage-presentation.helpers';
import type { WageSourceRow } from './wage-presentation.types';
import AiPathwayWagePercentileChart from './AiPathwayWagePercentileChart';
import { SYNTHETIC_WAGE_OCCUPATION } from './__fixtures__/synthetic-wage-occupation';

const locale = vi.hoisted(() => ({ current: 'en' }));
vi.mock('../../../i18n', () => ({ useLocale: () => locale.current }));
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    locale.current = 'en';
    setLocale('en', { reload: false });
});

// Synthetic, unevenly spaced wages; not a provider response.
const synthetic = {
    RateType: 'Annual',
    Pct10: '10',
    Pct25: '20',
    Median: '50',
    Pct75: '75',
    Pct90: '110',
    AreaName: 'Synthetic area',
};
const draw = (overrides: WageSourceRow = {}) =>
    render(
        <AiPathwayWagePercentileChart
            occupation="Synthetic occupation"
            presentation={buildWagePresentation({
                origin: 'supplied',
                source: { ...synthetic, ...overrides },
                referenceYear: 'synthetic-year',
            })}
        />
    );
const expand = (): void => {
    const details = document.querySelector('details');
    if (details && !details.open) {
        details.open = true;
    }
};
const marker = (container: HTMLElement, percentile: number): HTMLElement => {
    const element = container.querySelector<HTMLElement>(`[data-percentile="${percentile}"]`);
    expect(element).not.toBeNull();
    return element!;
};

describe('wage percentile chart with synthetic data', () => {
    it('positions each marker on the wage scale, not at equally spaced percentile slots', () => {
        const { container } = draw();
        for (const [percentile, percent] of [
            [10, 0],
            [25, 10],
            [50, 40],
            [75, 65],
            [90, 100],
        ]) {
            expect(parseFloat(marker(container, percentile).style.left)).toBeCloseTo(percent);
        }
        expect(screen.getByTestId('percentile-band')).toHaveStyle({ left: '0%', width: '100%' });
        expect(container.querySelector('svg, canvas, [role="tooltip"]')).toBeNull();
        expect(container.querySelectorAll('button[data-percentile]')).toHaveLength(5);
        expect(container.textContent).not.toMatch(/\$|USD|people|Estimated/);
    });

    it('provides all five labeled values and descriptive context without hovering', () => {
        draw();
        expand();
        const figure = screen.getByRole('figure', {
            name: /Synthetic occupation.*per year.*Synthetic area.*Reference year unavailable/,
        });
        expect(within(figure).getAllByRole('term')).toHaveLength(5);
        expect(within(figure).getAllByRole('definition')).toHaveLength(5);
        for (const value of [10, 20, 50, 75, 110]) {
            expect(
                within(figure).getByText(`${value} per year`, { selector: '.sr-only' })
            ).toBeInTheDocument();
        }
        expect(screen.getByTestId('percentile-plot')).not.toHaveAttribute('aria-hidden');
        expect(screen.getByTestId('percentile-plot')).toHaveAttribute('dir', 'ltr');
    });

    it.each(['Median', 'Pct25', 'Pct75'] as const)(
        'omits missing %s without suppressing the valid range',
        field => {
            const { container } = draw({ [field]: '' });
            expect(container.querySelectorAll('[data-percentile]')).toHaveLength(4);
            expect(screen.getByTestId('percentile-band')).toBeInTheDocument();
            expand();
            expect(screen.getAllByRole('term')).toHaveLength(4);
            if (field === 'Median')
                expect(container.querySelector('[data-percentile="50"]')).toBeNull();
        }
    );

    it.each([{ Pct10: undefined }, { Pct90: 'N/A' }, { Pct10: '', Pct90: '' }])(
        'plots available markers without claiming a P10–P90 band: %j',
        overrides => {
            draw(overrides);
            expect(screen.getByTestId('percentile-plot')).toBeInTheDocument();
            expect(screen.queryByTestId('percentile-band')).not.toBeInTheDocument();
        }
    );

    it.each(['N/A', '239200+', '-1', '20oops'])(
        'omits invalid intermediate value %j without replacing it with zero',
        raw => {
            const { container } = draw({ Pct25: raw });
            expect(container.querySelector('[data-percentile="25"]')).toBeNull();
            expand();
            expect(screen.getAllByRole('term')).toHaveLength(4);
            expect(screen.getByTestId('percentile-band')).toBeInTheDocument();
        }
    );

    it('keeps tied percentiles at exactly the same x coordinate with separate vertical tiers', () => {
        const { container } = draw({ Pct25: '50', Pct75: '50' });
        const tied = [25, 50, 75].map(percentile => marker(container, percentile));
        expect(tied.map(node => node.style.left)).toEqual(['40%', '40%', '40%']);
        expect(new Set(tied.map(node => node.style.height)).size).toBe(3);
        expand();
        expect(screen.getAllByRole('term')).toHaveLength(5);
    });

    it('does not shift very close markers or round their position inputs', () => {
        const { container } = draw({ Pct25: '50.01', Median: '50.02', Pct75: '50.03' });
        expect(parseFloat(marker(container, 25).style.left)).toBeCloseTo(40.01);
        expect(parseFloat(marker(container, 50).style.left)).toBeCloseTo(40.02);
        expect(parseFloat(marker(container, 75).style.left)).toBeCloseTo(40.03);
        expand();
        expect(screen.getByText('50.02 per year', { selector: '.sr-only' })).toBeInTheDocument();
    });

    it('retains equal values in text without inventing a zero-span axis', () => {
        draw({ Pct10: '10', Pct25: '10', Median: '10', Pct75: '10', Pct90: '10' });
        expect(screen.queryByTestId('percentile-plot')).not.toBeInTheDocument();
        expect(screen.getByText(/same wage/)).toBeInTheDocument();
        expand();
        expect(screen.getAllByRole('term')).toHaveLength(5);
    });

    it('withholds an inconsistent chart while preserving the reported labeled values', () => {
        draw({ Pct25: '150' });
        expect(screen.queryByTestId('percentile-plot')).not.toBeInTheDocument();
        expect(screen.getByText(/inconsistent/)).toBeInTheDocument();
        expand();
        expect(screen.getAllByRole('term')).toHaveLength(5);
        expect(screen.getByText('150 per year', { selector: '.sr-only' })).toBeInTheDocument();
    });

    it('shows a usable median alone without fabricating other markers', () => {
        draw({ Pct10: '', Pct25: '', Pct75: '', Pct90: '' });
        expect(screen.queryByTestId('percentile-plot')).not.toBeInTheDocument();
        expand();
        expect(screen.getAllByRole('term')).toHaveLength(1);
        expect(screen.getByText(/Not enough/)).toBeInTheDocument();
    });

    it('handles no usable percentiles and explicit zero separately', () => {
        const { unmount } = draw({ Pct10: '', Pct25: '', Median: '', Pct75: '', Pct90: '' });
        expect(screen.queryAllByRole('term')).toHaveLength(0);
        unmount();
        const { container } = draw({ Pct10: '0' });
        expect(marker(container, 10).style.left).toBe('0%');
        expand();
        expect(screen.getByText('0 per year', { selector: '.sr-only' })).toBeInTheDocument();
    });

    it.each([undefined, 'Weekly'])('withholds all amounts for unsupported unit %j', RateType => {
        const { container } = draw({ RateType });
        expect(container).toBeEmptyDOMElement();
    });

    it('rescales only to available internal markers without inventing endpoints', () => {
        const { container } = draw({ Pct10: '', Pct90: '' });
        expect(marker(container, 25).style.left).toBe('0%');
        expect(parseFloat(marker(container, 50).style.left)).toBeCloseTo(54.54545);
        expect(marker(container, 75).style.left).toBe('100%');
        expect(screen.queryByTestId('percentile-band')).not.toBeInTheDocument();
    });

    it('keeps a median tied to the lower endpoint at the true axis edge', () => {
        const { container } = draw({ Pct25: '10', Median: '10' });
        expect(marker(container, 50).style.left).toBe('0%');
        expect(marker(container, 10).style.left).toBe('0%');
        expand();
        expect(screen.getAllByRole('term')).toHaveLength(5);
    });

    it('localizes Arabic text while retaining the same numeric axis direction and positions', () => {
        locale.current = 'ar';
        setLocale('ar', { reload: false });
        const { container } = draw();
        expand();
        expect(screen.getAllByRole('term').map(e => e.textContent)).toEqual([
            'المئين العاشر',
            'المئين الخامس والعشرون',
            'الوسيط',
            'المئين الخامس والسبعون',
            'المئين التسعون',
        ]);
        expect(screen.getByTestId('percentile-plot')).toHaveAttribute('dir', 'ltr');
        expect(marker(container, 50).style.left).toBe('40%');
    });

    it('does not fabricate missing geography or reference year', () => {
        render(
            <AiPathwayWagePercentileChart
                occupation="Synthetic occupation"
                presentation={buildWagePresentation({
                    origin: 'supplied',
                    source: { ...synthetic, AreaName: undefined },
                })}
            />
        );
        expect(screen.getByRole('figure')).toHaveAccessibleName(
            /Area unavailable.*Reference year unavailable/
        );
    });
});

describe('percentile tooltip and disclosure interaction', () => {
    it('suspends controls and removes the portal tooltip without collapsing expanded values', () => {
        const presentation = buildWagePresentation({ origin: 'supplied', source: synthetic });
        const view = render(
            <AiPathwayWagePercentileChart
                presentation={presentation}
                occupation="Synthetic occupation"
            />
        );
        fireEvent.click(screen.getByText('View all percentiles'));
        act(() => marker(view.container, 50).focus());
        expect(screen.getByRole('tooltip')).toBeInTheDocument();
        view.rerender(
            <AiPathwayWagePercentileChart
                presentation={presentation}
                occupation="Synthetic occupation"
                interactive={false}
            />
        );
        expect(view.container.querySelector('figure')!.inert).toBe(true);
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
        expect(view.container.querySelector('details')).toHaveAttribute('open');
        view.rerender(
            <AiPathwayWagePercentileChart
                presentation={presentation}
                occupation="Synthetic occupation"
            />
        );
        expect(view.container.querySelector('figure')!.inert).toBe(false);
        expect(view.container.querySelector('details')).toHaveAttribute('open');
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
        fireEvent.click(marker(view.container, 50));
        expect(screen.getByRole('tooltip')).toBeInTheDocument();
    });

    it('keeps the tooltip inside the viewport and clear of tied marker heads on scroll/resize', () => {
        vi.stubGlobal('innerWidth', 375);
        vi.stubGlobal('innerHeight', 812);
        let baseline = 300;
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
            this: HTMLElement
        ) {
            if (this.getAttribute('role') === 'tooltip') return new DOMRect(0, 0, 160, 60);
            if (this.hasAttribute('data-percentile')) {
                const height = parseFloat(this.style.height);
                return new DOMRect(345, baseline - height, 24, height);
            }
            return new DOMRect();
        });
        const { container } = draw({ Pct25: '50', Pct75: '50' });
        act(() => marker(container, 25).focus());
        expect(screen.getByRole('tooltip')).toHaveStyle({ left: '203px', top: '192px' });
        baseline = 45;
        fireEvent.scroll(document);
        // When there is no room above the tallest head, place it below the baseline.
        expect(screen.getByRole('tooltip')).toHaveStyle({ left: '203px', top: '53px' });
        vi.stubGlobal('innerWidth', 320);
        fireEvent.resize(window);
        expect(screen.getByRole('tooltip')).toHaveStyle({ left: '148px', top: '53px' });
        baseline = 350;
        fireEvent.scroll(document);
        expect(screen.getByRole('tooltip')).toHaveStyle({ left: '148px', top: '242px' });
    });

    it('bounds the portal above the drawer footer and keeps partial heads pinned on scroll', () => {
        vi.stubGlobal('innerWidth', 375);
        vi.stubGlobal('innerHeight', 812);
        const footer = document.createElement('div');
        let headTop = 30;
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
            this: HTMLElement
        ) {
            if (this === footer) return new DOMRect(0, 120, 375, 692);
            if (this.getAttribute('role') === 'tooltip') return new DOMRect(0, 0, 160, 60);
            if (this.hasAttribute('data-percentile')) {
                const height = parseFloat(this.style.height);
                return new DOMRect(345, headTop + 20 - height, 24, height);
            }
            if (this.parentElement?.hasAttribute('data-percentile'))
                return new DOMRect(345, headTop, 8, 8);
            return new DOMRect();
        });
        const { container } = render(
            <AiPathwayWagePercentileChart
                occupation="Synthetic occupation"
                presentation={buildWagePresentation({ origin: 'supplied', source: synthetic })}
                tooltipFooterRef={{ current: footer }}
            />
        );
        const button = marker(container, 25);
        fireEvent.click(button);
        // The usual below-head fallback would end at 118px, inside the footer gap.
        expect(screen.getByRole('tooltip')).toHaveStyle({ top: '52px' });
        for (const y of [90, 60, 119]) {
            headTop = y;
            fireEvent.scroll(document);
            expect(screen.getByRole('tooltip')).toBeInTheDocument();
        }
        // Scrolling did not turn the pin into a hover: a second click dismisses it.
        fireEvent.click(button);
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
        fireEvent.click(button);
        expect(screen.getByRole('tooltip')).toBeInTheDocument();
        headTop = 120;
        fireEvent.scroll(document);
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    it('keeps the adjacent list collapsed until its native disclosure is activated', () => {
        const { container } = draw();
        expect(container.querySelector('details')).not.toHaveAttribute('open');
        expect(container.querySelector('details dl')).toBeInTheDocument();
        fireEvent.click(screen.getByText('View all percentiles'));
        expect(container.querySelector('details')).toHaveAttribute('open');
        expect(screen.getAllByRole('term')).toHaveLength(5);
    });

    it('opens on marker/stem hover, remains hoverable, and closes after leaving', async () => {
        const { container } = draw();
        fireEvent.pointerEnter(marker(container, 50), {
            pointerType: 'mouse',
            clientX: 200,
            clientY: 200,
        });
        const bubble = screen.getByRole('tooltip');
        expect(bubble).toHaveTextContent('Median');
        expect(bubble).toHaveTextContent('50 per year');
        fireEvent.pointerLeave(marker(container, 50));
        fireEvent.pointerEnter(bubble);
        expect(bubble).toBeInTheDocument();
        fireEvent.pointerLeave(bubble);
        await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
    });

    it('opens on keyboard focus and Escape dismisses without moving focus', async () => {
        const { container } = draw();
        const button = marker(container, 50);
        act(() => button.focus());
        expect(button).toHaveAttribute('aria-describedby', screen.getByRole('tooltip').id);
        expect(button).toHaveAccessibleName('Median: 50 per year');
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(button).toHaveFocus();
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
        expect(
            [...container.querySelectorAll('[data-percentile]')].map(e =>
                e.getAttribute('data-percentile')
            )
        ).toEqual(['10', '25', '50', '75', '90']);
    });

    it('keeps pointer focus without its ring and restores keyboard focus styling', () => {
        const { container } = draw();
        const button = marker(container, 50);
        fireEvent.pointerDown(button, { button: 0 });
        fireEvent.click(button, { detail: 1, clientX: 200, clientY: 200 });
        expect(button).toHaveFocus();
        expect(button).toHaveStyle({ outline: 'none', boxShadow: 'none' });
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(button).toHaveFocus();
        expect(button.style.outline).toBe('');
        expect(button.style.boxShadow).toBe('');
        fireEvent.click(button, { detail: 1, clientX: 200, clientY: 200 });
        fireEvent.keyDown(button, { key: 'Tab' });
        expect(button.style.outline).toBe('');
        expect(button.style.boxShadow).toBe('');
        fireEvent.click(button, { detail: 1, clientX: 200, clientY: 200 });
        act(() => button.blur());
        act(() => button.focus());
        expect(button.style.outline).toBe('');
        expect(button.style.boxShadow).toBe('');
    });

    it('pins on activation and supports a second activation or outside tap to dismiss', () => {
        const { container } = draw();
        const button = marker(container, 50);
        fireEvent.click(button);
        expect(screen.getByRole('tooltip')).toHaveTextContent('50 per year');
        fireEvent.click(button);
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
        fireEvent.click(button);
        fireEvent.pointerDown(document.body);
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    it.each(['move', 'reenter'])('preserves a pin on same-marker pointer %s', interaction => {
        const { container } = draw();
        const button = marker(container, 50);
        fireEvent.click(button);
        if (interaction === 'reenter') fireEvent.pointerLeave(button);
        const pointer = { pointerType: 'mouse', clientX: 200, clientY: 200 };
        if (interaction === 'move') fireEvent.pointerMove(button, pointer);
        else fireEvent.pointerEnter(button, pointer);
        expect(screen.getByRole('tooltip')).toHaveTextContent('Median');
        fireEvent.click(button);
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    it('dismisses a clipped marker head and disconnects its visibility observer', () => {
        let notify: (ratio: number) => void = () => {};
        const observe = vi.fn();
        const disconnect = vi.fn();
        vi.stubGlobal(
            'IntersectionObserver',
            class {
                constructor(callback: IntersectionObserverCallback) {
                    notify = ratio =>
                        callback(
                            [{ intersectionRatio: ratio } as IntersectionObserverEntry],
                            this as unknown as IntersectionObserver
                        );
                }
                observe = observe;
                disconnect = disconnect;
            }
        );
        const { container } = draw();
        const button = marker(container, 50);
        fireEvent.click(button);
        expect(observe).toHaveBeenCalledWith(button.lastElementChild);
        act(() => notify(0.5));
        expect(screen.getByRole('tooltip')).toBeInTheDocument();
        act(() => notify(0));
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
        expect(disconnect).toHaveBeenCalledOnce();
        fireEvent.click(button);
        expect(screen.getByRole('tooltip')).toBeInTheDocument();
    });

    it('keeps reported values directly expanded when no plot can be drawn', () => {
        const { container } = draw({ Pct25: '150' });
        expect(container.querySelector('details')).toHaveAttribute('open');
        expect(screen.getAllByRole('term')).toHaveLength(5);
    });
});

describe('synthetic annual and hourly wage rows', () => {
    it.each(SYNTHETIC_WAGE_OCCUPATION.Wages.NationalWagesList)(
        'renders supplied $RateType percentiles without conversions or currency assumptions',
        row => {
            const { container } = render(
                <AiPathwayWagePercentileChart
                    occupation={SYNTHETIC_WAGE_OCCUPATION.OnetTitle}
                    presentation={buildWagePresentation({
                        origin: 'supplied',
                        source: row,
                        referenceYear: SYNTHETIC_WAGE_OCCUPATION.Wages.WageYear,
                    })}
                />
            );
            expand();
            expect(screen.getAllByRole('term')).toHaveLength(5);
            expect(screen.getByRole('figure')).toHaveAccessibleName(
                /Synthetic wage occupation.*Synthetic test area.*Reference year unavailable/
            );
            expect(container.textContent).not.toMatch(/\$|USD/);
            if (row.RateType === 'Annual') {
                expect(parseFloat(marker(container, 50).style.left)).toBeCloseTo(37.5);
                expect(
                    screen.getByText('85,000 per year', { selector: '.sr-only' })
                ).toBeInTheDocument();
                expect(
                    screen.getByText('55,000 per year', { selector: '.sr-only' })
                ).toBeInTheDocument();
            } else {
                expect(parseFloat(marker(container, 50).style.left)).toBeCloseTo(36.4486, 4);
                expect(
                    screen.getByText('31.75 per hour', { selector: '.sr-only' })
                ).toBeInTheDocument();
            }
        }
    );
});

it.each(SYNTHETIC_WAGE_OCCUPATION.Wages.NationalWagesList)(
    'includes verified currency in $RateType markers, tooltip and accessible values without moving markers',
    async row => {
        const { SYNTHETIC_WAGE_METADATA } =
            await import('./__fixtures__/synthetic-wage-occupation');
        const { container } = render(
            <AiPathwayWagePercentileChart
                occupation="Synthetic occupation"
                presentation={buildWagePresentation({
                    origin: 'supplied',
                    source: row,
                    referenceYear: '2001',
                    metadata: SYNTHETIC_WAGE_METADATA,
                })}
            />
        );
        expand();
        const median = marker(container, 50);
        expect(median).toHaveAccessibleName(/USD/);
        expect(screen.getByRole('figure')).toHaveAccessibleName(/2001.*Currency: USD/);
        expect(parseFloat(median.style.left)).toBeCloseTo(
            row.RateType === 'Annual' ? 37.5 : 36.4486,
            4
        );
        fireEvent.click(median);
        expect(screen.getByRole('tooltip')).toHaveAccessibleName(/USD/);
        expect(screen.getByRole('tooltip')).not.toHaveTextContent('USD');
        expect(screen.getByRole('tooltip')).toHaveTextContent(
            row.RateType === 'Annual' ? '$85,000' : '$31.75'
        );
        expect(
            screen.getByText(row.RateType === 'Annual' ? '$40,000' : '$12.25', {
                selector: 'bdi.font-medium',
            })
        ).toBeVisible();
        expect(
            screen.getAllByText(
                new RegExp(`\\$${row.RateType === 'Annual' ? '85,000' : '31.75'} per .*USD`),
                { selector: '.sr-only' }
            )
        ).toHaveLength(1);
    }
);
