import moment from 'moment';
// This import must precede the locale modules: evaluating them changes Moment's default.
import { previousMomentLocale } from './momentLocaleBeforeRegistration';
import 'moment/dist/locale/ar';
import 'moment/dist/locale/es';
import 'moment/dist/locale/fr';

// Registering a Moment locale also selects it globally. Keep existing callers' default intact.
moment.locale(previousMomentLocale);
