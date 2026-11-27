import type { ReactElement, ReactNode } from 'react';
import { MessageBar, MessageBarBody } from '@fluentui/react-components';

export interface CalloutProps {
  intent: 'info' | 'warning';
  children: ReactNode;
}

/**
 * A message bar without a title. Fluent points the bar's aria-labelledby at its title, so a bar that has none
 * would refer to an element that is not there; the reference is dropped here.
 */
export function Callout({ intent, children }: CalloutProps): ReactElement {
  return (
    <MessageBar intent={intent} layout="multiline" aria-labelledby={undefined}>
      <MessageBarBody>{children}</MessageBarBody>
    </MessageBar>
  );
}
