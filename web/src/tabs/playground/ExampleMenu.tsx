import type { ReactElement } from 'react';
import {
  Menu,
  MenuButton,
  MenuDivider,
  MenuGroup,
  MenuGroupHeader,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  makeStyles,
} from '@fluentui/react-components';
import { LibraryRegular } from '@fluentui/react-icons';
import type { LabClient } from '../../api/client';
import {
  loadBlank,
  loadScenario,
  loadScenarioCatalog,
  loadStarter,
  type ScenarioCatalog,
} from './playgroundStore';
import { groupExamples } from './runStatus';
import { STARTER_INFO } from './starter';

const useStyles = makeStyles({
  // Fourteen examples plus the built-in ones are taller than a laptop screen.
  popover: { maxHeight: 'min(70vh, 560px)', overflowY: 'auto' },
});

export interface ExampleMenuProps {
  client: LabClient;
  catalog: ScenarioCatalog;
  announce: (message: string) => void;
  /** Opens the full example library. */
  onBrowse: () => void;
}

/** Loads the starter, a blank request or one of the library examples into the editor. */
export function ExampleMenu({
  client,
  catalog,
  announce,
  onBrowse,
}: ExampleMenuProps): ReactElement {
  const styles = useStyles();
  const groups = catalog.status === 'ready' ? groupExamples(catalog.scenarios) : [];

  return (
    <Menu>
      <MenuTrigger disableButtonEnhancement>
        <MenuButton icon={<LibraryRegular />}>Examples</MenuButton>
      </MenuTrigger>
      <MenuPopover className={styles.popover}>
        <MenuList>
          <MenuGroup>
            <MenuGroupHeader>Built in</MenuGroupHeader>
            <MenuItem
              onClick={() => {
                loadStarter();
                announce(`Loaded example: ${STARTER_INFO.title}`);
              }}
            >
              {STARTER_INFO.title}
            </MenuItem>
            <MenuItem
              onClick={() => {
                loadBlank();
                announce('Started a blank request.');
              }}
            >
              Blank request
            </MenuItem>
          </MenuGroup>
          {catalog.status === 'ready' ? (
            groups.length === 0 ? (
              <>
                <MenuDivider />
                <MenuItem disabled>No library examples found</MenuItem>
              </>
            ) : (
              groups.map((group) => (
                <MenuGroup key={group.track}>
                  <MenuDivider />
                  <MenuGroupHeader>{group.label}</MenuGroupHeader>
                  {group.examples.map((example) => (
                    <MenuItem
                      key={example.id}
                      onClick={() => {
                        const scenario = catalog.scenarios.find(
                          (candidate) => candidate.id === example.id,
                        );
                        if (!scenario) return;
                        announce(loadScenario(scenario));
                      }}
                    >
                      {example.title}
                    </MenuItem>
                  ))}
                </MenuGroup>
              ))
            )
          ) : catalog.status === 'failed' ? (
            <>
              <MenuDivider />
              <MenuItem disabled>Examples could not be loaded</MenuItem>
              <MenuItem onClick={() => void loadScenarioCatalog(client)}>Try again</MenuItem>
            </>
          ) : (
            <>
              <MenuDivider />
              <MenuItem disabled>Loading examples…</MenuItem>
            </>
          )}
          <MenuDivider />
          <MenuItem onClick={onBrowse}>Browse all examples…</MenuItem>
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}
