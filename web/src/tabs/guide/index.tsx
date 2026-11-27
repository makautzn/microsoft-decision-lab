import type { ReactElement } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';
import { tabById } from '../../nav';
import { useAnnouncer } from '../../ui/Announcer';
import { PageHeader } from '../../ui/PageHeader';
import { ExerciseList } from './ExerciseList';
import { Overview } from './Overview';
import { Resources } from './Resources';
import { ResponsibleUse } from './ResponsibleUse';
import { SetupChecklist } from './SetupChecklist';
import { TalkTrackSection } from './TalkTrackSection';

const useStyles = makeStyles({
  page: {
    display: 'flex',
    flexDirection: 'column',
    rowGap: tokens.spacingVerticalXXL,
    minWidth: 0,
  },
});

export default function GuideTab(): ReactElement {
  const styles = useStyles();
  const { region, announce } = useAnnouncer();
  return (
    <>
      <PageHeader
        title={tabById('guide').label}
        description="Read what Decision does, check your setup, then work through the exercises or present the lab. The responsible-use notes are near the end."
      />
      <div className={styles.page}>
        <Overview />
        <SetupChecklist announce={announce} />
        <ExerciseList />
        <TalkTrackSection />
        <ResponsibleUse />
        <Resources />
      </div>
      {region}
    </>
  );
}
