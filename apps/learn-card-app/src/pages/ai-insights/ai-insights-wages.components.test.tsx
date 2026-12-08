import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type {
    OccupationDetailsResponse,
    WageItem,
    CareerOneStopLocationResult,
    CareerOneStopWageMetadata,
} from 'learn-card-base/types/careerOneStop';
import { setLocale } from '../../paraglide/runtime.js';
import AiInsightsAverageSalaryBox from './AiInsightsAverageSalaryBox';
import AiInsightsRoleMenu from './AiInsightsRoleMenu';
import AiInsightsMarketComparisonBox from './AiInsightsMarketComparisonBox';
import AiPathwayTopPayLocations from '../ai-pathways/ai-pathway-careers/AiPathwayTopPayLocations';
import {
    SYNTHETIC_WAGE_OCCUPATION,
    SYNTHETIC_WAGE_METADATA,
} from '../ai-pathways/ai-pathway-careers/__fixtures__/synthetic-wage-occupation';

const state = vi.hoisted(() => ({
    locale: 'en',
    mobile: false,
    locations: [] as CareerOneStopLocationResult[],
    locationMetadata: undefined as CareerOneStopWageMetadata | undefined,
    locationLoading: false,
    searchResults: [] as OccupationDetailsResponse[],
    modal: vi.fn(),
    close: vi.fn(),
}));
vi.mock('../../i18n', () => ({ useLocale: () => state.locale }));
vi.mock('@tanstack/react-query', () => ({ useQueries: () => [] }));
vi.mock('learn-card-base', () => ({
    ModalTypes: { None: 'none', BottomSheet: 'sheet' },
    useDeviceTypeByWidth: () => ({ isMobile: state.mobile }),
    useModal: () => ({ newModal: state.modal, closeModal: state.close }),
    useOccupationDetailsForKeyword: () => ({ data: state.searchResults }),
    fetchOccupationDetailsForKeyword: vi.fn(),
    useSalariesForKeyword: () => ({
        data: { LocationsList: state.locations, Metadata: state.locationMetadata },
        isLoading: state.locationLoading,
    }),
    toTitleCase: (value: string) => value,
    SearchInput: ({
        value,
        onChange,
        placeholder,
    }: {
        value: string;
        onChange: (value: string) => void;
        placeholder: string;
    }) => (
        <input
            aria-label={placeholder}
            value={value}
            onChange={event => onChange(event.target.value)}
        />
    ),
}));

const [annual, hourly] = SYNTHETIC_WAGE_OCCUPATION.Wages.NationalWagesList;
// Synthetic shape only: no provider capture or account data is used.
const occupation = (
    rows: WageItem[] = [{ ...annual }, { ...hourly }],
    title = 'Synthetic wage occupation'
): OccupationDetailsResponse =>
    ({
        ...SYNTHETIC_WAGE_OCCUPATION,
        OnetTitle: title,
        OnetCode: title,
        Wages: { WageYear: 'synthetic-year', NationalWagesList: rows },
    }) as OccupationDetailsResponse;
const location = (name: string, rows: WageItem[]): CareerOneStopLocationResult =>
    ({
        LocationName: name,
        InputLocation: name,
        OccupationList: [{ WageInfo: rows }],
    }) as CareerOneStopLocationResult;
afterEach(() => {
    cleanup();
    state.mobile = false;
    state.locations = [];
    state.locationMetadata = undefined;
    state.locationLoading = false;
    state.searchResults = [];
    state.locale = 'en';
    state.modal.mockClear();
    state.close.mockClear();
    setLocale('en', { reload: false });
});

