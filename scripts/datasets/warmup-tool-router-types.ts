import type { Bank } from './warmup-common';

export const TOOLS = [
  'track_shipment',
  'get_quote',
  'schedule_pickup',
  'change_delivery',
  'file_claim',
  'none',
] as const;
export type Tool = (typeof TOOLS)[number];

/** What the earlier part of the conversation was about; it is summarised in conversation_so_far. */
export const CONVERSATION_KINDS = [
  'status_given',
  'quote_given',
  'claim_info',
  'faq_answered',
] as const;
export type ConversationKind = (typeof CONVERSATION_KINDS)[number];

export const ROUTER_ARCHETYPES = [
  'track_status_with_number',
  'track_eta_question',
  'track_no_number',
  'track_followup_short',
  'track_says_delivered',
  'track_proof_of_delivery',
  'multi_track_then_claim',
  'quote_basic_parcel',
  'quote_pallet_freight',
  'quote_international_express',
  'quote_compare_options',
  'quote_missing_details',
  'multi_quote_then_pickup',
  'pickup_book_simple',
  'pickup_recurring_business',
  'pickup_return_item',
  'pickup_followup_short',
  'multi_pickup_and_quote',
  'change_redirect_address',
  'change_reschedule_date',
  'change_delivery_instructions',
  'change_followup_short',
  'multi_change_and_track',
  'claim_damaged',
  'claim_lost',
  'claim_followup_short',
  'multi_claim_then_track',
  'thanks_or_greeting',
  'opening_hours_or_depot_info',
  'capability_question',
  'policy_general_question',
  'cancel_request',
  'document_request',
  'account_help',
  'human_or_complaint',
] as const;
export type RouterArchetype = (typeof ROUTER_ARCHETYPES)[number];

export interface RouterText {
  /** The customer's ask. A variant with a {ref} placeholder quotes a tracking number. */
  core: Bank;
  /** Replaces `core` on hard rows: the ask is indirect, mixes in another tool's vocabulary or can be read two ways. */
  hard?: Bank;
  /** Replaces `core` when an earlier conversation of that kind is shown. */
  after?: Partial<Record<ConversationKind, Bank>>;
  /** Replaces `core` for a customer who is not signed in. */
  signedOut?: Bank;
}
