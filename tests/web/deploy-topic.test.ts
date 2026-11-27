import { describe, expect, it } from 'vitest';
import { TROUBLESHOOTING } from '@shared/troubleshooting';
import { resolveTopic, splitInlineCode } from '../../web/src/tabs/deploy/topic';

describe('resolveTopic', () => {
  it('returns the id of a known entry', () => {
    const first = TROUBLESHOOTING[0];
    expect(first).toBeDefined();
    expect(resolveTopic(first?.id, TROUBLESHOOTING)).toBe(first?.id);
    expect(resolveTopic('  forbidden ', [{ id: 'forbidden' }])).toBe('forbidden');
  });

  it.each([null, undefined, '', '   ', 'no-such-entry', 'FORBIDDEN'])('ignores %j', (param) => {
    expect(resolveTopic(param, [{ id: 'forbidden' }])).toBeNull();
  });
});

describe('splitInlineCode', () => {
  it('separates text from backtick spans in order', () => {
    expect(
      splitInlineCode('Run `az login --tenant <tenant-id>` and try again, or `az account show`.'),
    ).toEqual([
      { kind: 'text', text: 'Run ' },
      { kind: 'code', text: 'az login --tenant <tenant-id>' },
      { kind: 'text', text: ' and try again, or ' },
      { kind: 'code', text: 'az account show' },
      { kind: 'text', text: '.' },
    ]);
  });

  it('keeps unmatched backticks as text and returns nothing for empty text', () => {
    expect(splitInlineCode('a ` b')).toEqual([{ kind: 'text', text: 'a ` b' }]);
    expect(splitInlineCode('')).toEqual([]);
  });
});
