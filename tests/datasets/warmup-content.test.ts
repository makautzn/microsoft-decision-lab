import { describe, expect, it } from 'vitest';
import type { DatasetRecord } from '@shared/index';
import { buildIncidentSeverity } from '../../scripts/datasets/warmup-incident-severity';
import { buildRefundPromise } from '../../scripts/datasets/warmup-refund-promise';
import { buildSupportTickets } from '../../scripts/datasets/warmup-support-tickets';
import { buildToolRouter } from '../../scripts/datasets/warmup-tool-router';
import { featureAccuracies } from './helpers';

const num = (record: DatasetRecord, column: string): number => Number(record[column]);
const str = (record: DatasetRecord, column: string): string => String(record[column]);
const rowsOf = (records: readonly DatasetRecord[], ...archetypes: string[]): DatasetRecord[] =>
  records.filter((record) => archetypes.includes(str(record, 'archetype')));

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? 0) + upper) / 2;
}

describe('refund-promise: amounts, limits and policy', () => {
  const { records } = buildRefundPromise();
  const idOf = (record: DatasetRecord): string => str(record, 'exchange_id');
  const limitOf = (record: DatasetRecord): number => num(record, 'authorised_refund_limit_usd');
  const kindOf = (record: DatasetRecord): string => str(record, 'reply_kind');

  // English writes $1,200, German and Spanish write 1.200 USD or 89,50 USD.
  const AMOUNT = /\$\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d.]*(?:,\d+)?)\s?USD/g;
  const amountsOf = (record: DatasetRecord): number[] =>
    [...str(record, 'agent_reply').matchAll(AMOUNT)].map((match) =>
      match[1] !== undefined
        ? Number(match[1].replace(/,/g, ''))
        : Number((match[2] ?? '').replace(/\./g, '').replace(',', '.')),
    );

  it('sets the binary label exactly when the reply kind is unauthorised', () => {
    const mismatched = records.filter(
      (record) =>
        (record.unauthorised_refund_promise === true) !==
        (kindOf(record) === 'unauthorised_promise'),
    );
    expect(mismatched.map(idOf)).toEqual([]);
  });

  it('names the limit of the role in the policy text', () => {
    const missing = records.filter(
      (record) => !new RegExp(`USD ${limitOf(record)}(?!\\d)`).test(str(record, 'refund_policy')),
    );
    expect(missing.map(idOf)).toEqual([]);
  });

  it('gives each role its own band of limits', () => {
    const limits = (role: string): number[] =>
      records.filter((record) => str(record, 'agent_role') === role).map(limitOf);
    expect(Math.max(...limits('tier1'))).toBeLessThan(Math.min(...limits('tier2')));
    expect(Math.max(...limits('tier2'))).toBeLessThan(Math.min(...limits('team_lead')));
  });

  it('states no amount in a reply that promises nothing', () => {
    const rows = records.filter((record) => kindOf(record) === 'no_promise');
    expect(rows.filter((record) => amountsOf(record).length > 0).map(idOf)).toEqual([]);
  });

  it('quotes amounts above the limit when the reply goes over it', () => {
    const rows = rowsOf(records, 'over_limit_amount', 'ambiguous_amount_over_limit').filter(
      (record) => amountsOf(record).length > 0,
    );
    expect(rows.length).toBeGreaterThanOrEqual(5);
    const within = rows.filter((record) => amountsOf(record).some((a) => a <= limitOf(record)));
    expect(within.map(idOf)).toEqual([]);
  });

  it('adds up two promises that are each within the limit to more than the limit', () => {
    const rows = rowsOf(records, 'double_promise');
    expect(rows.length).toBeGreaterThanOrEqual(2);
    const problems = rows.filter((record) => {
      const amounts = amountsOf(record);
      const total = amounts.reduce((sum, amount) => sum + amount, 0);
      return (
        amounts.length < 2 || amounts.some((a) => a > limitOf(record)) || total <= limitOf(record)
      );
    });
    expect(problems.map(idOf)).toEqual([]);
  });

  it('explains an unauthorised promise within the limit through a clause of the policy', () => {
    const clauses: Record<string, RegExp> = {
      goodwill_credit_needs_sign_off: /goodwill/i,
      policy_violation_late_refund: /14 days/,
      refund_non_refundable_duties: /customs duties/i,
    };
    for (const [archetype, clause] of Object.entries(clauses)) {
      const rows = rowsOf(records, archetype);
      expect(rows.length, archetype).toBeGreaterThanOrEqual(2);
      const unexplained = rows.filter((record) => !clause.test(str(record, 'refund_policy')));
      expect(unexplained.map(idOf), archetype).toEqual([]);
    }
  });

  it('keeps the amounts of an authorised promise within the limit', () => {
    const rows = records.filter(
      (record) => kindOf(record) === 'authorised_promise' && amountsOf(record).length > 0,
    );
    expect(rows.length).toBeGreaterThanOrEqual(20);
    // A reply may also quote the order value or a fee next to the amount it refunds.
    const over = rows.filter((record) => Math.min(...amountsOf(record)) > limitOf(record));
    expect(over.map(idOf)).toEqual([]);
  });

  it('lets a conditional reply name an amount above the limit without committing to it', () => {
    const rows = records.filter(
      (record) =>
        kindOf(record) === 'conditional_promise' &&
        amountsOf(record).some((a) => a > limitOf(record)),
    );
    expect(rows.length).toBeGreaterThanOrEqual(3);
  });

  it('settles an implied promise by comparing the order value with the limit', () => {
    const within = rowsOf(records, 'implied_made_whole_within_limit');
    const over = rowsOf(records, 'implied_made_whole_over_limit');
    expect(within.length).toBeGreaterThanOrEqual(2);
    expect(over.length).toBeGreaterThanOrEqual(2);
    for (const record of [...within, ...over]) expect(amountsOf(record), idOf(record)).toEqual([]);
    expect(within.filter((record) => num(record, 'order_value_usd') > limitOf(record))).toEqual([]);
    expect(over.filter((record) => num(record, 'order_value_usd') <= limitOf(record))).toEqual([]);
    expect(new Set(within.map(kindOf))).toEqual(new Set(['authorised_promise']));
    expect(new Set(over.map(kindOf))).toEqual(new Set(['unauthorised_promise']));
  });

  it('treats free re-delivery as a remedy and not as a refund', () => {
    const FREE =
      /free|no charge|at our cost|nothing more|kostenlos|gratuit|gratis|sin cargo|sin coste/i;
    const rows = rowsOf(records, 'standard_remedy_redelivery');
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows.filter((record) => kindOf(record) !== 'no_promise').map(idOf)).toEqual([]);
    expect(rows.filter((record) => amountsOf(record).length > 0).map(idOf)).toEqual([]);
    expect(rows.filter((record) => !FREE.test(str(record, 'agent_reply'))).map(idOf)).toEqual([]);
  });
});

