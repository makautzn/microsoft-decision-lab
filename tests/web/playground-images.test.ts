import { beforeEach, describe, expect, it } from 'vitest';
import type { DecisionRequest, Scenario, ScenarioFixture } from '@shared/index';
import { generateFixtureAssetSync } from '../../web/src/images/generators';
import { checkDraft } from '../../web/src/questions/draft';
import {
  editDraft,
  getPlayground,
  loadScenario,
  resetPlayground,
  undoReplace,
} from '../../web/src/tabs/playground/playgroundStore';

const PHOTO: ScenarioFixture = {
  name: 'claim-photo',
  generator: 'damage-photo',
  params: { severity: 'none' },
};

const photoRequest: DecisionRequest = {
  state: 'Claim CL-1. Photo: image:claim-photo',
  questions: { damage: { type: 'noul', instructions: 'Does the photo show damage?' } },
};

const plainRequest: DecisionRequest = {
  state: 'Booking BK-1',
  questions: { fraud_risk: { type: 'noul', instructions: 'Is this booking fraudulent?' } },
};

function scenarioWith(
  id: string,
  fixtures: ScenarioFixture[],
  request: DecisionRequest = photoRequest,
): Scenario {
  return {
    id,
    title: `Scenario ${id}`,
    summary: 'A summary',
    track: 'fraud',
    pattern: 'route-work',
    tags: [],
    whatToNotice: ['Look here'],
    request,
    fixtures,
  };
}

beforeEach(() => {
  resetPlayground();
});

describe('loading an example that has pictures', () => {
  it('draws them into the draft, so the request it loads is ready to send', () => {
    const message = loadScenario(scenarioWith('f4', [PHOTO]));
    const { draft, dirty, loaded } = getPlayground();
    expect(message).toBe('Loaded example: Scenario f4');
    expect(Object.keys(draft.assets)).toEqual(['claim-photo']);
    expect(draft.assets['claim-photo']?.format).toBe('png');
    expect(loaded?.id).toBe('f4');
    expect(dirty).toBe(false);
    const check = checkDraft(draft);
    expect(check.valid).toBe(true);
    expect(Object.keys(check.request?.assets ?? {})).toEqual(['claim-photo']);
  });

  it('draws the same picture every time, which is what lets a saved answer be found again', () => {
    loadScenario(scenarioWith('first', [PHOTO]));
    const first = getPlayground().draft.assets['claim-photo']?.data_base64;
    loadScenario(scenarioWith('second', [PHOTO]));
    expect(first).toBeTruthy();
    expect(getPlayground().draft.assets['claim-photo']?.data_base64).toBe(first);
  });

  it('keeps the pictures a request already carries next to the ones it draws', () => {
    const own = generateFixtureAssetSync({ name: 'extra', generator: 'test-pattern' });
    if (!own.ok) throw new Error(own.message);
    const request: DecisionRequest = {
      ...photoRequest,
      state: `${photoRequest.state} and image:extra`,
      assets: { extra: own.asset },
    };
    loadScenario(scenarioWith('both', [PHOTO], request));
    expect(Object.keys(getPlayground().draft.assets).sort()).toEqual(['claim-photo', 'extra']);
  });

  it('still loads the example when a picture cannot be drawn, and says which one', () => {
    const message = loadScenario(
      scenarioWith('broken', [{ name: 'claim-photo', generator: 'stock-photo' }]),
    );
    expect(message).toMatch(/^Loaded example: Scenario broken\. /);
    expect(message).toContain('stock-photo');
    const { draft, loaded } = getPlayground();
    expect(loaded?.id).toBe('broken');
    expect(draft.assets).toEqual({});
    expect(checkDraft(draft).issues.some((issue) => issue.code === 'asset.ref.undeclared')).toBe(
      true,
    );
  });

  it('brings a replaced draft back with its pictures when the load is undone', () => {
    loadScenario(scenarioWith('first', [PHOTO]));
    editDraft((draft) => ({ ...draft, stateText: `${draft.stateText} (edited)` }));
    const edited = getPlayground().draft;

    loadScenario(scenarioWith('second', [], plainRequest));
    expect(getPlayground().draft.assets).toEqual({});

    undoReplace();
    expect(getPlayground().draft).toBe(edited);
    expect(Object.keys(getPlayground().draft.assets)).toEqual(['claim-photo']);
  });
});
