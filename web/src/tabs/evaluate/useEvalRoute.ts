import { useEffect } from 'react';
import { applyEvalRoute } from '../../eval/evalRoute';
import { useSession } from '../../shell/SessionContext';
import { useShell } from '../../shell/ShellContext';

/** Opens what `#/evaluate?scenario=<id>` or `#/evaluate?dataset=<id>` names, once per route. See `applyEvalRoute`. */
export function useEvalRoute(announce: (message: string) => void): void {
  const { client } = useSession();
  const { route, setNotice } = useShell();

  useEffect(() => {
    void applyEvalRoute(route, { client, announce, setNotice });
  }, [route, client, announce, setNotice]);
}
