import { Text } from '@fluentui/react-components';
import { tabById, type TabId } from '../nav';
import { PageHeader } from './PageHeader';

/** Placeholder for a tab whose content has not been built yet. */
export function ComingSoon({ tab }: { tab: TabId }) {
  const { label, summary } = tabById(tab);
  return (
    <>
      <PageHeader title={label} description={summary} />
      <Text>This section is not built yet.</Text>
    </>
  );
}
