import { Field, Select } from '@fluentui/react-components';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Block, DataTable, Note, Prose, Section } from './parts';
import { useResultStyles } from './styles';
import type { SlicesView } from './types';

/** The same rates, broken down by one column of the dataset, with the gaps between slices put in plain words. */
export function SlicesSection({ view }: { view: SlicesView }): ReactElement {
  const styles = useResultStyles();
  const [chosen, setChosen] = useState<string | null>(null);
  // The columns can change with the run, so a choice that no longer exists falls back to the first one.
  const selected = view.columns.find((entry) => entry.column === chosen) ?? view.columns[0];

  return (
    <Section title="Results by slice">
      {view.unavailable !== null && <Prose>{view.unavailable}</Prose>}
      {selected !== undefined && (
        <>
          <Field className={styles.field} label="Break down by">
            <Select value={selected.column} onChange={(_event, data) => setChosen(data.value)}>
              {view.columns.map((entry) => (
                <option key={entry.column} value={entry.column}>
                  {entry.column}
                </option>
              ))}
            </Select>
          </Field>
          <Note>{selected.basis}</Note>
          {selected.table !== null && <DataTable table={selected.table} />}
          {selected.empty !== null && <Prose>{selected.empty}</Prose>}
          {selected.hidden !== null && <Note>{selected.hidden}</Note>}
          {selected.findings.length > 0 && (
            <Block title="Gaps between slices">
              {selected.findings.map((finding, index) => (
                <Prose key={`${index}:${finding}`}>{finding}</Prose>
              ))}
            </Block>
          )}
        </>
      )}
    </Section>
  );
}