describe('AI Insights wage widget', () => {
    it.each(['per_year', 'per_hour'] as const)(
        'reuses the median summary and chart for %s',
        salaryType => {
            const { container } = render(
                <AiInsightsAverageSalaryBox
                    professionalTitle="Synthetic"
                    occupation={occupation()}
                    suggestedOccupations={[]}
                    salaryType={salaryType}
                />
            );
            expect(
                screen.getByText(
                    salaryType === 'per_hour' ? 'Median hourly wage' : 'Median annual wage'
                )
            ).toBeInTheDocument();
            expect(
                screen.getAllByText(
                    salaryType === 'per_hour' ? '31.75 per hour' : '85,000 per year',
                    {
                        selector: '.sr-only',
                    }
                )
            ).toHaveLength(2);
            expect(screen.getByTestId('percentile-plot')).toBeInTheDocument();
            expect(
                screen.getByRole('button', { name: 'About the median wage' })
            ).toBeInTheDocument();
            expect(container.textContent).not.toMatch(/\$|average|worldwide|Estimated|people/);
        }
    );
    it('does not show a chart or stale wages while loading', () => {
        render(
            <AiInsightsAverageSalaryBox
                professionalTitle="Synthetic"
                occupation={occupation()}
                suggestedOccupations={[]}
                isLoading
            />
        );
        expect(screen.getByText('Finding salary data...')).toBeInTheDocument();
        expect(screen.queryByTestId('percentile-plot')).not.toBeInTheDocument();
    });
    it('withholds hourly wages when only annual data exists', () => {
        render(
            <AiInsightsAverageSalaryBox
                professionalTitle="Synthetic"
                occupation={occupation([{ ...annual }])}
                suggestedOccupations={[]}
                salaryType="per_hour"
            />
        );
        expect(screen.getByText('Hourly wage data unavailable.')).toBeInTheDocument();
        expect(screen.queryByTestId('percentile-plot')).not.toBeInTheDocument();
    });
    it('preserves range and markers when the median is malformed', () => {
        render(
            <AiInsightsAverageSalaryBox
                professionalTitle="Synthetic"
                occupation={occupation([{ ...annual, Median: 'N/A' }])}
                suggestedOccupations={[]}
            />
        );
        expect(screen.getByText('Median wage unavailable.')).toBeInTheDocument();
        expect(screen.getByText('40,000 to 160,000 per year')).toBeInTheDocument();
        expect(screen.getByTestId('percentile-plot')).toBeInTheDocument();
    });
    it('selects a role locally and responds to a changed parent occupation', () => {
        const next = occupation([{ ...annual, Median: '90000' }], 'Other synthetic role');
        const view = render(
            <AiInsightsAverageSalaryBox
                professionalTitle="Synthetic"
                occupation={occupation()}
                suggestedOccupations={[next]}
            />
        );
        fireEvent.click(screen.getByRole('button', { name: 'Choose role' }));
        fireEvent.click(screen.getByRole('button', { name: /Other synthetic role/ }));
        expect(screen.getAllByText('90,000 per year', { selector: '.sr-only' })).toHaveLength(2);
        view.rerender(
            <AiInsightsAverageSalaryBox
                professionalTitle="Synthetic"
                occupation={occupation()}
                suggestedOccupations={[next]}
            />
        );
        expect(screen.getAllByText('85,000 per year', { selector: '.sr-only' })).toHaveLength(2);
    });
    it('keeps the mobile role sheet presentation', () => {
        state.mobile = true;
        render(
            <AiInsightsAverageSalaryBox
                professionalTitle="Synthetic"
                occupation={occupation()}
                suggestedOccupations={[occupation()]}
                salaryType="per_hour"
            />
        );
        fireEvent.click(screen.getByRole('button', { name: 'Choose role' }));
        const element = state.modal.mock.calls[0][0] as React.ReactElement<{
            variant: string;
            salaryType: string;
        }>;
        expect(element.props.variant).toBe('sheet');
        expect(element.props.salaryType).toBe('per_hour');
        fireEvent.pointerDown(document.body);
        expect(screen.getByRole('button', { name: 'Choose role' })).toHaveAttribute(
            'aria-expanded',
            'true'
        );
        expect(document.querySelector('figure')!.inert).toBe(true);
        const options = state.modal.mock.calls[0][1] as { onClose: () => void };
        act(() => options.onClose());
        expect(screen.getByRole('button', { name: 'Choose role' })).toHaveAttribute(
            'aria-expanded',
            'false'
        );
        expect(document.querySelector('figure')!.inert).toBe(false);
    });
    it('restores chart interaction when the desktop picker closes on an outside pointer', () => {
        render(
            <AiInsightsAverageSalaryBox
                professionalTitle="Synthetic"
                occupation={occupation()}
                suggestedOccupations={[occupation()]}
            />
        );
        const trigger = screen.getByRole('button', { name: 'Choose role' });
        fireEvent.click(trigger);
        expect(document.querySelector('figure')!.inert).toBe(true);
        fireEvent.pointerDown(document.body);
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
        expect(document.querySelector('figure')!.inert).toBe(false);
    });
});

