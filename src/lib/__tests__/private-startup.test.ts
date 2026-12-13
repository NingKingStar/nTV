/** @jest-environment node */
/* eslint-disable @typescript-eslint/no-var-requires */
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';

jest.mock('../../../server.js', () => ({}));
jest.mock('../../../scripts/generate-manifest.js', () => ({}));
jest.mock('http', () => ({ get: jest.fn() }));

const original = process.env;

function start(enabled = true) {
  const secret = randomBytes(24).toString('hex');
  process.env = {
    NODE_ENV: 'test',
    HOSTNAME: 'external.invalid',
    CRON_PASSWORD: enabled ? secret : '',
  };
  const log = jest.fn();
  for (const level of ['log', 'warn', 'error'] as const)
    jest.spyOn(console, level).mockImplementation(log);
  const requests: {
    path: string;
    fail: () => void;
    timeout: () => void;
    respond: (code: number) => void;
  }[] = [];
  const http = require('http') as { get: jest.Mock };
  http.get.mockImplementation(
    (url: string, callback: (response: EventEmitter) => void) => {
      const target = new URL(url);
      expect(target.origin).toBe('http://127.0.0.1:3000');
      const socket = new EventEmitter();
      const fail = () => socket.emit('error', Error(secret));
      let timeout: () => void;
      requests.push({
        path: target.pathname.startsWith('/api/cron/')
          ? 'cron'
          : target.pathname,
        fail,
        timeout: () => timeout(),
        respond: (code) => {
          const response = Object.assign(new EventEmitter(), {
            statusCode: code,
            resume: jest.fn(),
          });
          callback(response);
          response.emit('data', secret);
          response.emit('end');
          expect(response.resume).toHaveBeenCalledTimes(1);
        },
      });
      return Object.assign(socket, {
        setTimeout: (_ms: number, handler: () => void) => {
          timeout = handler;
        },
        destroy: fail,
      });
    }
  );
  require('../../../start.js');
  return {
    requests,
    safe: () => !JSON.stringify(log.mock.calls).includes(secret),
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetModules();
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
  process.env = original;
});

test('cold start retries refused, timed-out and non-2xx probes before scheduling exactly once', () => {
  const { requests, safe } = start();
  jest.advanceTimersByTime(1000);
  requests[0].fail();
  jest.advanceTimersByTime(1000);
  requests[1].timeout();
  requests[1].respond(200);
  jest.advanceTimersByTime(1000);
  requests[2].respond(503);
  jest.advanceTimersByTime(1000);
  requests[3].respond(200);
  jest.advanceTimersByTime(3000);
  requests[4].respond(500);
  jest.advanceTimersByTime(3600000);
  requests[5].fail();
  expect(requests.map((r) => r.path)).toEqual([
    '/login',
    '/login',
    '/login',
    '/login',
    'cron',
    'cron',
  ]);
  expect(jest.getTimerCount()).toBe(1);
  expect(safe()).toBe(true);
});

test('without the private cron setting no job is registered', () => {
  const { requests } = start(false);
  jest.advanceTimersByTime(1000);
  requests[0].respond(200);
  jest.advanceTimersByTime(7200000);
  expect(requests).toHaveLength(1);
  expect(jest.getTimerCount()).toBe(0);
});
