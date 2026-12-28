/** What the bundle hands to the school's Durable Object: the real app from src/server, started on a private in-memory "port". */
import http from 'node:http';
import { ensureDataDir } from '../../../src/server/storage.js';
import { createApp } from '../../../src/server/app.js';
import * as jobs from './jobs.mjs';

export async function start(port) {
  await ensureDataDir();
  const server = http.createServer(createApp());
  server.listen(port);
  return { jobs, stop: () => server.close() };
}
