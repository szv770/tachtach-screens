/** Instead of sharp (a compiled program Cloudflare can not run). Pictures come in step 6; until then every use says so. */
import { notInCloudYet } from '../../../../src/server/cloudNative.js';

const unavailable = () => { throw Object.assign(new Error(notInCloudYet('Working on pictures')), { code: 'not_in_cloud', status: 501, clientSafe: true }); };
export default Object.assign(unavailable, { cache: () => ({}), concurrency: () => 1, simd: () => false, versions: {} });
