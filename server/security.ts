import crypto from 'node:crypto';
import type { ErrorRequestHandler, Request, RequestHandler, Response } from 'express';
import {
  LAB_LIMITS,
  SESSION_TOKEN_HEADER,
  isLabError,
  labError,
  truncate,
  type LabError,
} from '@shared/index';
import { invalidRequest, sendFailure } from './http';
import { LabException } from './lab-exception';
import type { Logger } from './logger';

export const HTML_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // Fluent UI injects <style> tags at runtime, so styles (and only styles) allow inline.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

const API_PATH = /^\/api(?:\/|$)/i;
const QUIET_API_PATH = /^\/api\/(?:health|session)\/?$/i;
const SESSION_PATH = /^\/api\/session\/?$/i;
const HOST_HEADER = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::\d{1,5})?$/i;
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const isApiPath = (path: string): boolean => API_PATH.test(path);

export function applyHtmlHeaders(res: Response): void {
  res.setHeader('Content-Security-Policy', HTML_CSP);
}

export function createSessionToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

/** Headers every response carries, including the rejections produced by the guards below. */
export const securityHeaders: RequestHandler = (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (isApiPath(req.path)) res.setHeader('Cache-Control', 'no-store');
  next();
};

/** Refuses requests not addressed to a loopback name, which is what a DNS-rebinding page would send. */
export const hostGuard: RequestHandler = (req, res, next) => {
  const hostname = HOST_HEADER.exec((req.headers.host ?? '').trim())?.[1]?.toLowerCase();
  if (hostname && LOCAL_HOSTNAMES.has(hostname)) {
    next();
    return;
  }
  sendFailure(
    res,
    labError('lab_host_rejected', 'This request was not addressed to the local lab.', {
      hint: 'Open the lab at http://localhost:<port> or http://127.0.0.1:<port>.',
    }),
  );
};

const originRejected = (): LabError =>
  labError('lab_origin_rejected', 'This request came from a page the lab does not trust.', {
    hint: 'Use the lab in the browser window it opened. If you run the dev server on another port, add its origin to DEV_ORIGINS.',
  });

function fetchSite(req: Request): string | undefined {
  const value = req.headers['sec-fetch-site'];
  return value === undefined ? undefined : value.trim().toLowerCase();
}

const fromOwnPage = (site: string | undefined): boolean =>
  site === undefined || site === 'same-origin' || site === 'none';

/**
 * Cross-site request protection. State-changing methods must come from the lab's own pages (or the
 * Vite dev server); the session bootstrap must not be fetched by another site.
 */
export function originGuard(devOrigins: readonly string[], fallbackPort: number): RequestHandler {
  const extra = new Set(devOrigins.map((origin) => origin.toLowerCase()));
  return (req, res, next) => {
    const port = req.socket.localPort ?? fallbackPort;
    const own = [`http://localhost:${port}`, `http://127.0.0.1:${port}`, `http://[::1]:${port}`];
    const origin = req.headers.origin?.trim().toLowerCase();
    const trustedOrigin = origin !== undefined && (own.includes(origin) || extra.has(origin));

    if (req.method === 'OPTIONS') {
      next();
      return;
    }
    if (SAFE_METHODS.has(req.method)) {
      const bootstrap = SESSION_PATH.test(req.path);
      if (bootstrap && (!fromOwnPage(fetchSite(req)) || (origin !== undefined && !trustedOrigin))) {
        sendFailure(res, originRejected());
        return;
      }
      next();
      return;
    }
    if (origin !== undefined ? !trustedOrigin : !fromOwnPage(fetchSite(req))) {
      sendFailure(res, originRejected());
      return;
    }
    next();
  };
}

/** The lab sends no CORS headers, so a preflight has nothing to ask for and gets a plain 404. */
export const refusePreflight: RequestHandler = (req, res, next) => {
  if (req.method !== 'OPTIONS') {
    next();
    return;
  }
  sendFailure(res, labError('not_found', 'There is nothing to negotiate here.'));
};

const digest = (value: string): Buffer => crypto.createHash('sha256').update(value).digest();

/** Mounted on /api: everything except GET /api/health and GET /api/session needs the per-launch token. */
export function sessionGuard(token: string): RequestHandler {
  const expected = digest(token);
  return (req, res, next) => {
    const readOnly = req.method === 'GET' || req.method === 'HEAD';
    if (readOnly && /^\/(?:health|session)\/?$/i.test(req.path)) {
      next();
      return;
    }
    const supplied = req.get(SESSION_TOKEN_HEADER);
    if (supplied && crypto.timingSafeEqual(digest(supplied), expected)) {
      next();
      return;
    }
    sendFailure(
      res,
      labError('lab_session_invalid', 'The lab session token is missing or out of date.', {
        hint: 'Reload the page. The token changes every time the lab server starts.',
      }),
    );
  };
}

/** One line per API call: method, path without the query string, status and duration. */
export function accessLog(logger: Logger): RequestHandler {
  return (req, res, next) => {
    if (!isApiPath(req.path) || QUIET_API_PATH.test(req.path)) {
      next();
      return;
    }
    const startedAt = performance.now();
    const path = truncate(req.originalUrl.split('?')[0] ?? '', 120);
    res.on('finish', () => {
      logger.info(
        `${req.method} ${path} ${res.statusCode} ${Math.round(performance.now() - startedAt)}ms`,
      );
    });
    next();
  };
}

function clientStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { status, statusCode } = error as { status?: unknown; statusCode?: unknown };
  const value = typeof status === 'number' ? status : statusCode;
  return typeof value === 'number' && value >= 400 && value < 500 ? value : undefined;
}

function describeUnexpected(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  const frames = (error.stack ?? '')
    .split('\n')
    .filter((line) => line.trimStart().startsWith('at '))
    .slice(0, 4)
    .map((line) => line.trim())
    .join(' | ');
  const message = truncate(error.message.replace(/\s+/g, ' '), 200);
  return `${error.name}: ${message}${frames ? ` [${frames}]` : ''}`;
}

/** Turns anything thrown into the ApiFailure envelope. Unexpected errors never leak a stack or a message. */
export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof LabException) {
      sendFailure(res, error.error);
      return;
    }
    if (isLabError(error)) {
      sendFailure(res, error);
      return;
    }

    const type = (error as { type?: unknown } | null)?.type;
    const status = clientStatus(error);
    if (type === 'entity.too.large' || status === 413) {
      const megabytes = Math.floor(LAB_LIMITS.maxBodyBytes / (1024 * 1024));
      sendFailure(
        res,
        labError(
          'payload_too_large',
          `The request is larger than the ${megabytes} MB the lab accepts.`,
          {
            hint: 'Attach fewer or smaller images, or send fewer questions.',
          },
        ),
      );
      return;
    }
    if (type === 'entity.parse.failed') {
      // The parser's message can quote the body, which may hold a key, so it is not echoed.
      sendFailure(
        res,
        invalidRequest('The request body is not valid JSON.', [
          {
            severity: 'error',
            code: 'json.syntax',
            path: '',
            message: 'The request body is not valid JSON.',
          },
        ]),
      );
      return;
    }
    if (status !== undefined) {
      sendFailure(res, labError('invalid_request', 'The request could not be understood.'));
      return;
    }

    const path = truncate(req.originalUrl.split('?')[0] ?? '', 120);
    logger.error(`Unhandled error on ${req.method} ${path}: ${describeUnexpected(error)}`);
    sendFailure(
      res,
      labError('internal', 'The lab server hit an unexpected problem.', {
        hint: 'Check the terminal that is running the lab for details, then try again.',
      }),
    );
  };
}