describe('AI Insights role wages', () => {
    it.each(['popover', 'sheet'] as const)(
        'shows supplied median labels without nested buttons in %s',
        variant => {
            const onSelect = vi.fn();
            render(
                <AiInsightsRoleMenu
                    selectedOccupation={null}
                    handleSelectOccupation={onSelect}
                    suggestedOccupations={[occupation()]}
                    salaryType="per_hour"
                    variant={variant}
                />
            );
            const button = screen.getByRole('button', {
                name: /Synthetic wage occupation.*Median hourly wage.*31.75 per hour/,
            });
            expect(button.querySelector('button')).toBeNull();
            fireEvent.click(button);
            expect(onSelect).toHaveBeenCalledWith(occupation());
        }
    );
    it('does not convert annual role wages, including search results', () => {
        state.searchResults = [occupation([{ ...annual }], 'Annual-only synthetic role')];
        render(
            <AiInsightsRoleMenu
                selectedOccupation={null}
                handleSelectOccupation={vi.fn()}
                suggestedOccupations={[]}
                salaryType="per_hour"
            />
        );
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'annual' } });
        expect(
            screen.getByRole('button', {
                name: /Annual-only synthetic role.*Median wage unavailable/,
            })
        ).toBeInTheDocument();
    });
    it('keeps a zero median', () => {
        render(
            <AiInsightsRoleMenu
                selectedOccupation={null}
                handleSelectOccupation={vi.fn()}
                suggestedOccupations={[occupation([{ ...hourly, Median: '0' }])]}
                salaryType="per_hour"
            />
        );
        expect(screen.getByRole('button', { name: /0 per hour/ })).toBeInTheDocument();
    });
});

