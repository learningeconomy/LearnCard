import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { OccupationDetailsResponse, WageItem } from 'learn-card-base/types/careerOneStop';
import { buildWagePresentation } from './wage-presentation.helpers';
import AiPathwayAvgSalaryDisplay from './AiPathwayAvgSalaryDisplay';
import AiPathwayCareerItem from './AiPathwayCareerItem';
import AiPathwayCareerSalaries from './AiPathwayCareerSalaries';

const skills = vi.hoisted(() => ({
    frameworks: [] as { frameworkId: string }[],
    records: [] as { id: string; statement: string; icon?: string }[],
    search: vi.fn(),
}));

vi.mock('../../../i18n', () => ({ useLocale: () => 'en' }));
vi.mock('./AiPathwaysCareerDetails', () => ({ default: () => null }));
vi.mock('learn-card-base', () => ({
    CredentialCategoryEnum: { skill: 'skill' },
    ModalTypes: { Right: 'right' },
    useModal: () => ({ newModal: vi.fn() }),
}));
vi.mock('../../../theme/hooks/useTheme', () => ({
    default: () => ({
        getIconSet: () => ({ skill: () => <span data-testid="skill-decoration" /> }),
    }),
}));
vi.mock('../../../helpers/globalSkillFrameworks.helpers', () => ({
    useGlobalSkillFrameworks: () => skills.frameworks,
    useGlobalSemanticSearchSkills: (...args: unknown[]) => {
        skills.search(...args);
        return { data: { records: skills.records } };
    },
}));

const rangeExplanation =
    'The lower and upper values represent the reported 10th- and 90th-percentile wages for this occupation.';

// Entirely synthetic: not a captured CareerOneStop response or verified metadata.
const wage: WageItem = {
    RateType: 'Annual',
    Pct10: '82460',
    Pct25: '100000',
    Median: '135980',
    Pct75: '175000',
    Pct90: '214670',
    Area: 'synthetic',
    AreaName: 'Synthetic area',
    StFips: 'test',
};
const occupation = (rows: WageItem[] = [wage]): OccupationDetailsResponse =>
    ({
        OnetTitle: 'Synthetic Software Developers',
        OnetCode: 'synthetic',
        Wages: { NationalWagesList: rows, WageYear: 'synthetic-year' },
    }) as OccupationDetailsResponse;
const model = (overrides: Partial<WageItem> = {}) =>
    buildWagePresentation({
        origin: 'supplied',
        source: { ...wage, ...overrides, Mean: '160000' } as WageItem,
    });
afterEach(() => {
    cleanup();
    skills.frameworks = [];
    skills.records = [];
    skills.search.mockClear();
});

