import { makeStyles, tokens } from '@fluentui/react-components';

const useStyles = makeStyles({
  track: { stroke: tokens.colorNeutralStroke1, strokeWidth: '3px', strokeLinecap: 'round' },
  fill: { stroke: tokens.colorBrandForeground1, strokeWidth: '3px', strokeLinecap: 'round' },
  marker: {
    fill: tokens.colorNeutralBackground1,
    stroke: tokens.colorBrandForeground1,
    strokeWidth: '2.5px',
  },
});

/** A rail with a filled stretch and a ring at the decision point: the lab's recurring graphic. */
export function Logo({ size = 24 }: { size?: number }) {
  const styles = useStyles();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <line className={styles.track} x1="3" y1="12" x2="21" y2="12" />
      <line className={styles.fill} x1="3" y1="12" x2="14" y2="12" />
      <circle className={styles.marker} cx="14" cy="12" r="4" />
    </svg>
  );
}
