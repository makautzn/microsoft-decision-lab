import {
  DATASET_TRACKS,
  TRACK_LABELS,
  type DatasetField,
  type DatasetFieldRole,
  type DatasetManifest,
  type Scenario,
} from '@shared/index';
import { tabUrl } from '../links';
import { GENERATED_NOTE, blocks, bullets, code, heading, link, plain, table } from '../markdown';

type Group = 'id' | 'state' | 'slice' | 'baseline' | 'label' | 'bookkeeping';

const GROUP_OF: Record<DatasetFieldRole, Group> = {
  id: 'id',
  state: 'state',
  slice: 'slice',
  baseline: 'baseline',
  label: 'label',
  meta: 'bookkeeping',
  note: 'bookkeeping',
};

const GROUPS: readonly { group: Group; title: string; meaning: string }[] = [
  { group: 'id', title: 'Identifier', meaning: 'Names a record. Not an input.' },
  { group: 'state', title: 'Inputs', meaning: 'What the model may read.' },
  { group: 'slice', title: 'Slices', meaning: 'Used to group the results. Never an input.' },
  {
    group: 'baseline',
    title: 'Baseline',
    meaning: 'The score of an existing engine, for comparison only. Never an input.',
  },
  {
    group: 'label',
    title: 'Labels',
    meaning: 'What the answers are scored against. Never an input.',
  },
  { group: 'bookkeeping', title: 'Bookkeeping', meaning: 'Can reveal the answer. Never an input.' },
];

const percent = (rate: number): string => `${Number((rate * 100).toFixed(2))}%`;

const columnLine = (field: DatasetField): string =>
  `${code(field.name)} (${field.type}): ${plain(field.description)}`;

function columns(manifest: DatasetManifest): string {
  return blocks(
    ...GROUPS.map(({ group, title, meaning }) => {
      const members = manifest.fields.filter((field) => GROUP_OF[field.role] === group);
      return (
        members.length > 0 && blocks(`**${title}.** ${meaning}`, bullets(members.map(columnLine)))
      );
    }),
  );
}

const CARD_SECTIONS: readonly { key: keyof DatasetManifest['card']; title: string }[] = [
  { key: 'purpose', title: 'Purpose' },
  { key: 'composition', title: 'Composition' },
  { key: 'labelling', title: 'How the labels were made' },
  { key: 'limitations', title: 'Limitations' },
  { key: 'intendedUse', title: 'Intended use' },
  { key: 'notIntendedFor', title: 'Not intended for' },
  { key: 'privacy', title: 'Privacy' },
];

function usedBy(manifest: DatasetManifest, scenarios: readonly Scenario[]): Scenario[] {
  return scenarios.filter((scenario) => scenario.evaluation?.datasetId === manifest.id);
}

/** Follows the scenarios, so the flagship dataset comes first. Datasets that no scenario uses come last. */
function inScenarioOrder(
  datasets: readonly DatasetManifest[],
  scenarios: readonly Scenario[],
): DatasetManifest[] {
  const position = (manifest: DatasetManifest): number => {
    const index = scenarios.findIndex((scenario) => scenario.evaluation?.datasetId === manifest.id);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return [...datasets].sort((a, b) => position(a) - position(b) || a.id.localeCompare(b.id));
}

function detail(manifest: DatasetManifest, scenarios: readonly Scenario[]): string {
  const users = usedBy(manifest, scenarios);
  const facts = [
    `${code(manifest.id)}`,
    `${manifest.recordCount} records`,
    manifest.kind,
    manifest.seed !== undefined && `seed ${manifest.seed}`,
    manifest.baselineColumn && `baseline ${code(manifest.baselineColumn)}`,
  ].filter((fact): fact is string => typeof fact === 'string');
  return blocks(
    heading(3, manifest.title),
    facts.join(' · '),
    plain(manifest.description),
    manifest.prevalenceNote && `**Base rate.** ${plain(manifest.prevalenceNote)}`,
    manifest.suggestedBaseRate !== undefined &&
      `The Policy tab starts from a base rate of ${percent(manifest.suggestedBaseRate)} for this dataset.`,
    users.length > 0 &&
      `**Used by.** ${users.map((scenario) => link(scenario.title, tabUrl('evaluate', { scenario: scenario.id }))).join(', ')}.`,
    heading(4, 'Columns'),
    columns(manifest),
    heading(4, 'Data card'),
    bullets(CARD_SECTIONS.map(({ key, title }) => `**${title}.** ${manifest.card[key]}`)),
  );
}

function overview(datasets: readonly DatasetManifest[]): string {
  return table(
    ['Dataset', 'Id', 'Records', 'Labels', 'Slices', 'Baseline'],
    datasets.map((manifest) => [
      manifest.title,
      code(manifest.id),
      String(manifest.recordCount),
      manifest.labelColumns.map(code).join(', '),
      manifest.sliceColumns.length > 0 ? manifest.sliceColumns.map(code).join(', ') : 'none',
      manifest.baselineColumn ? code(manifest.baselineColumn) : 'none',
    ]),
  );
}

/** Every bundled dataset, with its columns and its data card. */
export function datasetCatalogue(
  manifests: readonly DatasetManifest[],
  scenarios: readonly Scenario[],
): string {
  const datasets = inScenarioOrder(manifests, scenarios);
  const tracks = DATASET_TRACKS.map((track) => {
    const members = datasets.filter((manifest) => manifest.track === track);
    return (
      members.length > 0 &&
      blocks(
        heading(2, TRACK_LABELS[track]),
        ...members.map((manifest) => detail(manifest, scenarios)),
      )
    );
  });
  return blocks(
    GENERATED_NOTE,
    heading(1, 'Datasets'),
    `${datasets.length} labelled datasets, all synthetic. They exist so that you can measure the model without touching real customer data. Nothing in them is a real person, company, address or shipment, and the numbers you measure on them are not production numbers.`,
    `Each dataset is a ${code('.jsonl')} file with one record per line and a ${code('.manifest.json')} file that describes it, both in the ${code('datasets')} folder. ${code('npm run generate-datasets')} writes them again from fixed seeds, so the files do not change unless the generators do. The Evaluate tab also takes your own ${code('.csv')}, ${code('.tsv')}, ${code('.json')} or ${code('.jsonl')} file. The browser reads it. The lab's server does not store the rows, but running an evaluation sends them to your deployment like any other request.`,
    overview(datasets),
    heading(2, 'How the columns are used'),
    bullets(GROUPS.map(({ title, meaning }) => `**${title}.** ${meaning}`)),
    ...tracks,
  );
}
