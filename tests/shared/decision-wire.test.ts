import { describe, expect, it } from 'vitest';
import {
  canonicalRequestJson,
  toWireBody,
  toWireContent,
  type DecisionRequest,
} from '@shared/index';
import { makePng, toBase64 } from '../helpers/images';

const base: DecisionRequest = {
  state: 'Order 42 was rerouted twice.',
  questions: {
    risky: { type: 'noul', instructions: 'Is the order risky?' },
    lane: {
      type: 'choice',
      instructions: 'Which lane?',
      criteria: { fast: 'Low risk', slow: 'Needs review', cannot_tell: null },
    },
    severity: { type: 'score', criteria: ['Low', 'Medium', 'High'] },
  },
};

describe('toWireBody', () => {
  it('puts the deployment name first and keeps the rest of the shape', () => {
    const body = toWireBody(base, 'decision-dev');
    expect(Object.keys(body)).toEqual(['model', 'state', 'questions']);
    expect(body.model).toBe('decision-dev');
    expect(body.questions.lane).toEqual({
      type: 'choice',
      instructions: 'Which lane?',
      criteria: { fast: 'Low risk', slow: 'Needs review', cannot_tell: null },
    });
  });

  it('leaves out blank instructions and empty noul criteria', () => {
    const body = toWireBody(
      {
        state: 'x',
        questions: {
          a: { type: 'noul', instructions: '   ', criteria: { true: '', false: '  ' } },
          b: { type: 'noul', instructions: 'Is it b?', criteria: { true: 'Yes it is' } },
        },
      },
      'd',
    );
    expect(body.questions.a).toEqual({ type: 'noul' });
    expect(body.questions.b).toEqual({
      type: 'noul',
      instructions: 'Is it b?',
      criteria: { true: 'Yes it is' },
    });
  });

  it('can send the definition under the question key instead', () => {
    const body = toWireBody(base, 'd', { questionKey: 'question' });
    expect(body.questions.risky).toEqual({ type: 'noul', question: 'Is the order risky?' });
  });

  it('sends only the images that are referenced and omits assets when none remain', () => {
    const image = {
      type: 'image' as const,
      format: 'png' as const,
      data_base64: toBase64(makePng(300, 300)),
    };
    const withImage = toWireBody(
      { ...base, state: 'See image:a', assets: { a: image, unused: image } },
      'd',
    );
    expect(Object.keys(withImage.assets ?? {})).toEqual(['a']);
    const without = toWireBody({ ...base, assets: { unused: image } }, 'd');
    expect(without).not.toHaveProperty('assets');
  });

  it('keeps unreferenced images when pruning is switched off', () => {
    const image = {
      type: 'image' as const,
      format: 'png' as const,
      data_base64: toBase64(makePng(300, 300)),
    };
    const body = toWireContent(
      { ...base, assets: { unused: image } },
      { questionKey: 'instructions', pruneUnusedAssets: false },
    );
    expect(Object.keys(body.assets ?? {})).toEqual(['unused']);
  });

  it('does not alter the request', () => {
    const copy = structuredClone(base);
    toWireBody(base, 'd');
    expect(base).toEqual(copy);
  });
});

describe('canonicalRequestJson', () => {
  it('ignores the order of question names and asset names', () => {
    const reordered: DecisionRequest = {
      state: base.state,
      questions: {
        severity: base.questions.severity!,
        lane: base.questions.lane!,
        risky: base.questions.risky!,
      },
    };
    expect(canonicalRequestJson(reordered)).toBe(canonicalRequestJson(base));
  });

  it('changes when option order changes, because order is meaningful', () => {
    const swapped: DecisionRequest = {
      ...base,
      questions: {
        ...base.questions,
        lane: {
          type: 'choice',
          instructions: 'Which lane?',
          criteria: { slow: 'Needs review', fast: 'Low risk', cannot_tell: null },
        },
      },
    };
    expect(canonicalRequestJson(swapped)).not.toBe(canonicalRequestJson(base));
  });

  it('changes when score levels are reordered', () => {
    const reversed: DecisionRequest = {
      ...base,
      questions: {
        ...base.questions,
        severity: { type: 'score', criteria: ['High', 'Medium', 'Low'] },
      },
    };
    expect(canonicalRequestJson(reversed)).not.toBe(canonicalRequestJson(base));
  });

  it('changes when the state changes', () => {
    expect(canonicalRequestJson({ ...base, state: 'Another order.' })).not.toBe(
      canonicalRequestJson(base),
    );
  });

  it('treats blank instructions and unused images as absent', () => {
    const noisy: DecisionRequest = {
      ...base,
      questions: {
        ...base.questions,
        severity: { type: 'score', instructions: '  ', criteria: ['Low', 'Medium', 'High'] },
      },
      assets: {
        unused: { type: 'image', format: 'png', data_base64: toBase64(makePng(300, 300)) },
      },
    };
    expect(canonicalRequestJson(noisy)).toBe(canonicalRequestJson(base));
  });
});
