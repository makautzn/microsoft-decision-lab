import type { ChangeEvent, ReactElement } from 'react';
import { MessageBar, MessageBarBody, Select, mergeClasses } from '@fluentui/react-components';
import { cellText } from '../../eval/datasetStats';
import { selectRunning, setMapping, useEvalSelector } from '../../eval/evalStore';
import { assignRole, roleOf, type MappingRole } from '../../eval/ingest';
import { plural } from '../../format';
import { IssueList } from '../../questions/IssueList';
import { useEvaluateStyles } from './styles';

const ROLES: ReadonlyArray<{ role: MappingRole; label: string }> = [
  { role: 'state', label: 'Shown to the model' },
  { role: 'label', label: 'Correct answer' },
  { role: 'slice', label: 'Group results by' },
  { role: 'baseline', label: 'Current system’s score' },
  { role: 'id', label: 'Record id' },
];

const EXAMPLE_LENGTH = 40;

/** Where an uploaded file's columns get their jobs. Only columns shown to the model are ever sent. */
export function UploadMapping(): ReactElement | null {
  const shared = useEvaluateStyles();
  const upload = useEvalSelector((state) => state.upload);
  const running = useEvalSelector(selectRunning);
  if (!upload) return null;

  const { upload: file, mapping, issues } = upload;
  const example = file.records[0];

  function change(column: string, event: ChangeEvent<HTMLSelectElement>): void {
    const next = ROLES.find((entry) => entry.role === event.target.value);
    if (next) setMapping(assignRole(mapping, column, next.role));
  }

  return (
    <div className={shared.stack}>
      <h3 className={shared.subhead}>Columns in {file.fileName}</h3>
      <p className={shared.prose}>
        {plural(file.records.length, 'record')} and {plural(file.columns.length, 'column')}. Choose
        what each column is for. The model sees only the columns marked “Shown to the model”. The
        correct answer, the grouping columns and the current system’s score stay out of every
        request.
      </p>
      <div
        className={shared.scroll}
        role="region"
        aria-label={`Columns in ${file.fileName}`}
        tabIndex={0}
      >
        <table className={shared.table}>
          <thead>
            <tr>
              <th scope="col" className={shared.th}>
                Column
              </th>
              <th scope="col" className={shared.th}>
                First record
              </th>
              <th scope="col" className={shared.th}>
                Used as
              </th>
            </tr>
          </thead>
          <tbody>
            {file.columns.map((column) => {
              const role = roleOf(column, mapping);
              const value = example?.[column];
              return (
                <tr key={column}>
                  <th scope="row" className={mergeClasses(shared.td, shared.clip)} title={column}>
                    {column}
                  </th>
                  <td className={mergeClasses(shared.td, shared.clip)} title={cellText(value, 400)}>
                    {cellText(value, EXAMPLE_LENGTH)}
                  </td>
                  <td className={shared.td}>
                    {role === 'id' ? (
                      <span>
                        {column === file.generatedIdColumn
                          ? 'Record id, added by the lab'
                          : 'Record id'}
                      </span>
                    ) : (
                      <Select
                        aria-label={`What column ${column} is used as`}
                        value={role}
                        disabled={running}
                        onChange={(event) => {
                          change(column, event);
                        }}
                      >
                        {ROLES.map((entry) => (
                          <option key={entry.role} value={entry.role}>
                            {entry.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className={shared.note}>
        To use another column as the record id, choose “Record id” on that column.
      </p>
      {file.warnings.length > 0 && (
        <MessageBar intent="warning" layout="multiline">
          <MessageBarBody>
            <ul className={shared.list}>
              {file.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </MessageBarBody>
        </MessageBar>
      )}
      <IssueList issues={issues} />
    </div>
  );
}
