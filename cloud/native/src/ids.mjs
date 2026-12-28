/** A school's permanent id: random, never its name or address, never reused. */
export const SCHOOL_ID = /^s-[a-z0-9]{8,32}$/;
export const newSchoolId = () => `s-${Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => (b % 32).toString(32)).join('')}`;
