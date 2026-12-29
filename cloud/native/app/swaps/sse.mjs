/** Instead of src/server/sse.js: the same names, but what they say goes over the school's live lines (src/lines.mjs), which outlive a nap. */
const { line } = __host;
export const broadcast = (type, data) => line.tell('screens', type, data);
export const broadcastToAll = (type, data) => line.tell('all', type, data);
export const broadcastToPreview = (type, data) => line.tell('previews', type, data);
export const getKioskClientCount = () => line.count('tv');
export const getViewerClientCount = () => line.count('viewer');
export const getClientCount = () => line.count();
export const getKioskConnectedSince = () => line.tvSince();
export const getKioskLastSeenAt = () => line.tvSeen();
export const getOnlineScreens = () => line.tvKeys();
export const getScreenSeen = () => line.tvSeenAll();
export const noteScreen = (key, note) => line.tvNote(key, note);
export const getScreenNotes = () => line.tvNotes();
/** SSE itself: GET /stream is lineGate.js here, so nobody calls these. */
const never = () => { throw new Error('The cloud version has no SSE.'); };
export { never as addClient, never as sendToClient };
