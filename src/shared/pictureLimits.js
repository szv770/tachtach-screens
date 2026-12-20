/** How big a picture the AI connector may carry as base64 (shared by the tool schema and the server). */
export const MAX_PICTURE_BYTES = 6 * 1024 * 1024;
export const MAX_BASE64_CHARS = Math.ceil(MAX_PICTURE_BYTES / 3) * 4;
