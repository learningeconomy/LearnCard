/** LC-2462: each connected app (a consented ConsentFlow contract) has its own page. */
export const APP_DETAIL_ROUTE = '/privacy-and-data/apps/:id';

/** The page for one consented contract, keyed by its terms URI. */
export const appDetailPath = (termsUri: string): string =>
    `/privacy-and-data/apps/${encodeURIComponent(termsUri)}`;
