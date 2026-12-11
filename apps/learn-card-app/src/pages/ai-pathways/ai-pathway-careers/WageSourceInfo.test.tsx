import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { WageSourceInfo } from './WageSourceInfo';
import { resolveWageAttribution } from './wage-presentation.metadata';
import { SYNTHETIC_WAGE_METADATA } from './__fixtures__/synthetic-wage-occupation';

afterEach(cleanup);
const attribution = resolveWageAttribution(
    SYNTHETIC_WAGE_METADATA,
    { AreaName: 'Synthetic area' },
    '2001'
);
it('renders complete visible attribution, safe link and the exact disclaimer', () => {
    render(<WageSourceInfo attribution={attribution} />);
    expect(screen.getByRole('link', { name: /Source: U.S. Department/ })).toHaveAttribute(
        'href',
        'https://www.bls.gov/oes/'
    );
    expect(screen.getByRole('link')).toHaveAttribute('rel', 'noopener noreferrer');
    for (const text of ['Wage data: 2001', 'Area: Synthetic area', 'Currency: USD'])
        expect(screen.getByText(new RegExp(text))).toBeVisible();
    expect(
        screen.getByText(
            'These figures describe wages for this occupation, not a prediction of your pay. Pay varies by location, experience, and employer.'
        )
    ).toBeVisible();
});
it('keeps an unnamed dataset unavailable with a separate methodology link and verified currency', () => {
    const resolved = resolveWageAttribution(
        {
            ...SYNTHETIC_WAGE_METADATA,
            source: { ...SYNTHETIC_WAGE_METADATA.source, DataSourceName: undefined },
        },
        { AreaName: 'Synthetic area' },
        '2001'
    );
    render(<WageSourceInfo attribution={resolved} />);
    expect(screen.getByText('Source unavailable.')).toBeVisible();
    const link = screen.getByRole('link', { name: 'Dataset or methodology' });
    expect(link).toHaveAttribute('href', SYNTHETIC_WAGE_METADATA.source.DataSourceUrl);
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(
        screen.queryByText(new RegExp(SYNTHETIC_WAGE_METADATA.publisher))
    ).not.toBeInTheDocument();
    expect(screen.getByText('Currency: USD')).toBeVisible();
});
it('does not link or display the publisher when dataset name and URL are absent', () => {
    render(
        <WageSourceInfo
            attribution={resolveWageAttribution(
                { ...SYNTHETIC_WAGE_METADATA, source: {} },
                {},
                '2001'
            )}
        />
    );
    expect(screen.getByText('Source unavailable.')).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(
        screen.queryByText(new RegExp(SYNTHETIC_WAGE_METADATA.publisher))
    ).not.toBeInTheDocument();
    expect(screen.getByText('Currency: USD')).toBeVisible();
});
it.each(['malformed', 'conflicting'])(
    'does not expose a dataset link or currency from %s metadata',
    sourceStatus => {
        render(
            <WageSourceInfo
                attribution={resolveWageAttribution(
                    { ...SYNTHETIC_WAGE_METADATA, sourceStatus },
                    {},
                    '2001'
                )}
            />
        );
        expect(screen.getByText('Source unavailable.')).toBeVisible();
        expect(screen.getByText('Currency unavailable.')).toBeVisible();
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
        expect(
            screen.queryByText(new RegExp(SYNTHETIC_WAGE_METADATA.publisher))
        ).not.toBeInTheDocument();
    }
);
it('makes each missing field visibly unavailable', () => {
    render(<WageSourceInfo attribution={{}} />);
    for (const text of [
        'Source unavailable.',
        'Reference year unavailable',
        'Area unavailable',
        'Currency unavailable.',
    ])
        expect(screen.getByText(new RegExp(text))).toBeVisible();
});
it('renders compact context without links or repeated disclaimers inside selectable rows', () => {
    render(
        <button type="button">
            <WageSourceInfo attribution={attribution} compact />
        </button>
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText(/not a prediction/)).not.toBeInTheDocument();
    expect(screen.getByRole('button')).toHaveTextContent('Currency: USD');
});
it('never creates a clickable link from an unsafe URL', () => {
    render(<WageSourceInfo attribution={{ ...attribution, sourceUrl: 'javascript:alert(1)' }} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText(/Source: BLS OEWS/)).toBeVisible();
});

it.each([
    ['sourceName', 'Source unavailable.'],
    ['referenceYear', 'Reference year unavailable'],
    ['area', 'Area unavailable'],
    ['currencyCode', 'Currency unavailable.'],
] as const)('keeps other attribution fields visible when %s alone is absent', (field, message) => {
    render(<WageSourceInfo attribution={{ ...attribution, [field]: undefined }} />);
    expect(screen.getByText(message)).toBeVisible();
    if (field !== 'referenceYear') expect(screen.getByText('Wage data: 2001')).toBeVisible();
    if (field !== 'area') expect(screen.getByText('Area: Synthetic area')).toBeVisible();
    if (field !== 'currencyCode') expect(screen.getByText('Currency: USD')).toBeVisible();
    expect(screen.getByText(/not a prediction of your pay/)).toBeVisible();
});