describe('career wage summaries with synthetic fixtures', () => {
    it.each([false, true])(
        'describes reported endpoints without strict tail counts when endpoints coincide=%j',
        equal => {
            const row = equal
                ? { ...wage, Pct10: '100', Pct25: '100', Median: '100', Pct75: '100', Pct90: '100' }
                : { ...wage, Pct25: wage.Median, Pct75: wage.Median };
            render(<AiPathwayCareerSalaries occupation={occupation([row])} />);
            expect(screen.getByText(rangeExplanation)).toBeVisible();
            expect(screen.getByText('Middle 80% of wages')).toBeVisible();
            expect(screen.getByText('10th to 90th percentile')).toBeVisible();
            expect(
                screen.getByText(equal ? '100 to 100 per year' : '82,460 to 214,670 per year')
            ).toBeVisible();
            expect(screen.queryByText(/earn below|earn above/)).not.toBeInTheDocument();
            expect(Boolean(screen.queryByTestId('percentile-plot'))).toBe(!equal);
        }
    );
    it('preserves a pinned tooltip across parent renders and equivalent refetches, but closes for changed wages', async () => {
        const original = occupation();
        const Parent = ({ data, tick }: { data: OccupationDetailsResponse; tick: number }) => (
            <div data-render={tick}>
                <AiPathwayCareerSalaries occupation={data} />
            </div>
        );
        const view = render(<Parent data={original} tick={0} />);
        const pin = () => fireEvent.click(view.container.querySelector('[data-percentile="50"]')!);
        pin();
        expect(screen.getByRole('tooltip')).toHaveTextContent('135,980');
        view.rerender(<Parent data={original} tick={1} />);
        expect(screen.getByRole('tooltip')).toHaveTextContent('135,980');
        const refetched = structuredClone(original);
        view.rerender(<Parent data={refetched} tick={2} />);
        expect(screen.getByRole('tooltip')).toHaveTextContent('135,980');
        const changed = occupation([{ ...wage, Median: '140000' }]);
        view.rerender(<Parent data={changed} tick={3} />);
        await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
        pin();
        expect(screen.getByRole('tooltip')).toHaveTextContent('140,000');
        view.rerender(
            <Parent
                data={{ ...changed, Wages: { ...changed.Wages, WageYear: 'different-year' } }}
                tick={4}
            />
        );
        await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
    });

    it('shows median and full middle-80% amounts without unverified currency', () => {
        const { container } = render(<AiPathwayAvgSalaryDisplay presentation={model()} />);
        expect(screen.getByText('Median annual wage')).toBeInTheDocument();
        expect(screen.getByText('82,460 to 214,670 per year')).toBeInTheDocument();
        expect(screen.getByText('10th to 90th percentile')).toBeInTheDocument();
        expect(screen.getByText(/At least half of workers/)).toHaveClass('sr-only');
        expect(screen.getByRole('button', { name: 'About the median wage' })).toHaveAttribute(
            'aria-expanded',
            'false'
        );
        expect(screen.getByText(rangeExplanation)).toBeVisible();
        expect(screen.getByText('Currency unavailable.')).toBeVisible();
        expect(container.textContent).not.toMatch(/\$|USD|160,000|Avg\.|Base Salary/);
    });
    it.each(['', 'N/A', '-1', '239200+'])('does not invent a median from %j', Median => {
        render(<AiPathwayAvgSalaryDisplay presentation={model({ Median })} />);
        expect(screen.getByText('Median wage unavailable.')).toBeInTheDocument();
        expect(screen.getByText('Middle 80% of wages')).toBeInTheDocument();
    });
    it.each([{ Pct10: '' }, { Pct90: '' }, { Pct25: '220000' }])(
        'keeps median but suppresses invalid range %j',
        overrides => {
            render(<AiPathwayAvgSalaryDisplay presentation={model(overrides)} />);
            expect(screen.getByText('Middle 80% range unavailable.')).toBeInTheDocument();
            expect(
                screen.getByText('135,980 per year', { selector: '.sr-only' })
            ).toBeInTheDocument();
        }
    );
    it('accepts explicit zero and never replaces missing units with annual labels', () => {
        const { rerender, container } = render(
            <AiPathwayAvgSalaryDisplay
                presentation={model({ Median: '0', Pct10: '0', Pct25: '0' })}
            />
        );
        expect(screen.getByText('0 per year', { selector: '.sr-only' })).toBeInTheDocument();
        rerender(
            <AiPathwayAvgSalaryDisplay
                presentation={buildWagePresentation({
                    origin: 'supplied',
                    source: { Median: '135980' },
                })}
            />
        );
        expect(screen.getByText('Wage information unavailable.')).toBeInTheDocument();
        expect(container.textContent).not.toContain('135,980');
        expect(container.textContent).not.toContain('per year');
    });
    it('labels supplied hourly values and preserves unrounded accessible precision', () => {
        render(
            <AiPathwayAvgSalaryDisplay
                presentation={model({
                    RateType: 'Hourly',
                    Pct10: '10',
                    Pct25: '15',
                    Median: '20.123',
                    Pct75: '25',
                    Pct90: '30',
                })}
            />
        );
        expect(screen.getByText('Median hourly wage')).toBeInTheDocument();
        expect(screen.getByText('20.123 per hour', { selector: '.sr-only' })).toBeInTheDocument();
        expect(screen.getByText('10 to 30 per hour')).toBeInTheDocument();
    });

    it('opens median help on activation, dismisses with Escape, and restores focus', async () => {
        render(<AiPathwayAvgSalaryDisplay presentation={model()} />);
        const trigger = screen.getByRole('button', { name: 'About the median wage' });
        trigger.focus();
        expect(trigger).toHaveAttribute('type', 'button');
        expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
        fireEvent.click(trigger);
        expect(trigger).toHaveAttribute('aria-expanded', 'true');
        await waitFor(() =>
            expect(document.querySelector('.app-popover')).toHaveTextContent(
                'At least half of workers earn at or below the median'
            )
        );
        const popover = document.querySelector('.app-popover');
        expect(popover).toContainElement(
            document.getElementById(trigger.getAttribute('aria-controls')!)
        );
        expect(popover).toHaveAttribute('role', 'dialog');
        expect(popover).toHaveAccessibleName('About the median wage');
        expect(popover).toHaveTextContent('At least half of workers earn at or below the median');
        fireEvent.keyDown(popover!, { key: 'Escape' });
        await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'));
        await waitFor(() => expect(trigger).toHaveFocus());
    });

    it('withholds otherwise valid amounts when the unit is unsupported', () => {
        const { container } = render(
            <AiPathwayAvgSalaryDisplay
                presentation={buildWagePresentation({
                    origin: 'supplied',
                    source: { ...wage, RateType: 'Weekly' },
                })}
            />
        );
        expect(screen.getByText('Wage information unavailable.')).toBeInTheDocument();
        expect(container.textContent).not.toMatch(/135,980|82,460|per year|per hour/);
    });
});

