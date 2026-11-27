import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button, makeStyles, tokens } from '@fluentui/react-components';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: tokens.spacingVerticalM,
    maxWidth: '68ch',
    padding: tokens.spacingVerticalXL,
    border: `1px solid ${tokens.colorPaletteRedBorder2}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
  },
  title: {
    margin: 0,
    fontSize: tokens.fontSizeBase400,
    lineHeight: tokens.lineHeightBase400,
    fontWeight: tokens.fontWeightSemibold,
  },
  text: { margin: 0, color: tokens.colorNeutralForeground2 },
  message: {
    margin: 0,
    maxWidth: '100%',
    overflow: 'auto',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
  },
});

function Fallback({ error, onReset }: { error: Error; onReset(): void }) {
  const styles = useStyles();
  return (
    <div className={styles.root} role="alert">
      <h2 className={styles.title}>This page stopped working</h2>
      <p className={styles.text}>
        Your inputs on other pages are not affected. Reload this page to continue; if it happens
        again, the message below helps to find the cause.
      </p>
      <pre className={styles.message}>{error.message}</pre>
      <Button appearance="primary" onClick={onReset}>
        Reload this page
      </Button>
    </div>
  );
}

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Keeps a crash in one tab from taking the whole lab down. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Tab crashed:', error, info.componentStack);
  }

  override render(): ReactNode {
    if (this.state.error) {
      return <Fallback error={this.state.error} onReset={() => this.setState({ error: null })} />;
    }
    return this.props.children;
  }
}
