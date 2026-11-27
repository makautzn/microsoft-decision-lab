import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContentLoader } from '../../server/content';
import { formatMarkdown } from './markdown';
import { aboutDecision } from './pages/aboutDecision';
import { datasetCatalogue } from './pages/datasets';
import { labGuide } from './pages/labGuide';
import { presenterGuide } from './pages/presenterGuide';
import { fillReadme } from './pages/readmeBlocks';
import { scenarioCatalogue } from './pages/scenarios';
import { troubleshootingGuide } from './pages/troubleshooting';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface DocFile {
  /** Relative to the project root, with forward slashes. */
  path: string;
  content: string;
}

/** A checkout on Windows may turn line feeds into carriage returns and line feeds. Documents are compared without them. */
export const toLf = (text: string): string => text.replace(/\r\n/g, '\n');

async function loadContent(root: string) {
  const loader = createContentLoader(root);
  const [scenarios, datasets] = await Promise.all([loader.listScenarios(), loader.listDatasets()]);
  const problems = [...scenarios.warnings, ...datasets.warnings];
  if (problems.length > 0) {
    const lines = problems.map((problem) => `  ${problem.file}: ${problem.message}`);
    throw new Error(
      ['A scenario or dataset has a problem, so a document would leave it out:', ...lines].join(
        '\n',
      ),
    );
  }
  return { scenarios: scenarios.scenarios, datasets: datasets.datasets };
}

/**
 * Renders every document that the lab generates from its own data. The README is written by hand and only its table
 * of tabs is filled in.
 */
export async function renderDocs(root: string = PROJECT_ROOT): Promise<DocFile[]> {
  const { scenarios, datasets } = await loadContent(root);
  const readme = toLf(await fs.readFile(path.join(root, 'README.md'), 'utf8'));
  const sources: DocFile[] = [
    { path: 'README.md', content: fillReadme(readme) },
    { path: 'docs/lab-guide.md', content: labGuide() },
    { path: 'docs/presenter-guide.md', content: presenterGuide() },
    { path: 'docs/about-decision.md', content: aboutDecision() },
    { path: 'docs/scenarios.md', content: scenarioCatalogue(scenarios) },
    { path: 'docs/datasets.md', content: datasetCatalogue(datasets, scenarios) },
    { path: 'docs/troubleshooting.md', content: troubleshootingGuide() },
  ];
  return Promise.all(
    sources.map(async (source) => ({
      path: source.path,
      content: await formatMarkdown(`${source.content.trimEnd()}\n`, path.join(root, source.path)),
    })),
  );
}
