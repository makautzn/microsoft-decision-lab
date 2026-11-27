import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type RequestHandler, type Response } from 'express';
import { LAB_NAME, labError } from '@shared/index';
import { sendFailure } from './http';
import { applyHtmlHeaders, isApiPath } from './security';

const IMMUTABLE = 'public, max-age=31536000, immutable';

const NOT_BUILT_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${LAB_NAME}</title>
    <style>
      body { font-family: "Segoe UI", system-ui, sans-serif; margin: 0; padding: 3rem 1.5rem; color: #242424; background: #fafafa; }
      main { max-width: 40rem; margin: 0 auto; }
      code { background: #ececec; padding: 0.1rem 0.4rem; border-radius: 4px; }
    </style>
  </head>
  <body>
    <main>
      <h1>${LAB_NAME}</h1>
      <p>The lab server is running, but the web app has not been built yet.</p>
      <ul>
        <li>For development, run <code>npm run dev</code> and open the address it prints.</li>
        <li>To run the built app, run <code>npm run build</code> and then <code>npm start</code>.</li>
      </ul>
    </main>
  </body>
</html>
`;

const notFound = (res: Response): void =>
  sendFailure(res, labError('not_found', 'There is nothing at this address.'));

/**
 * Serves the built web app with an SPA fallback. Whether the build exists is checked on every request,
 * so building while the server runs just works.
 */
export function staticHosting(webDir: string): RequestHandler {
  const indexFile = path.join(webDir, 'index.html');
  const serveFiles = express.static(webDir, {
    index: false,
    redirect: false,
    fallthrough: true,
    setHeaders(res, filePath) {
      const insideAssets = path.relative(webDir, filePath).split(path.sep)[0] === 'assets';
      res.setHeader('Cache-Control', insideAssets ? IMMUTABLE : 'no-cache');
      if (/\.html?$/i.test(filePath)) applyHtmlHeaders(res);
    },
  });

  const sendIndex = (_req: Request, res: Response, next: (error?: unknown) => void): void => {
    applyHtmlHeaders(res);
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile, { dotfiles: 'allow', cacheControl: false }, (error) => {
      if (error && !res.headersSent) next(error);
    });
  };

  return (req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || isApiPath(req.path)) {
      next();
      return;
    }
    if (!fs.existsSync(indexFile)) {
      if (req.path === '/') {
        applyHtmlHeaders(res);
        res.type('html').send(NOT_BUILT_PAGE);
      } else notFound(res);
      return;
    }
    serveFiles(req, res, (error?: unknown) => {
      if (error) {
        next(error);
        return;
      }
      // A path with a file extension that matched nothing is a missing file, not an app route.
      const lastSegment = req.path.split('/').pop() ?? '';
      if (lastSegment.includes('.')) notFound(res);
      else sendIndex(req, res, next);
    });
  };
}
