/** Instead of node:child_process: every program is "not installed", which the app already handles. */
const missing = (cmd) => Object.assign(new Error(`spawn ${cmd} ENOENT`), { code: 'ENOENT', errno: -2, syscall: `spawn ${cmd}` });
const callback = (args) => args.findLast?.((a) => typeof a === 'function');
const failing = (cmd, ...args) => {
  const cb = callback(args);
  const child = { pid: undefined, stdout: null, stderr: null, stdin: null, on(ev, fn) { if (ev === 'error') queueMicrotask(() => fn(missing(cmd))); return child; }, once(ev, fn) { return child.on(ev, fn); }, kill: () => false, unref() {} };
  if (cb) queueMicrotask(() => cb(missing(cmd), '', ''));
  return child;
};
export const execFile = failing; export const exec = failing; export const spawn = failing; export const fork = failing;
export const execFileSync = (cmd) => { throw missing(cmd); };
export const execSync = execFileSync;
export const spawnSync = (cmd) => ({ status: null, signal: null, error: missing(cmd), stdout: '', stderr: '' });
export default { execFile, exec, spawn, fork, execFileSync, execSync, spawnSync };