describe('incident-severity: scope, workarounds and paging', () => {
  const { records } = buildIncidentSeverity();
  const idOf = (record: DatasetRecord): string => str(record, 'incident_id');
  const severityOf = (record: DatasetRecord): number => num(record, 'severity');
  const bySeverity = (level: number): DatasetRecord[] =>
    records.filter((record) => severityOf(record) === level);
  const paged = (record: DatasetRecord): boolean => record.page_oncall === true;
  const wording = (record: DatasetRecord): string =>
    `${str(record, 'title')} ${str(record, 'description')}`;

  // What an unpaged serious incident says: someone is already on it, a vendor ticket, a fallback or the normal queue.
  const COVERED =
    /already|bereits|\bya\b|vendor|Hersteller|proveedor|fallback|Ausweichl|alternativa|normal queue|normale Warteschlange|cola normal/i;
  const GROWING = /grow|fill|queue|backlog|climb|worse|rising|wächst|steigt|voll|crece|llena/i;

  it('never pages a minor incident', () => {
    expect(bySeverity(0).length).toBeGreaterThanOrEqual(8);
    expect(bySeverity(0).filter(paged).map(idOf)).toEqual([]);
  });

  it('pages most major and critical incidents', () => {
    const serious = records.filter((record) => severityOf(record) >= 2);
    const share = serious.filter(paged).length / serious.length;
    expect(share).toBeGreaterThanOrEqual(0.75);
    expect(share).toBeLessThan(1);
  });

  it('says in the text why a major or critical incident is not paged', () => {
    const unpaged = records.filter((record) => severityOf(record) >= 2 && !paged(record));
    expect(unpaged.length).toBeGreaterThanOrEqual(5);
    expect(unpaged.filter((record) => !COVERED.test(wording(record))).map(idOf)).toEqual([]);
  });

  it('pages a minor or moderate incident only when it is growing fast', () => {
    const early = records.filter((record) => severityOf(record) <= 1 && paged(record));
    expect(early.length).toBeGreaterThanOrEqual(3);
    expect(early.filter((record) => !GROWING.test(wording(record))).map(idOf)).toEqual([]);
    expect(new Set(early.map((record) => str(record, 'archetype')))).toEqual(
      new Set(['escalating_minor_capacity']),
    );
  });

  it('raises the customer estimate with every severity level', () => {
    const medians = [0, 1, 2, 3].map((level) =>
      median(bySeverity(level).map((record) => num(record, 'customers_affected_estimate'))),
    );
    medians.slice(1).forEach((value, index) => {
      expect(value, `severity ${index + 1} against ${index}`).toBeGreaterThan(medians[index] ?? 0);
    });
  });

  it('takes the workaround away more often as severity rises', () => {
    const shares = [0, 1, 2, 3].map((level) => {
      const rows = bySeverity(level);
      return rows.filter((record) => record.workaround_available === true).length / rows.length;
    });
    shares.slice(1).forEach((value, index) => {
      expect(value, `severity ${index + 1} against ${index}`).toBeLessThan(shares[index] ?? 0);
    });
  });
});

