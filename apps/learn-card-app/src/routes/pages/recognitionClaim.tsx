import { PAGES } from '../../routing/pages';
import { pageClientLoader } from '../../routing/pageLoader';

export const clientLoader = pageClientLoader(PAGES.recognitionClaim);

export default PAGES.recognitionClaim.Component;
