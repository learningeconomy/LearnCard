import { PAGES } from '../../routing/pages';
import { pageClientLoader } from '../../routing/pageLoader';

export const clientLoader = pageClientLoader(PAGES.recognitionApprovalSettings);

export default PAGES.recognitionApprovalSettings.Component;