describe('market comparison presentation', () => {
    const draw = (overrides: Partial<WageItem> = {}, salary = '85000') =>
        render(
            <AiInsightsMarketComparisonBox
                professionalTitle="Synthetic"
                occupation={occupation([{ ...annual, ...overrides }])}
                salaryData={{ salary, salaryType: 'per_year' }}
            />
        );
    it.each([
        ['30000', 'below the reported 10th-percentile wage'],
        ['39999.99', 'below the reported 10th-percentile wage'],
        ['40000', 'estimated to exceed 10%'],
        ['70000', 'estimated to exceed 38%'],
        ['85000', 'estimated to exceed 50%'],
        ['160000', 'estimated to exceed 90%'],
        ['160000.01', 'above the reported 90th-percentile wage'],
        ['205000', 'above the reported 90th-percentile wage'],
    ] as const)(
        'describes reported boundaries without changing marker positions for %s',
        (salary, wording) => {
            draw({}, salary);
            expect(screen.getByText(new RegExp(wording))).toBeInTheDocument();
            expect(screen.getByRole('img')).toHaveAccessibleName(new RegExp(wording));
            expect(screen.queryByText(/more than|exceed (0|100)%/)).not.toBeInTheDocument();
            expect(screen.getByTestId('market-pay-marker').style.left).toBe(
                `${Math.min(100, (Number(salary) / Math.max(160000, Number(salary), 1)) * 100)}%`
            );
        }
    );
    it.each([{ Pct25: '' }, { Median: 'N/A' }, { Pct10: 'not-a-wage' }, { Pct75: '999999' }])(
        'guards comparison independently of valid statistics: %j',
        overrides => {
            draw(overrides);
            expect(
                screen.getByText('The market comparison percentage is unavailable.')
            ).toBeInTheDocument();
            expect(screen.queryByTestId('market-comparison-scale')).not.toBeInTheDocument();
            expect(
                screen.getByText('160,000 per year', { selector: '.sr-only' })
            ).toBeInTheDocument();
            if (!overrides.Median)
                expect(
                    screen.getByText('85,000 per year', { selector: '.sr-only' })
                ).toBeInTheDocument();
        }
    );
    it('preserves personal-pay parsing and does not invent a zero when pay is absent', () => {
        draw({}, '$85,000');
        expect(screen.getByTestId('market-pay-marker').style.left).toBe('53.125%');
    });
    it.each(['30000', '205000'])(
        'does not describe a boundary when the comparison is inconsistent for pay %s',
        salary => {
            draw({ Pct25: '999999' }, salary);
            expect(
                screen.getByText('The market comparison percentage is unavailable.')
            ).toBeInTheDocument();
            expect(
                screen.queryByText(/below the reported|above the reported/)
            ).not.toBeInTheDocument();
        }
    );
    it.each([
        ['12.2499', 'below the reported 10th-percentile wage'],
        ['12.25', 'estimated to exceed 10%'],
        ['31.75', 'estimated to exceed 50%'],
        ['65.75', 'estimated to exceed 90%'],
        ['65.7501', 'above the reported 90th-percentile wage'],
    ])('uses unrounded supplied hourly boundaries for pay %s', (salary, wording) => {
        render(
            <AiInsightsMarketComparisonBox
                professionalTitle="Synthetic"
                occupation={occupation()}
                salaryType="per_hour"
                salaryData={{ salary, salaryType: 'per_hour' }}
            />
        );
        expect(screen.getByText(new RegExp(wording))).toBeInTheDocument();
        expect(screen.getByRole('img')).toHaveAccessibleName(new RegExp(wording));
    });
    it('retains wage statistics when personal pay is missing', () => {
        draw({}, '');
        expect(screen.queryByTestId('market-comparison-scale')).not.toBeInTheDocument();
        expect(screen.getByText('85,000 per year', { selector: '.sr-only' })).toBeInTheDocument();
    });
    it('retains the median and P10 when P90 is missing', () => {
        draw({ Pct90: '' });
        expect(screen.queryByTestId('market-comparison-scale')).not.toBeInTheDocument();
        expect(screen.getByText('85,000 per year', { selector: '.sr-only' })).toBeInTheDocument();
        expect(screen.getByText('40,000 per year', { selector: '.sr-only' })).toBeInTheDocument();
        expect(screen.getByText('Wage information unavailable.')).toBeInTheDocument();
    });
    it('does not manufacture hourly comparisons from annual data', () => {
        render(
            <AiInsightsMarketComparisonBox
                professionalTitle="Synthetic"
                occupation={occupation([{ ...annual }])}
                salaryType="per_hour"
                salaryData={{ salary: '40', salaryType: 'per_hour' }}
            />
        );
        expect(screen.getByText('Hourly wage data unavailable.')).toBeInTheDocument();
        expect(screen.queryByTestId('market-comparison-scale')).not.toBeInTheDocument();
    });
    it('uses the supplied hourly row and preserves its numeric scale', () => {
        render(
            <AiInsightsMarketComparisonBox
                professionalTitle="Synthetic"
                occupation={occupation()}
                salaryType="per_hour"
                salaryData={{ salary: '31.75', salaryType: 'per_hour' }}
            />
        );
        expect(screen.getByText(/estimated to exceed 50%/)).toBeInTheDocument();
        expect(screen.getByRole('img')).toHaveAccessibleName(/median: 31.75.*per hour/);
    });
    it('preserves zero wages without a zero-span comparison', () => {
        draw({ Pct10: '0', Pct25: '0', Median: '0', Pct75: '0', Pct90: '0' }, '0');
        expect(screen.getAllByText('0 per year', { selector: '.sr-only' })).toHaveLength(3);
        expect(screen.queryByTestId('market-comparison-scale')).not.toBeInTheDocument();
    });
});

