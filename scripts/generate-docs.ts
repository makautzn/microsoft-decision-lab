import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT_ROOT, renderDocs, toLf, type DocFile } from './docs/render';

export const USAGE = [
  'Usage: npm run docs [-- --check]',
  '',
  'Writes the documents that the lab generates from its own data: the guides, the scenario and dataset catalogues,',
  'the troubleshooting topics, and the table of tabs in README.md. Only files that changed are written.',
  '',
  '  --check     Writes nothing. Lists the documents that are out of date and exits with 1 if there are any.',
  '  -h, --help  Shows this text.',
].join('\n');

async function readIfThere(file: string): Promise<string | null> {
  try {
    return toLf(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function changedFiles(files: readonly DocFile[], root: string): Promise<DocFile[]> {
  const changed: DocFile[] = [];
  for (const file of files) {
    if ((await readIfThere(path.join(root, file.path))) !== file.content) changed.push(file);
  }
  return changed;
}

/** The command behind `npm run docs`. Returns the exit code instead of exiting, so it can be tested. */
export async function main(argv: readonly string[], root: string = PROJECT_ROOT): Promise<number> {
  const unknown = argv.filter((arg) => arg !== '--check' && arg !== '-h' && arg !== '--help');
  if (unknown.length > 0) {
    console.error(`Unknown option: ${unknown.join(' ')}\n\n${USAGE}`);
    return 2;
  }
  if (argv.includes('-h') || argv.includes('--help')) {
    console.log(USAGE);
    return 0;
  }

  const changed = await changedFiles(await renderDocs(root), root);
  if (argv.includes('--check')) {
    if (changed.length === 0) {
      console.log('The generated documents are up to date.');
      return 0;
    }
    console.error(
      ['These documents are out of date:', ...changed.map((file) => `  ${file.path}`)].join('\n'),
    );
    console.error('Run `npm run docs` to update them.');
    return 1;
  }

  for (const file of changed) {
    const target = path.join(root, file.path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.content, 'utf8');
    console.log(`Wrote ${file.path}`);
  }
  if (changed.length === 0) console.log('The generated documents were already up to date.');
  return 0;
}

const isEntryPoint =
  process.argv[1] !== undefined &&
  path.normalize(path.resolve(process.argv[1])).toLowerCase() ===
    path.normalize(fileURLToPath(import.meta.url)).toLowerCase();

if (isEntryPoint) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    },
  );
}
