import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DatasetManifestSchema,
  ScenarioSchema,
  checkDecisionRequest,
  checkFixtures,
  matchesPositive,
  parseJsonLines,
  parseLabelList,
  referencedAssetNames,
  renderTemplate,
  templateFields,
  validateEvalTask,
  type DatasetManifest,
  type DatasetRecord,
  type Scenario,
} from '@shared/index';
import { createContentLoader } from '../../server/content';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const SCENARIOS_DIR = path.join(ROOT, 'scenarios');
const DATASETS_DIR = path.join(ROOT, 'datasets');

/** The ids, tracks, patterns and datasets that the other tabs, the deep links and the recordings rely on. */
const CONTRACT = {
  'f1-order-risk-at-booking': {
    track: 'fraud',
    pattern: 'real-time-loops',
    dataset: 'logistics-orders-at-booking',
  },
  'f2-typology-triage': {
    track: 'fraud',
    pattern: 'triage-at-scale',
    dataset: 'logistics-orders-at-booking',
  },
  'f3-address-change-guard': {
    track: 'fraud',
    pattern: 'guard-actions',
    dataset: 'address-change-requests',
  },
  'f4-damage-claim-triage': {
    track: 'fraud',
    pattern: 'triage-at-scale',
    dataset: 'damage-claims',
  },
  'f5-proof-of-delivery': { track: 'fraud', pattern: 'verify-output', dataset: null },
  'f6-invoice-bol-consistency': {
    track: 'fraud',
    pattern: 'verify-output',
    dataset: 'invoice-bol-consistency',
  },
  'f7-red-flag-detection': {
    track: 'fraud',
    pattern: 'curate-context',
    dataset: 'red-flag-multilabel',
  },
  'f8-investigation-queue-priority': {
    track: 'fraud',
    pattern: 'curate-context',
    dataset: 'logistics-orders-at-booking',
  },
  'f9-injection-in-notes': {
    track: 'fraud',
    pattern: 'guard-actions',
    dataset: 'adversarial-notes',
  },
  'f10-gate-then-llm-summary': {
    track: 'fraud',
    pattern: 'route-work',
    dataset: 'logistics-orders-at-booking',
  },
  'w1-support-ticket-routing': {
    track: 'warmup',
    pattern: 'route-work',
    dataset: 'support-tickets',
  },
  'w2-incident-severity': {
    track: 'warmup',
    pattern: 'triage-at-scale',
    dataset: 'incident-severity',
  },
  'w3-refund-promise': { track: 'warmup', pattern: 'guard-actions', dataset: 'refund-promise' },
  'w4-tool-router': { track: 'warmup', pattern: 'route-work', dataset: 'tool-router' },
} as const;
type ContractId = keyof typeof CONTRACT;
const CONTRACT_IDS = Object.keys(CONTRACT) as ContractId[];

/**
 * These choices are lanes of action whose cautious fallback is already a lane (manual_review, verify,
 * standard, investigate), so an extra "cannot_tell" option would only duplicate it.
 */
const LANES_WITHOUT_ABSTENTION: Readonly<Record<string, readonly string[]>> = {
  'f1-order-risk-at-booking': ['booking_action'],
  'f3-address-change-guard': ['change_action'],
  'f4-damage-claim-triage': ['claim_lane'],
  'f10-gate-then-llm-summary': ['route'],
};

/**
 * Scenarios whose example is written by hand because the records of their dataset are not tied in yet; the
 * "real record" check below skips them. Every example is tied to a real record now, so the set is empty.
 * List an id here only while a new scenario waits for its dataset, and remove it once the example is tied in.
 */
const HAND_WRITTEN_EXAMPLE: ReadonlySet<string> = new Set<string>();

const RECORD_ID_PATTERN = /\b(?:ORD|ADR|CLM|DOC|CASE|TKT|INC|EXC|REQ)-\d{6}\b/g;

const readText = (file: string): string => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');

interface Entry {
  file: string;
  scenario: Scenario | null;
  problem: string | null;
}

