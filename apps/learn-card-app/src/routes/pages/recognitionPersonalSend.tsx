import { PAGES } from '../../routing/pages';
import { pageClientLoader } from '../../routing/pageLoader';

export const clientLoader = pageClientLoader(PAGES.recognitionPersonalSend);

export default PAGES.recognitionPersonalSend.Component;