describe('career salary consumers', () => {
    it.each(['list', 'card'] as const)(
        'renders %s cards without extra visible definitions or nested controls',
        variant => {
            const { container } = render(
                <AiPathwayCareerItem occupation={occupation()} variant={variant} />
            );
            expect(screen.getByText('Median annual wage')).toBeInTheDocument();
            expect(screen.getByText(/At least half/)).toHaveClass('sr-only');
            expect(screen.getByText('Currency unavailable.')).toBeVisible();
            expect(container.querySelector('[role="button"] button')).toBeNull();
            expect(screen.queryByText(/Middle 80%/)).not.toBeInTheDocument();
        }
    );
    it.each(['list', 'card'] as const)(
        'does not render false zeros for missing %s card wages',
        variant => {
            const { container } = render(
                <AiPathwayCareerItem
                    occupation={occupation([{ ...wage, Median: '' }])}
                    variant={variant}
                />
            );
            expect(screen.getByText('Median wage unavailable.')).toBeInTheDocument();
            expect(container.textContent).not.toMatch(/\$0|0 per year/);
        }
    );
    it.each([true, false])(
        'renders summary with compact=%j and mounts percentile chart only when expanded',
        compact => {
            render(<AiPathwayCareerSalaries occupation={occupation()} compact={compact} />);
            expect(screen.getByText('Middle 80% of wages')).toBeInTheDocument();
            expect(Boolean(screen.queryByTestId('percentile-plot'))).toBe(!compact);
            expect(screen.queryByTestId('legacy-chart')).not.toBeInTheDocument();
            const range = screen.getByText('82,460 to 214,670 per year');
            const explanation = screen.getByText(rangeExplanation);
            const chart = screen.queryByTestId('percentile-plot');
            expect(
                (chart ?? range).compareDocumentPosition(explanation) &
                    Node.DOCUMENT_POSITION_FOLLOWING
            ).toBeTruthy();
            expect(
                explanation.compareDocumentPosition(screen.getByText('Currency unavailable.')) &
                    Node.DOCUMENT_POSITION_FOLLOWING
            ).toBeTruthy();
        }
    );
    it.each([
        { Pct75: '220000' },
        { Pct10: '10', Pct25: '10', Median: '10', Pct75: '10', Pct90: '10' },
    ])('withholds the percentile plot for inconsistent or zero-span input %j', overrides => {
        render(<AiPathwayCareerSalaries occupation={occupation([{ ...wage, ...overrides }])} />);
        expect(screen.queryByTestId('percentile-plot')).not.toBeInTheDocument();
    });
    it.each([{ Median: '' }, { Pct25: '' }, { Pct10: 'N/A' }])(
        'plots valid partial percentile data %j',
        overrides => {
            render(
                <AiPathwayCareerSalaries occupation={occupation([{ ...wage, ...overrides }])} />
            );
            expect(screen.getByTestId('percentile-plot')).toBeInTheDocument();
            expect(screen.queryByTestId('legacy-chart')).not.toBeInTheDocument();
        }
    );
    it('does not convert hourly-only data into annual card or drawer wages', () => {
        render(
            <AiPathwayCareerSalaries occupation={occupation([{ ...wage, RateType: 'Hourly' }])} />
        );
        expect(screen.getByText('Wage information unavailable.')).toBeInTheDocument();
        expect(screen.queryByTestId('legacy-chart')).not.toBeInTheDocument();
    });
});

