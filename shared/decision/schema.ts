import { z } from 'zod';

export const QUESTION_TYPES = ['noul', 'choice', 'score'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

// The schema checks shape only. Blank text and empty collections are allowed here (editors hold drafts)
// and are reported, with a suggested fix, by `validateDecisionRequest`.
export const NoulQuestionSchema = z.strictObject({
  type: z.literal('noul'),
  instructions: z.string().optional(),
  criteria: z
    .strictObject({
      true: z.string().optional(),
      false: z.string().optional(),
    })
    .optional(),
});

export const ChoiceQuestionSchema = z.strictObject({
  type: z.literal('choice'),
  instructions: z.string().optional(),
  criteria: z.record(z.string(), z.string().nullable()),
});

export const ScoreQuestionSchema = z.strictObject({
  type: z.literal('score'),
  instructions: z.string().optional(),
  criteria: z.array(z.string()),
});

export const QuestionSchema = z.discriminatedUnion('type', [
  NoulQuestionSchema,
  ChoiceQuestionSchema,
  ScoreQuestionSchema,
]);

export const ImageAssetSchema = z.strictObject({
  type: z.literal('image'),
  format: z.enum(['png', 'jpeg']),
  data_base64: z.string(),
});

export const StateSchema = z.union([
  z.string(),
  z.array(z.unknown()),
  z.record(z.string(), z.unknown()),
]);

export const QuestionsSchema = z.record(z.string(), QuestionSchema);

/** The request the browser sends to the lab server. The server adds `model` (the deployment name). */
export const DecisionRequestSchema = z.object({
  state: StateSchema,
  questions: QuestionsSchema,
  assets: z.record(z.string(), ImageAssetSchema).optional(),
});

export type NoulQuestion = z.infer<typeof NoulQuestionSchema>;
export type ChoiceQuestion = z.infer<typeof ChoiceQuestionSchema>;
export type ScoreQuestion = z.infer<typeof ScoreQuestionSchema>;
export type Question = z.infer<typeof QuestionSchema>;
export type ImageAsset = z.infer<typeof ImageAssetSchema>;
export type DecisionState = z.infer<typeof StateSchema>;
export type DecisionRequest = z.infer<typeof DecisionRequestSchema>;

export function questionNames(request: Pick<DecisionRequest, 'questions'>): string[] {
  return Object.keys(request.questions);
}

export function emptyQuestion(type: QuestionType): Question {
  switch (type) {
    case 'noul':
      return { type: 'noul', instructions: '' };
    case 'choice':
      return { type: 'choice', instructions: '', criteria: { option_a: null, option_b: null } };
    case 'score':
      return { type: 'score', instructions: '', criteria: ['Low', 'Medium', 'High'] };
  }
}
