import { expect, type APIRequestContext } from '@playwright/test';

/** Every tab of the lab, in the order the navigation lists them. */
export const TABS = [
  { name: 'Guide', hash: '#/guide' },
  { name: 'Scenarios', hash: '#/scenarios' },
  { name: 'Playground', hash: '#/playground' },
  { name: 'Evaluate', hash: '#/evaluate' },
  { name: 'Policy', hash: '#/policy' },
  { name: 'Robustness', hash: '#/robustness' },
  { name: 'Pipeline', hash: '#/pipeline' },
  { name: 'Hybrid', hash: '#/hybrid' },
  { name: 'Deploy', hash: '#/deploy' },
] as const;

/**
 * Puts the lab server back on Live answers. The server keeps its answer source from one test to the next, so a
 * test that switches to Recorded calls this afterwards, whether or not it passed.
 */
export async function restoreLiveMode(request: APIRequestContext): Promise<void> {
  const session = await request.get('/api/session');
  expect(session.ok()).toBe(true);
  const { token } = (await session.json()) as { token: string };
  const response = await request.put('/api/mode', {
    headers: { 'X-Lab-Token': token },
    data: { mode: 'live' },
  });
  expect(response.ok()).toBe(true);
}
