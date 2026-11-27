import { Fragment, type ReactElement, type ReactNode } from 'react';
import { Link } from '@fluentui/react-components';
import { TROUBLESHOOTING } from '@shared/troubleshooting';
import { formatHash } from '../../nav';
import { useShell } from '../../shell/ShellContext';
import { useDeployStyles } from './styles';
import { splitInlineCode } from './topic';

/** A link to another site that opens in a new tab and says so to screen readers. */
export function ExternalLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}): ReactElement {
  const styles = useDeployStyles();
  return (
    <Link href={href} target="_blank" rel="noreferrer">
      {children}
      <span className={styles.srOnly}> (opens in a new tab)</span>
    </Link>
  );
}

/** Text in which `backticks` mark inline code. */
export function InlineText({ text }: { text: string }): ReactElement {
  const styles = useDeployStyles();
  return (
    <>
      {splitInlineCode(text).map((part, index) =>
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

/**
 * A link to a troubleshooting entry on this tab. The address already names that entry, so following it
 * would not change the page: when it is already the current topic, `onReveal` opens and scrolls to it instead.
 */
export function TopicLink({
  topic,
  onReveal,
  children,
}: {
  topic: string;
  onReveal: () => void;
  children: ReactNode;
}): ReactElement {
  const { route } = useShell();
  return (
    <Link
      href={formatHash('deploy', { topic })}
      onClick={(event) => {
        if (route.params.get('topic') === topic) {
          event.preventDefault();
          onReveal();
        }
      }}
    >
      {children}
    </Link>
  );
}

/** A link to a troubleshooting entry, worded with the entry's own title. */
export function EntryLink({ id, onReveal }: { id: string; onReveal: () => void }): ReactElement {
  const title = TROUBLESHOOTING.find((entry) => entry.id === id)?.title ?? id;
  return (
    <TopicLink topic={id} onReveal={onReveal}>
      {title}
    </TopicLink>
  );
}
