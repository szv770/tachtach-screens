/** Instead of puppeteer-core: there is no browser program in the cloud (PDF pages fall back to the printable web page). */
import { notInCloudYet } from '../../../../src/server/cloudNative.js';

const launch = async () => { throw Object.assign(new Error(notInCloudYet('A helper browser')), { code: 'not_in_cloud' }); };
export { launch };
export default { launch };