function readEntry(file: string): Entry {
  let json: unknown;
  try {
    json = JSON.parse(readText(path.join(SCENARIOS_DIR, file)));
  } catch (error) {
    return {
      file,
      scenario: null,
      problem: `Not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const parsed = ScenarioSchema.safeParse(json);
  if (parsed.success) return { file, scenario: parsed.data, problem: null };
  const problem = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || 'scenario'}: ${issue.message}`)
    .join('; ');
  return { file, scenario: null, problem };
}

function need(entry: Entry): Scenario {
  if (!entry.scenario)
    throw new Error(`scenarios/${entry.file} does not load: ${entry.problem ?? 'unknown problem'}`);
  return entry.scenario;
}

interface Dataset {
  manifest: DatasetManifest;
  records: DatasetRecord[];
}

const datasetCache = new Map<string, Dataset>();

/** Fails with the dataset's name when its files are not on disk, so a missing dataset is never skipped silently. */
function readDataset(datasetId: string): Dataset {
  const cached = datasetCache.get(datasetId);
  if (cached) return cached;
  const manifestFile = path.join(DATASETS_DIR, `${datasetId}.manifest.json`);
  const recordsFile = path.join(DATASETS_DIR, `${datasetId}.jsonl`);
  const missing = [manifestFile, recordsFile].filter((file) => !fs.existsSync(file));
  if (missing.length > 0) {
    const names = missing.map((file) => path.relative(ROOT, file)).join(' and ');
    throw new Error(
      `Dataset "${datasetId}" is not on disk yet (missing ${names}), so its scenario cannot be checked against it.`,
    );
  }
  const manifest = DatasetManifestSchema.parse(JSON.parse(readText(manifestFile)));
  const { records } = parseJsonLines(readText(recordsFile));
  const dataset = { manifest, records };
  datasetCache.set(datasetId, dataset);
  return dataset;
}

const PLACEHOLDER = /\{\{\s*[A-Za-z_][\w.-]*\s*\}\}/;
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether a state has the shape of a template: the same fixed text, in the same order, around any values. */
function followsTemplate(template: string, state: string): boolean {
  const pattern = template.split(PLACEHOLDER).map(escapeRegExp).join('[\\s\\S]*?');
  return new RegExp(`^${pattern}$`).test(state);
}

/** The request holds a generated image where the dataset only carries a caption, so that line is left out. */
const withoutPhotoLine = (text: string): string =>
  text
    .split('\n')
    .filter((line) => !/^Photo(?: caption)?:/.test(line))
    .join('\n');

const FILES = fs
  .readdirSync(SCENARIOS_DIR)
  .filter((name) => name.endsWith('.json'))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
const ENTRIES = FILES.map(readEntry);

describe('scenario files', () => {
  it('include every id the other tabs rely on', () => {
    const ids = new Set(ENTRIES.map((entry) => entry.scenario?.id));
    const missing = CONTRACT_IDS.filter((id) => !ids.has(id));
    expect(missing, 'contract ids without a scenarios/<id>.json file').toEqual([]);
  });

  it('use every id and title once', () => {
    const scenarios = ENTRIES.flatMap((entry) => (entry.scenario ? [entry.scenario] : []));
    expect(new Set(scenarios.map((scenario) => scenario.id)).size).toBe(scenarios.length);
    expect(new Set(scenarios.map((scenario) => scenario.title.toLowerCase())).size).toBe(
      scenarios.length,
    );
  });

  it('load through the server content loader without warnings', async () => {
    const { scenarios, warnings } = await createContentLoader(ROOT).listScenarios();
    expect(warnings).toEqual([]);
    expect(scenarios.map((scenario) => scenario.id)).toEqual(
      expect.arrayContaining([...CONTRACT_IDS]),
    );
  });

  it('keep proof of delivery image-based, without a dataset', () => {
    const scenario = ENTRIES.find(
      (entry) => entry.scenario?.id === 'f5-proof-of-delivery',
    )?.scenario;
    expect(scenario, 'f5-proof-of-delivery').toBeDefined();
    expect(scenario?.evaluation).toBeUndefined();
  });
});

for (const entry of ENTRIES) {
  const evaluated = entry.scenario?.evaluation !== undefined;

  describe(entry.file, () => {
    it('is named after its id and parses with the scenario schema', () => {
      expect(entry.file).toBe(`${need(entry).id}.json`);
    });

    it('matches the lab contract for its track, pattern and dataset', () => {
      const scenario = need(entry);
      const contract: (typeof CONTRACT)[ContractId] | undefined =
        CONTRACT[scenario.id as ContractId];
      if (!contract) return;
      expect({
        track: scenario.track,
        pattern: scenario.pattern,
        dataset: scenario.evaluation?.datasetId ?? null,
      }).toEqual(contract);
    });

    it('keeps the title and the summary short and plain', () => {
      const scenario = need(entry);
      expect(scenario.title.length, 'title length').toBeLessThanOrEqual(40);
      expect(scenario.title).not.toMatch(/^(?:[fw]\d+\b|\d)/i);
      expect(scenario.summary.length, 'summary length').toBeLessThanOrEqual(140);
    });

    it('has a two to four paragraph description, three to five tags and two to four things to notice', () => {
      const scenario = need(entry);
      const paragraphs = (scenario.description ?? '').split('\n\n');
      expect(paragraphs.length, 'paragraphs').toBeGreaterThanOrEqual(2);
      expect(paragraphs.length, 'paragraphs').toBeLessThanOrEqual(4);
      expect(
        paragraphs.filter((paragraph) => paragraph.trim() === '' || paragraph.includes('\n')),
      ).toEqual([]);
      expect(scenario.tags.length, 'tags').toBeGreaterThanOrEqual(3);
      expect(scenario.tags.length, 'tags').toBeLessThanOrEqual(5);
      expect(scenario.tags.filter((tag) => !/^[a-z0-9][a-z0-9-]*$/.test(tag))).toEqual([]);
      expect(new Set(scenario.tags).size).toBe(scenario.tags.length);
      expect(scenario.whatToNotice.length, 'things to notice').toBeGreaterThanOrEqual(2);
      expect(scenario.whatToNotice.length, 'things to notice').toBeLessThanOrEqual(4);
    });

    it('avoids em dashes, exclamation marks and predicted numbers in its copy', () => {
      const scenario = need(entry);
      const copy = [
        scenario.title,
        scenario.summary,
        scenario.description ?? '',
        ...scenario.whatToNotice,
      ];
      expect(copy.filter((text) => /[\u2014!]/.test(text))).toEqual([]);
      expect(copy.filter((text) => /\d\s?%|\b0\.\d\d\b/.test(text))).toEqual([]);
    });

    it('has a valid request with no avoidable warnings', () => {
      const scenario = need(entry);
      const fixtureNames = new Set(scenario.fixtures.map((fixture) => fixture.name));
      const issues = checkDecisionRequest(scenario.request).issues.filter(
        (issue) =>
          !(
            issue.code === 'asset.ref.undeclared' &&
            fixtureNames.has(issue.path.replace(/^assets\./, ''))
          ),
      );
      expect(issues.filter((issue) => issue.severity === 'error')).toEqual([]);
      const lanes = LANES_WITHOUT_ABSTENTION[scenario.id] ?? [];
      const unexpected = issues.filter(
        (issue) =>
          !(
            issue.code === 'question.choice.no_abstention' &&
            lanes.some((name) => issue.path === `questions.${name}.criteria`)
          ),
      );
      expect(unexpected).toEqual([]);
    });

    it('declares a fixture for every image it references and references every fixture', () => {
      const scenario = need(entry);
      expect(checkFixtures(scenario.fixtures)).toEqual([]);
      const referenced = new Set(referencedAssetNames(scenario.request));
      const declared = new Set(scenario.fixtures.map((fixture) => fixture.name));
      expect(
        [...referenced].filter((name) => !declared.has(name)),
        'images without a fixture',
      ).toEqual([]);
      expect(
        [...declared].filter((name) => !referenced.has(name)),
        'fixtures that are never referenced',
      ).toEqual([]);
    });

    it('suggests bands only for a probability of a bad outcome', () => {
      const scenario = need(entry);
      if (!scenario.suggestedBands) return;
      expect(scenario.evaluation?.targets[0]?.kind).toBe('binary');
    });

    if (!evaluated) return;

    it('evaluates through a template over a string example', () => {
      const scenario = need(entry);
      expect(scenario.evaluation?.stateMode).toBe('template');
      expect(typeof scenario.request.state).toBe('string');
    });

    it('asks the same questions in the same order as its evaluation', () => {
      const scenario = need(entry);
      const task = scenario.evaluation;
      if (!task) throw new Error('no evaluation');
      if (scenario.fixtures.length === 0) {
        expect(task.questions).toEqual(scenario.request.questions);
        expect(Object.keys(task.questions)).toEqual(Object.keys(scenario.request.questions));
        return;
      }
      // The request shows a photo that the dataset does not carry; the evaluation keeps the questions that read the text.
      for (const [name, question] of Object.entries(task.questions)) {
        expect(scenario.request.questions[name], `question ${name}`).toEqual(question);
      }
    });

    it('validates against its dataset manifest', () => {
      const task = need(entry).evaluation;
      if (!task) throw new Error('no evaluation');
      const { manifest } = readDataset(task.datasetId);
      expect(validateEvalTask(task, manifest).filter((issue) => issue.severity !== 'info')).toEqual(
        [],
      );
    });

    it('takes its state, labels, slices, baseline and id from the manifest', () => {
      const task = need(entry).evaluation;
      if (!task) throw new Error('no evaluation');
      const { manifest } = readDataset(task.datasetId);
      const roles = new Map(manifest.fields.map((field) => [field.name, field.role]));
      expect(task.datasetId).toBe(manifest.id);
      for (const field of templateFields(task.stateTemplate))
        expect(roles.get(field), `state field ${field}`).toBe('state');
      for (const target of task.targets)
        expect(roles.get(target.labelColumn), `label column ${target.labelColumn}`).toBe('label');
      expect(task.idColumn).toBe(manifest.idColumn);
      expect(task.sliceColumns.filter((column) => !manifest.sliceColumns.includes(column))).toEqual(
        [],
      );
      if (task.baselineColumn !== undefined)
        expect(task.baselineColumn).toBe(manifest.baselineColumn);
    });

    it('uses label values that its questions can match', () => {
      const task = need(entry).evaluation;
      if (!task) throw new Error('no evaluation');
      const { records } = readDataset(task.datasetId);
      for (const target of task.targets) {
        const values = records.map((record) => record[target.labelColumn]);
        const where = `label column ${target.labelColumn}`;
        switch (target.kind) {
          case 'multiclass': {
            const question = task.questions[target.question];
            const options = question?.type === 'choice' ? Object.keys(question.criteria) : [];
            const unknown = [...new Set(values.map(String))].filter(
              (value) => !options.includes(value),
            );
            expect(unknown, `${where} values that are not options of ${target.question}`).toEqual(
              [],
            );
            break;
          }
          case 'ordinal': {
            const question = task.questions[target.question];
            const levels = question?.type === 'score' ? question.criteria : [];
            const unknown = values.filter(
              (value) =>
                !(
                  typeof value === 'number' &&
                  Number.isInteger(value) &&
                  value >= 0 &&
                  value < levels.length
                ) && !(typeof value === 'string' && levels.includes(value)),
            );
            expect(
              unknown,
              `${where} values outside the ${levels.length} levels of ${target.question}`,
            ).toEqual([]);
            break;
          }
          case 'binary': {
            const positives = values.filter((value) =>
              matchesPositive(value, target.positive),
            ).length;
            expect(
              positives,
              `${where} rows that are positive (${String(target.positive)})`,
            ).toBeGreaterThan(0);
            expect(positives, `${where} rows that are not positive`).toBeLessThan(values.length);
            break;
          }
          case 'multilabel': {
            expect(
              values.filter((value) => !Array.isArray(value)),
              `${where} cells that are not a list`,
            ).toEqual([]);
            const wanted = new Set(target.labels.map((entryLabel) => entryLabel.label));
            const present = new Set(values.flatMap((value) => parseLabelList(value)));
            expect(
              [...present].filter((label) => !wanted.has(label)),
              `${where} labels that have no question`,
            ).toEqual([]);
            expect(
              [...wanted].filter((label) => !present.has(label)),
              `task labels that never occur in ${where}`,
            ).toEqual([]);
            break;
          }
        }
      }
    });

    it('has an example state in the shape of its evaluation template', () => {
      const scenario = need(entry);
      const task = scenario.evaluation;
      if (!task || typeof scenario.request.state !== 'string')
        throw new Error('no template example');
      const trim = scenario.fixtures.length > 0 ? withoutPhotoLine : (text: string): string => text;
      expect(followsTemplate(trim(task.stateTemplate), trim(scenario.request.state))).toBe(true);
    });

    it.skipIf(HAND_WRITTEN_EXAMPLE.has(entry.scenario?.id ?? ''))(
      'shows a real record as its example',
      () => {
        const scenario = need(entry);
        const task = scenario.evaluation;
        if (!task || typeof scenario.request.state !== 'string')
          throw new Error('no template example');
        const { manifest, records } = readDataset(task.datasetId);
        const trim =
          scenario.fixtures.length > 0 ? withoutPhotoLine : (text: string): string => text;
        const example = trim(scenario.request.state);
        const rendered = (record: DatasetRecord): string =>
          trim(renderTemplate(task.stateTemplate, record).text);
        expect(
          records.some((record) => rendered(record) === example),
          `no record of ${task.datasetId} renders to the example`,
        ).toBe(true);

        const copy = [scenario.summary, scenario.description ?? '', ...scenario.whatToNotice].join(
          '\n',
        );
        for (const id of new Set(copy.match(RECORD_ID_PATTERN) ?? [])) {
          const record = records.find((candidate) => candidate[manifest.idColumn] === id);
          expect(
            record,
            `${id} mentioned in the copy is not a record of ${task.datasetId}`,
          ).toBeDefined();
          if (record) expect(rendered(record), `the example is not ${id}`).toBe(example);
        }
      },
    );
  });
}
