/**
 * Service limits the lab warns about. They are soft: the service is the authority, and
 * `npm run smoke:live -- --limits` checks them against a deployment. The Learn article for this model names none of
 * them; docs/contract-notes.md says where each figure comes from.
 */
export const LIMITS = {
  /** From the Azure Databricks reference for the same kind of question (1 to 255 options). Not confirmed on Foundry. */
  choiceOptions: { min: 1, max: 255 },
  /** From the Azure Databricks reference (2 to 10 levels). Not confirmed on Foundry; the lab also accepts one level. */
  scoreLevels: { min: 1, max: 10 },
  /** From Microsoft's launch blog: both sides 280 to 1,568 px. */
  imageSidePx: { min: 280, max: 1568 },
  /** From Microsoft's launch blog: at most eight rendered occurrences per question. */
  imageOccurrencesPerQuestion: 8,
  /** The Foundry model catalog says "up to 8 images per API call". */
  imagesPerRequest: 8,
  /** Learn's example sends png; the launch blog adds jpeg. */
  imageFormats: ['png', 'jpeg'] as const,
} as const;

/** Lab-side guard rails (not service limits). */
export const LAB_LIMITS = {
  maxBodyBytes: 30 * 1024 * 1024,
  maxAssetsPerRequest: 16,
  maxDatasetRows: 20_000,
  maxQuestionsPerRequest: 64,
} as const;

export const ABSTENTION_PATTERN =
  /(?:can(?:no|'?)t|can not|unable to)[\s_-]*(?:tell|decide|determine|say)|unknown|unsure|uncertain|abstain|not[\s_-]*sure|insufficient[\s_-]*(?:info|evidence)/i;

export function isAbstentionOption(option: string): boolean {
  return ABSTENTION_PATTERN.test(option);
}
