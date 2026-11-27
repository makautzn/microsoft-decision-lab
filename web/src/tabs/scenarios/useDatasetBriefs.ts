import { useEffect, useState } from 'react';
import {
  loadDatasetBriefs,
  peekDatasetBriefs,
  type DatasetBriefs,
  type DatasetSource,
} from './datasetBriefs';

/** Dataset titles and sizes, or null until the lab has listed them (and for good if it cannot). */
export function useDatasetBriefs(source: DatasetSource): DatasetBriefs | null {
  const [briefs, setBriefs] = useState<DatasetBriefs | null>(() => peekDatasetBriefs(source));
  useEffect(() => {
    let live = true;
    void loadDatasetBriefs(source).then((loaded) => {
      if (live && loaded) setBriefs(loaded);
    });
    return () => {
      live = false;
    };
  }, [source]);
  return briefs;
}
