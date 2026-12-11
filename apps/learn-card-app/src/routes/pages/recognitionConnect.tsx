import { PAGES } from '../../routing/pages';
import { pageClientLoader } from '../../routing/pageLoader';

export const clientLoader = pageClientLoader(PAGES.recognitionConnect);

export default PAGES.recognitionConnect.Component;
