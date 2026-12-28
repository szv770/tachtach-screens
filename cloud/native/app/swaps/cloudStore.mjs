/** Instead of src/server/cloudStore.js: a document goes to the school's own database (src/school.mjs) before the save is reported as done. */
import { noteRefusal } from '../../../../src/server/cloudNative.js';

export const cloudEnabled = () => true;
export async function storeDocument(name, json) {
  try { await __host.store.put(name, json); } catch (e) { if (e.refused) noteRefusal(e.message); throw e; }
}
export const forgetDocument = (name) => __host.store.remove(name);
export const storeIsTheOnlyCopy = () => true;
export const largeDocuments = () => __host.store.large();
export const sweep = async () => {};
export const startSweeping = () => null;
export const restore = async () => {};
