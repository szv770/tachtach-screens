/** Instead of src/server/mcp/previewToken.js: the signing key comes from the school's stored cloud-keys.json, so "preview, then yes" survives a nap. */
import { createPreviewSigner } from '../../../../src/server/mcp/previewToken.js?real';

export { PREVIEW_TTL_MS, REFUSAL, canonicalJson, createPreviewSigner } from '../../../../src/server/mcp/previewToken.js?real';
export const previewSigner = createPreviewSigner({ secret: Buffer.from(__host.previewKey, 'base64') });
