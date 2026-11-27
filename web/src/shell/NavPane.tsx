import { Fragment } from 'react';
import {
  NavDrawer,
  NavDrawerBody,
  NavDrawerFooter,
  NavItem,
  NavSectionHeader,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { LAB_VERSION } from '@shared/index';
import { NAV_GROUPS, formatHash, tabsInGroup } from '../nav';
import { NAV_ICONS } from './navIcons';
import { useShell } from './ShellContext';

export const NAV_WIDTH = 232;

const useStyles = makeStyles({
  drawer: {
    width: `${NAV_WIDTH}px`,
    flexShrink: 0,
    backgroundColor: tokens.colorNeutralBackground2,
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  // Fluent paints every item on its own, darker plate. Let the drawer show through so the bar is not the only cue.
  navItem: {
    backgroundColor: tokens.colorSubtleBackground,
    ':hover': { backgroundColor: tokens.colorSubtleBackgroundHover },
    ':active': { backgroundColor: tokens.colorSubtleBackgroundPressed },
    '&[aria-current=page]': { backgroundColor: tokens.colorSubtleBackgroundSelected },
    '&[aria-current=page]:hover': { backgroundColor: tokens.colorSubtleBackgroundSelected },
  },
  footer: { padding: tokens.spacingVerticalM, color: tokens.colorNeutralForeground3 },
});

export interface NavPaneProps {
  type: 'inline' | 'overlay';
  open: boolean;
  onOpenChange(open: boolean): void;
}

export function NavPane({ type, open, onOpenChange }: NavPaneProps) {
  const styles = useStyles();
  const { route } = useShell();

  return (
    <NavDrawer
      type={type}
      open={open}
      selectedValue={route.tab}
      className={styles.drawer}
      onOpenChange={(_, data) => onOpenChange(data.open)}
      onNavItemSelect={() => {
        if (type === 'overlay') onOpenChange(false);
      }}
    >
      <NavDrawerBody>
        {NAV_GROUPS.map((group) => (
          <Fragment key={group.id}>
            <NavSectionHeader>{group.label}</NavSectionHeader>
            {tabsInGroup(group.id).map((tab) => (
              <NavItem
                key={tab.id}
                value={tab.id}
                href={formatHash(tab.id)}
                icon={NAV_ICONS[tab.id]}
                className={styles.navItem}
              >
                {tab.label}
              </NavItem>
            ))}
          </Fragment>
        ))}
      </NavDrawerBody>
      <NavDrawerFooter>
        <Text size={200} className={styles.footer}>
          Synthetic data only · v{LAB_VERSION}
        </Text>
      </NavDrawerFooter>
    </NavDrawer>
  );
}