describe('P90 location wages', () => {
    it.each(['160000+', '-1', '160oops'])('omits invalid P90 %j without inventing zero', Pct90 => {
        state.locations = [location('Invalid synthetic location', [{ ...annual, Pct90 }])];
        render(<AiPathwayTopPayLocations occupation={occupation()} />);
        expect(screen.queryByText('Invalid synthetic location')).not.toBeInTheDocument();
        expect(screen.getByText('Annual wage data unavailable.')).toBeInTheDocument();
    });
    it.each([true, false])('sorts matching-unit P90 values including zero, compact=%j', compact => {
        state.locations = [
            location('Low', [{ ...hourly, Pct90: '20' }]),
            location('Annual only', [{ ...annual }]),
            location('High', [{ ...hourly, Pct90: '60' }]),
            location('Missing', [{ ...hourly, Pct90: 'N/A' }]),
            location('Zero', [
                { ...hourly, Pct10: '0', Pct25: '0', Median: '0', Pct75: '0', Pct90: '0' },
            ]),
        ];
        const { container } = render(
            <AiPathwayTopPayLocations
                occupation={occupation()}
                salaryType="per_hour"
                compact={compact}
            />
        );
        expect(screen.getByText('90th-percentile wages')).toBeInTheDocument();
        expect(screen.queryByText('Annual only')).not.toBeInTheDocument();
        expect(screen.queryByText('Missing')).not.toBeInTheDocument();
        expect(container.textContent!.indexOf('High')).toBeLessThan(
            container.textContent!.indexOf('Low')
        );
        expect(screen.getByText('0 per hour', { selector: '.sr-only' })).toBeInTheDocument();
        expect(container.textContent).not.toContain('$');
    });
    it('retains the supplied annual P90 instead of median', () => {
        state.locations = [location('Synthetic location', [{ ...annual }])];
        render(<AiPathwayTopPayLocations occupation={occupation()} />);
        expect(screen.getByText('160,000 per year', { selector: '.sr-only' })).toBeInTheDocument();
        expect(screen.queryByText('85,000')).not.toBeInTheDocument();
    });
    it('renders loading and missing-unit states', () => {
        state.locationLoading = true;
        const view = render(<AiPathwayTopPayLocations occupation={occupation()} />);
        expect(screen.getByText('Finding top pay locations…')).toBeInTheDocument();
        state.locationLoading = false;
        view.rerender(<AiPathwayTopPayLocations occupation={occupation()} salaryType="per_hour" />);
        expect(screen.getByText('Hourly wage data unavailable.')).toBeInTheDocument();
    });
    it('localizes labels and values in Arabic', () => {
        state.locale = 'ar';
        setLocale('ar', { reload: false });
        state.locations = [location('Synthetic location', [{ ...hourly }])];
        render(
            <AiPathwayTopPayLocations occupation={occupation()} salaryType="per_hour" compact />
        );
        expect(screen.getByText('الأجور عند المئين التسعين')).toBeInTheDocument();
        expect(
            screen.getByText(
                new Intl.NumberFormat('ar', { maximumFractionDigits: 2 }).format(65.75)
            )
        ).toBeInTheDocument();
    });
});

// Optional API metadata is invented; these tests do not use a provider capture.
const verifiedOccupation = (): OccupationDetailsResponse => {
    const result = occupation();
    return {
        ...result,
        Wages: { ...result.Wages, WageYear: '2001', Metadata: SYNTHETIC_WAGE_METADATA },
    };
};
describe('optional wage metadata integration', () => {
    it('propagates verified currency, source and disclaimer through the widget', () => {
        render(
            <AiInsightsAverageSalaryBox
                professionalTitle="Synthetic"
                occupation={verifiedOccupation()}
                suggestedOccupations={[]}
            />
        );
        expect(
            screen.getAllByText('$85,000 per year · USD', { selector: '.sr-only' })
        ).toHaveLength(2);
        expect(screen.getByRole('link', { name: /Source: U.S. Department/ })).toHaveAttribute(
            'href',
            'https://www.bls.gov/oes/'
        );
        expect(screen.getByText('Wage data: 2001')).toBeVisible();
        expect(screen.getByText(/not a prediction of your pay/)).toBeVisible();
    });
    it('keeps role context compact and free of nested links or disclaimers', () => {
        const { container } = render(
            <AiInsightsRoleMenu
                selectedOccupation={null}
                handleSelectOccupation={vi.fn()}
                suggestedOccupations={[verifiedOccupation()]}
            />
        );
        expect(
            screen.getByRole('button', { name: /Synthetic wage occupation.*85,000 per year · USD/ })
        ).toHaveTextContent('$85,000');
        expect(
            screen.queryByText(/Wage data:|BLS OEWS|Synthetic test area/)
        ).not.toBeInTheDocument();
        expect(screen.queryByText('Currency unavailable.')).not.toBeInTheDocument();
        expect(container.querySelector('button a')).toBeNull();
        expect(screen.queryByText(/not a prediction/)).not.toBeInTheDocument();
    });
    it('adds occupation currency to market statistics without changing personal pay or position', () => {
        render(
            <AiInsightsMarketComparisonBox
                professionalTitle="Synthetic"
                occupation={verifiedOccupation()}
                salaryData={{ salary: '85000', salaryType: 'per_year' }}
            />
        );
        expect(screen.getByTestId('market-pay-marker').style.left).toBe('53.125%');
        expect(screen.getByText('$85,000')).toBeVisible();
        expect(
            screen.getByText('85,000 per year · USD', { selector: '.sr-only' })
        ).toBeInTheDocument();
        expect(screen.getByRole('img')).toHaveAccessibleName(/Your pay: 85,000 per year\./);
        expect(screen.getByRole('img')).toHaveAccessibleName(/Occupation wage currency: USD/);
    });
    it('withholds unverified location currency without displaying an attribution footer', () => {
        state.locationMetadata = {
            provider: 'CareerOneStop',
            sourceStatus: 'available',
            source: {
                DataSourceName: 'Synthetic regional survey',
                DataSourceUrl: 'https://regional.example.test/',
                DataVintageOrVersion: 'May 1999',
            },
        };
        state.locations = [
            location('Synthetic location', [{ ...annual, AreaName: 'Synthetic local coverage' }]),
        ];
        render(<AiPathwayTopPayLocations occupation={verifiedOccupation()} />);
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
        expect(screen.queryByText(/Synthetic local coverage/)).not.toBeInTheDocument();
        expect(screen.queryByText('Reference year unavailable')).not.toBeInTheDocument();
        expect(screen.queryByText(/not a prediction/)).not.toBeInTheDocument();
        expect(screen.getByText('Currency unavailable.')).toBeVisible();
        expect(screen.queryByText('Wage data: 2001')).not.toBeInTheDocument();
        expect(screen.queryByText(/BLS OEWS/)).not.toBeInTheDocument();
    });
});

