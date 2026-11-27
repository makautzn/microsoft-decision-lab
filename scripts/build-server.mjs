import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));

// Bundle only our own code (server + shared). npm dependencies stay external and load from node_modules.
await build({
  entryPoints: [path.join(root, 'server/index.ts')],
  outfile: path.join(root, 'dist/server/index.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: Object.keys(pkg.dependencies ?? {}),
  sourcemap: true,
  logLevel: 'info',
  tsconfig: path.join(root, 'tsconfig.server.json'),
});
