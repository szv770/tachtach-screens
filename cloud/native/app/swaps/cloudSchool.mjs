/** Instead of src/server/cloudSchool.js: what only the school's Durable Object knows (src/school.mjs). */
export const moveGoingOn = () => __host.school.moving();
export const nightlyBackup = () => __host.school.lastBackup();
export const keepsFiles = () => __host.school.keepsFiles();