it.each(['per_year', 'per_hour'] as const)(
    'formats only independently verified location USD amounts for %s',
    salaryType => {
        state.locationMetadata = SYNTHETIC_WAGE_METADATA;
        state.locations = [location('Synthetic location', [annual, hourly])];
        render(
            <AiPathwayTopPayLocations occupation={verifiedOccupation()} salaryType={salaryType} />
        );
        expect(screen.getByText(salaryType === 'per_year' ? '$160,000' : '$65.75')).toBeVisible();
        expect(screen.queryByText('Currency: USD')).not.toBeInTheDocument();
        expect(screen.getByText('90th-percentile wages · USD')).toBeVisible();
        expect(
            screen.queryByText(salaryType === 'per_year' ? 'per year · USD' : 'per hour · USD')
        ).not.toBeInTheDocument();
        expect(screen.getByText(salaryType === 'per_year' ? 'per year' : 'per hour')).toBeVisible();
        expect(screen.queryByText(/not a prediction/)).not.toBeInTheDocument();
        expect(
            screen.getByText(
                salaryType === 'per_year' ? '$160,000 per year · USD' : '$65.75 per hour · USD',
                { selector: '.sr-only' }
            )
        ).toBeInTheDocument();
    }
);

it('does not override conflicting location metadata or borrow verified national currency', () => {
    state.locationMetadata = {
        ...SYNTHETIC_WAGE_METADATA,
        sourceStatus: 'conflicting',
        currency: undefined,
    };
    state.locations = [location('Synthetic location', [annual])];
    const { container } = render(<AiPathwayTopPayLocations occupation={verifiedOccupation()} />);
    expect(screen.getByText('160,000')).toBeVisible();
    expect(screen.getByText('Currency unavailable.')).toBeVisible();
    expect(container.textContent).not.toMatch(/\$|USD/);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText(/not a prediction/)).not.toBeInTheDocument();
});

it.each([
    ['en', '90th-percentile wages · USD'],
    ['es', 'Salarios del percentil 90 · USD'],
    ['fr', 'Salaires au 90e percentile · USD'],
    ['ar', 'الأجور عند المئين التسعين · USD'],
])('localizes the single location currency subtitle in %s', (locale, subtitle) => {
    state.locale = locale;
    setLocale(locale as 'en' | 'es' | 'fr' | 'ar', { reload: false });
    state.locationMetadata = SYNTHETIC_WAGE_METADATA;
    state.locations = [location('Synthetic location', [annual, hourly])];
    render(<AiPathwayTopPayLocations occupation={verifiedOccupation()} salaryType="per_hour" />);
    expect(screen.getByText(subtitle)).toBeVisible();
    expect(screen.queryByText(/not a prediction/)).not.toBeInTheDocument();
});

