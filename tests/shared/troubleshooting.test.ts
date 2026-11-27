import { describe, expect, it } from 'vitest';
import {
  LAB_ERROR_CODES,
  TROUBLESHOOTING,
  matchTroubleshooting,
  type LabErrorCode,
} from '@shared/index';

describe('troubleshooting entries', () => {
  it('have unique ids', () => {
    const ids = TROUBLESHOOTING.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('give a title, a symptom, at least one cause and at least one fix', () => {
    for (const entry of TROUBLESHOOTING) {
      expect(entry.title, entry.id).toBeTruthy();
      expect(entry.symptom, entry.id).toBeTruthy();
      expect(entry.causes.length, entry.id).toBeGreaterThan(0);
      expect(entry.fixes.length, entry.id).toBeGreaterThan(0);
    }
  });

  it('match by known error codes or by upstream status', () => {
    for (const entry of TROUBLESHOOTING) {
      const codes = entry.matches.codes ?? [];
      const statuses = entry.matches.upstreamStatus ?? [];
      expect(codes.length + statuses.length, entry.id).toBeGreaterThan(0);
      for (const code of codes)
        expect(LAB_ERROR_CODES as readonly string[], `${entry.id}: ${code}`).toContain(code);
    }
  });

  it('link only to https pages with a label', () => {
    for (const entry of TROUBLESHOOTING) {
      for (const link of entry.links) {
        expect(link.label, entry.id).toBeTruthy();
        expect(new URL(link.url).protocol, `${entry.id}: ${link.url}`).toBe('https:');
      }
    }
  });

  it('cover every error code except the ones the UI explains in place', () => {
    const covered = new Set<LabErrorCode>(
      TROUBLESHOOTING.flatMap((entry) => entry.matches.codes ?? []),
    );
    const uncovered = LAB_ERROR_CODES.filter((code) => !covered.has(code));
    expect(uncovered).toEqual(['invalid_request', 'cancelled', 'internal']);
  });
});

describe('matchTroubleshooting', () => {
  it('matches by error code', () => {
    expect(matchTroubleshooting({ code: 'forbidden', status: 403 })?.id).toBe('forbidden');
    expect(matchTroubleshooting({ code: 'credential_unavailable' })?.id).toBe(
      'credential-unavailable',
    );
    expect(matchTroubleshooting({ code: 'upstream_error', status: 503 })?.id).toBe(
      'upstream-error',
    );
  });

  it('groups the three session errors under one entry', () => {
    for (const code of [
      'lab_session_invalid',
      'lab_origin_rejected',
      'lab_host_rejected',
    ] as const) {
      expect(matchTroubleshooting({ code })?.id, code).toBe('lab-session');
    }
  });

  it('falls back to the upstream status when no entry names the code', () => {
    expect(matchTroubleshooting({ code: 'internal', status: 429 })?.id).toBe('rate-limited');
  });

  it('returns nothing for errors the UI explains in place', () => {
    expect(matchTroubleshooting({ code: 'cancelled' })).toBeUndefined();
    expect(matchTroubleshooting({ code: 'invalid_request' })).toBeUndefined();
  });
});
