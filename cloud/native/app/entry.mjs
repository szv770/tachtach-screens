/** What the bundle hands to the school's Durable Object: the real app from src/server, started on a private in-memory "port". */
import http from 'node:http';
import { ensureDataDir } from '../../../src/server/storage.js';
import { createApp } from '../../../src/server/app.js';
import * as jobs from './jobs.mjs';
import * as line from '../../../src/server/lineGate.js';

export async function start(port) {
  await ensureDataDir();
  const server = http.createServer(createApp());
  server.listen(port);
  return { jobs, line, stop: () => server.close() };
}
