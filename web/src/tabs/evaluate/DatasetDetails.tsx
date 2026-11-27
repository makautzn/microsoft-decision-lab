import { useMemo, type ReactElement } from 'react';
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import type { DatasetCard } from '@shared/index';
import { cellText, valueCounts } from '../../eval/datasetStats';
import { useEvalSelector } from '../../eval/evalStore';
import { fieldNamed, inputColumns } from '../../eval/taskBuilder';
import { formatInteger, formatPercent, plural } from '../../format';
import { useEvaluateStyles } from './styles';

const PREVIEW_ROWS = 5;
const MAX_PREVIEW_COLUMNS = 8;
const CELL_LENGTH = 60;
const TITLE_LENGTH = 600;

const CARD_ENTRIES: ReadonlyArray<{ key: keyof DatasetCard; label: string }> = [
  { key: 'purpose', label: 'Purpose' },
  { key: 'composition', label: 'Composition' },
  { key: 'labelling', label: 'How it was labelled' },
  { key: 'limitations', label: 'Limitations' },
  { key: 'intendedUse', label: 'Intended use' },
  { key: 'notIntendedFor', label: 'Not intended for' },
  { key: 'privacy', label: 'Privacy' },
];

const useStyles = makeStyles({
  summary: {
    width: 'fit-content',
    maxWidth: '100%',
    ':focus-visible': { outline: `2px solid ${tokens.colorStrokeFocus2}`, outlineOffset: '2px' },
  },
  card: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalM,
    marginTop: tokens.spacingVerticalM,
    minWidth: 0,
  },
  term: {
    margin: 0,
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    fontWeight: tokens.fontWeightSemibold,
  },
  definition: {
    margin: 0,
    maxWidth: '68ch',
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
    overflowWrap: 'anywhere',
  },
  prevalence: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))',
    columnGap: tokens.spacingHorizontalXXL,
    rowGap: tokens.spacingVerticalL,
  },
  captionNote: {
    display: 'block',
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    fontWeight: tokens.fontWeightRegular,
  },
  wrap: { overflowWrap: 'anywhere' },
});

function DatasetCardList({ card }: { card: DatasetCard }): ReactElement {
  const styles = useStyles();
  return (
    <dl className={styles.card}>
      {CARD_ENTRIES.map((entry) => (
        <div key={entry.key}>
          <dt className={styles.term}>{entry.label}</dt>
          <dd className={styles.definition}>{card[entry.key]}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What the chosen dataset is: its description and card, a few records, and how often each correct answer appears. */
export function DatasetDetails(): ReactElement | null {
  const styles = useStyles();
  const shared = useEvaluateStyles();
  const dataset = useEvalSelector((state) => state.dataset);

  const prevalence = useMemo(
    () =>
      dataset
        ? dataset.manifest.labelColumns.map((column) => ({
            column,
            counts: valueCounts(dataset.records, column),
          }))
        : [],
    [dataset],
  );
  if (!dataset) return null;

  const { manifest, records } = dataset;
  const columns = [
    manifest.idColumn,
    ...inputColumns(manifest).filter((column) => column !== manifest.idColumn),
  ];
  const shown = columns.slice(0, MAX_PREVIEW_COLUMNS);
  const preview = records.slice(0, PREVIEW_ROWS);

  return (
    <div className={shared.stack}>
      <h3 className={shared.subhead}>About {manifest.title}</h3>
      <p className={shared.prose}>{manifest.description}</p>
      <p className={shared.note}>
        {plural(records.length, 'record')}.{' '}
        {dataset.source === 'upload' ? 'Uploaded by you.' : 'Synthetic data made for this lab.'}
        {manifest.prevalenceNote ? ` ${manifest.prevalenceNote}` : ''}
      </p>
      <details>
        <summary className={styles.summary}>Dataset card</summary>
        <DatasetCardList card={manifest.card} />
      </details>

      <h4 className={shared.subhead}>First {plural(preview.length, 'record')}</h4>
      <div
        className={shared.scroll}
        role="region"
        aria-label={`First records of ${manifest.title}`}
        tabIndex={0}
      >
        <table className={shared.table}>
          <thead>
            <tr>
              {shown.map((column) => (
                <th key={column} scope="col" className={shared.th}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.map((record, index) => (
              <tr key={`${index}:${String(record[manifest.idColumn])}`}>
                {shown.map((column) => (
                  <td
                    key={column}
                    className={mergeClasses(
                      shared.td,
                      shared.clip,
                      fieldNamed(manifest, column)?.type === 'number' && shared.numeric,
                    )}
                    title={cellText(record[column], TITLE_LENGTH)}
                  >
                    {cellText(record[column], CELL_LENGTH)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {columns.length > shown.length && (
        <p className={shared.note}>
          Showing {shown.length} of the {columns.length} columns the model can be shown. The next
          section chooses which ones it sees.
        </p>
      )}

      <h4 className={shared.subhead}>How often each correct answer appears</h4>
      {prevalence.length === 0 ? (
        <p className={shared.prose}>
          This dataset has no column with correct answers, so it cannot be scored.
        </p>
      ) : (
        <div className={styles.prevalence}>
          {prevalence.map(({ column, counts }) => {
            const description = fieldNamed(manifest, column)?.description;
            return (
              <div key={column} className={shared.tight}>
                <table className={shared.table}>
                  <caption className={shared.caption}>
                    {column}
                    {description ? <span className={styles.captionNote}>{description}</span> : null}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col" className={shared.th}>
                        Value
                      </th>
                      <th scope="col" className={mergeClasses(shared.th, shared.numeric)}>
                        Records
                      </th>
                      <th scope="col" className={mergeClasses(shared.th, shared.numeric)}>
                        Share
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {counts.rows.map((row) => (
                      <tr key={row.value}>
                        <td className={mergeClasses(shared.td, styles.wrap)}>{row.value}</td>
                        <td className={mergeClasses(shared.td, shared.numeric)}>
                          {formatInteger(row.count)}
                        </td>
                        <td className={mergeClasses(shared.td, shared.numeric)}>
                          {formatPercent(row.share)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {(counts.hidden > 0 || counts.empty > 0) && (
                  <p className={shared.note}>
                    {counts.hidden > 0 ? `${plural(counts.hidden, 'more value')} not shown. ` : ''}
                    {counts.empty > 0 ? `${plural(counts.empty, 'record')} with no value.` : ''}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