it.each(['list', 'card'] as const)(
    'keeps verified attribution concise in %s career cards',
    async variant => {
        const { SYNTHETIC_WAGE_METADATA } =
            await import('./__fixtures__/synthetic-wage-occupation');
        const data = occupation();
        data.Wages = { ...data.Wages, WageYear: '2001', Metadata: SYNTHETIC_WAGE_METADATA };
        const { container } = render(<AiPathwayCareerItem occupation={data} variant={variant} />);
        expect(screen.getByText('BLS OEWS')).toBeVisible();
        expect(screen.getByText('2001')).toBeVisible();
        expect(container.textContent).toContain('USD');
        expect(screen.getByText('$135,980')).toBeVisible();
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
        expect(screen.queryByText(/not a prediction/)).not.toBeInTheDocument();
    }
);

it.each(['Annual', 'Hourly'] as const)(
    'shows verified %s USD summaries without repeating currency beside each amount',
    async rateType => {
        const { SYNTHETIC_WAGE_OCCUPATION, SYNTHETIC_WAGE_METADATA } =
            await import('./__fixtures__/synthetic-wage-occupation');
        const source = SYNTHETIC_WAGE_OCCUPATION.Wages.NationalWagesList.find(
            row => row.RateType === rateType
        )!;
        const { container } = render(
            <AiPathwayAvgSalaryDisplay
                presentation={buildWagePresentation({
                    origin: 'supplied',
                    source,
                    metadata: SYNTHETIC_WAGE_METADATA,
                    referenceYear: '2001',
                })}
            />
        );
        expect(screen.getByText(rateType === 'Annual' ? '$85,000' : '$31.75')).toBeVisible();
        expect(
            screen.getByText(
                rateType === 'Annual' ? '$40,000 to $160,000 per year' : '$12.25 to $65.75 per hour'
            )
        ).toBeVisible();
        expect(screen.getByText('Currency: USD')).toBeVisible();
        expect(container.querySelector('p[aria-label]')).toHaveAccessibleName(
            rateType === 'Annual'
                ? '$40,000 to $160,000 per year · USD'
                : '$12.25 to $65.75 per hour · USD'
        );
        expect(
            screen.getByText(
                rateType === 'Annual' ? '$85,000 per year · USD' : '$31.75 per hour · USD',
                { selector: '.sr-only' }
            )
        ).toBeInTheDocument();
    }
);

it.each(['list', 'card'] as const)(
    'preserves matching skills and query inputs in the %s variant',
    variant => {
        skills.frameworks = [{ frameworkId: 'synthetic-framework' }];
        skills.records = [
            {
                id: 'synthetic-one',
                statement: 'Synthetic first matching skill',
                icon: 'Synthetic skill icon',
            },
            { id: 'synthetic-two', statement: 'Synthetic second matching skill' },
            { id: 'synthetic-three', statement: 'Synthetic third matching skill' },
        ];
        render(<AiPathwayCareerItem occupation={occupation()} variant={variant} />);
        expect(skills.search).toHaveBeenCalledWith(
            'Synthetic Software Developers',
            ['synthetic-framework'],
            { limit: 4 }
        );
        expect(screen.getByText('3 Matching Skills')).toBeVisible();
        expect(screen.getByText('Synthetic first matching skill')).toBeVisible();
        expect(screen.getByText('Synthetic skill icon')).toBeVisible();
        expect(screen.getByText('+ 2 more')).toBeVisible();
        expect(screen.queryByText('Synthetic second matching skill')).not.toBeInTheDocument();
        expect(screen.queryByTestId('skill-decoration')).not.toBeInTheDocument();
    }
);
it('preserves the single-skill fallback icon and hides skills when search results are empty', () => {
    skills.records = [{ id: 'synthetic-one', statement: 'Synthetic single matching skill' }];
    const view = render(<AiPathwayCareerItem occupation={occupation()} variant="card" />);
    expect(screen.getByText('1 Matching Skill')).toBeVisible();
    expect(screen.getByTestId('skill-decoration')).toBeInTheDocument();
    expect(screen.queryByText(/\+ .* more/)).not.toBeInTheDocument();
    skills.records = [];
    view.rerender(<AiPathwayCareerItem occupation={occupation()} variant="card" />);
    expect(screen.queryByText(/Matching Skill/)).not.toBeInTheDocument();
    expect(screen.queryByText('Synthetic single matching skill')).not.toBeInTheDocument();
});