describe('market comparison axis label formatting', () => {
    it.each([
        ['en', '80', ['0', '20.00', '40.00', '60.00', '80.00']],
        ['fr', '100.4', ['0', '25,10', '50,20', '75,30', '100,40']],
    ] as const)(
        'uses two localized hourly decimals except zero in %s',
        (locale, salary, labels) => {
            state.locale = locale;
            setLocale(locale, { reload: false });
            render(
                <AiInsightsMarketComparisonBox
                    professionalTitle="Synthetic"
                    occupation={occupation()}
                    salaryType="per_hour"
                    salaryData={{ salary, salaryType: 'per_hour' }}
                />
            );
            const ticks = screen
                .getByTestId('market-comparison-scale')
                .querySelector('[aria-hidden="true"]')!;
            expect([...ticks.children].map(tick => tick.textContent)).toEqual(labels);
            [...ticks.children].forEach((tick, index) => {
                expect(parseFloat((tick as HTMLElement).style.left)).toBeCloseTo(index * 25);
            });
            expect(screen.getByTestId('market-pay-marker').style.left).toBe('100%');
            expect(
                screen.getByText(locale === 'fr' ? '31,75' : '31.75', { selector: 'bdi' })
            ).toBeVisible();
        }
    );
    it.each([
        ['en', ['0', '10,000', '20,000', '30,000', '40,000']],
        ['fr', ['0', '10\u202f000', '20\u202f000', '30\u202f000', '40\u202f000']],
    ] as const)('keeps annual axis labels grouped with no decimals in %s', (locale, labels) => {
        state.locale = locale;
        setLocale(locale, { reload: false });
        render(
            <AiInsightsMarketComparisonBox
                professionalTitle="Synthetic"
                occupation={occupation()}
                salaryData={{ salary: '40000000', salaryType: 'per_year' }}
            />
        );
        const ticks = screen
            .getByTestId('market-comparison-scale')
            .querySelector('[aria-hidden="true"]')!;
        expect([...ticks.children].map(tick => tick.textContent)).toEqual(labels);
    });
});

it.each(['per_year', 'per_hour'] as const)(
    'keeps role results concise and currency accessible for %s',
    salaryType => {
        const selected = vi.fn();
        const role = verifiedOccupation();
        role.OnetTitle =
            'Synthetic senior occupation with a deliberately long multidisciplinary specialty name';
        const { container } = render(
            <AiInsightsRoleMenu
                selectedOccupation={null}
                handleSelectOccupation={selected}
                suggestedOccupations={[role]}
                salaryType={salaryType}
            />
        );
        const button = screen.getByRole('button', { name: new RegExp(role.OnetTitle) });
        expect(button).toHaveAccessibleName(/USD/);
        expect(screen.getByText(salaryType === 'per_year' ? '$85,000' : '$31.75')).toBeVisible();
        expect(screen.getByText(role.OnetTitle)).toHaveClass('whitespace-normal', 'break-words');
        expect(screen.getByText(role.OnetTitle)).not.toHaveClass('truncate');
        expect(container.querySelector('button a')).toBeNull();
        expect(
            screen.queryByText(/Wage data:|BLS OEWS|Synthetic test area|not a prediction/)
        ).not.toBeInTheDocument();
        fireEvent.click(button);
        expect(selected).toHaveBeenCalledWith(role);
    }
);
it('retains visible unknown-currency information in role results without borrowing metadata', () => {
    render(
        <AiInsightsRoleMenu
            selectedOccupation={null}
            handleSelectOccupation={vi.fn()}
            suggestedOccupations={[occupation()]}
        />
    );
    expect(screen.getByText('85,000')).toBeVisible();
    expect(screen.getByText('Currency unavailable.')).toBeVisible();
    expect(
        screen.queryByText(/Source unavailable|Reference year unavailable|Area unavailable/)
    ).not.toBeInTheDocument();
});
