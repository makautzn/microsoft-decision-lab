import { Fragment, type ReactElement } from 'react';
import { splitInline } from './splitInline';
import { useGuideStyles } from './styles';

/** Text in which `backticks` mark inline code. */
export function Inline({ text }: { text: string }): ReactElement {
  const styles = useGuideStyles();
  return (
    <>
      {splitInline(text).map((part, index) =>
        part.kind === 'code' ? (
          <code key={index} className={styles.code}>
            {part.text}
          </code>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}