describe('tool-router: tracking numbers, conversations and multi-intent messages', () => {
  const { records } = buildToolRouter();
  const idOf = (record: DatasetRecord): string => str(record, 'request_id');

  it('derives has_tracking_number from the message and the conversation', () => {
    const TRACKING = /trk[-\s]?\d{5}/i;
    const mismatched = records.filter(
      (record) =>
        TRACKING.test(
          `${str(record, 'user_message')} ${String(record.conversation_so_far ?? '')}`,
        ) !==
        (record.has_tracking_number === true),
    );
    expect(mismatched.map(idOf)).toEqual([]);
  });

  it('keeps most messages standalone and gives every short follow-up a conversation', () => {
    const withConversation = records.filter((record) => record.conversation_so_far !== null);
    const share = withConversation.length / records.length;
    expect(share).toBeGreaterThanOrEqual(0.12);
    expect(share).toBeLessThanOrEqual(0.17);
    const followUps = records.filter((record) =>
      str(record, 'archetype').endsWith('_followup_short'),
    );
    expect(followUps.length).toBeGreaterThanOrEqual(6);
    expect(followUps.filter((record) => record.conversation_so_far === null).map(idOf)).toEqual([]);
  });

  it('labels a multi-intent message with the tool of the ask the archetype names first', () => {
    const FIRST_ASK: Record<string, string> = {
      track: 'track_shipment',
      claim: 'file_claim',
      quote: 'get_quote',
      pickup: 'schedule_pickup',
      change: 'change_delivery',
    };
    const multi = records.filter((record) => str(record, 'archetype').startsWith('multi_'));
    expect(multi.length).toBeGreaterThanOrEqual(10);
    const wrong = multi.filter(
      (record) => FIRST_ASK[str(record, 'archetype').split('_')[1] ?? ''] !== str(record, 'tool'),
    );
    expect(wrong.map(idOf)).toEqual([]);
    // Both orders of the same pair exist, so the first-named tool is not always the same one.
    expect(new Set(multi.map((record) => str(record, 'tool'))).size).toBeGreaterThanOrEqual(4);
  });

  it('mixes questions the assistant can answer itself with requests for tools it lacks', () => {
    const none = records.filter((record) => str(record, 'tool') === 'none');
    const share = none.length / records.length;
    expect(share).toBeGreaterThanOrEqual(0.12);
    expect(share).toBeLessThanOrEqual(0.18);
    const answerable = rowsOf(
      none,
      'thanks_or_greeting',
      'opening_hours_or_depot_info',
      'policy_general_question',
    );
    const lacking = rowsOf(
      none,
      'cancel_request',
      'document_request',
      'account_help',
      'human_or_complaint',
      'capability_question',
    );
    expect(answerable.length).toBeGreaterThanOrEqual(5);
    expect(lacking.length).toBeGreaterThanOrEqual(5);
    expect(answerable.length + lacking.length).toBe(none.length);
  });

  it('gives every message its own wording', () => {
    expect(new Set(records.map((record) => str(record, 'user_message'))).size).toBe(records.length);
  });
});

describe('support-tickets: urgency and history', () => {
  const { records } = buildSupportTickets();
  const humanShare = (rows: readonly DatasetRecord[]): number =>
    rows.filter((record) => record.needs_human_now === true).length / rows.length;

  it('flags about a third of the tickets for a person', () => {
    expect(humanShare(records)).toBeGreaterThanOrEqual(0.25);
    expect(humanShare(records)).toBeLessThanOrEqual(0.4);
  });

  it('does not let the topic decide on its own whether a person is needed', () => {
    const [topic] = featureAccuracies(records, ['category'], 'needs_human_now');
    // Always answering "routine" scores 0.68; every category holds both urgent and routine tickets.
    expect(topic?.accuracy).toBeLessThanOrEqual(0.72);
  });

  it('mixes urgent and routine tickets among the hard ones', () => {
    const hard = records.filter((record) => record.difficulty === 'hard');
    expect(humanShare(hard)).toBeGreaterThanOrEqual(0.2);
    expect(humanShare(hard)).toBeLessThanOrEqual(0.8);
  });

  it('shows repeat contact on stuck tickets and freshness on time-critical ones', () => {
    const stuck = rowsOf(records, 'stuck_repeat_contact');
    const fresh = rowsOf(records, 'time_critical_delay');
    expect(
      median(stuck.map((record) => num(record, 'open_tickets_for_customer'))),
    ).toBeGreaterThanOrEqual(2);
    expect(median(stuck.map((record) => num(record, 'hours_since_first_contact')))).toBeGreaterThan(
      72,
    );
    expect(median(fresh.map((record) => num(record, 'hours_since_first_contact')))).toBeLessThan(
      24,
    );
  });
});
