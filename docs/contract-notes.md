# Contract notes: what Microsoft documents and what the lab assumes

The lab sends requests to Microsoft-Decision-1.1 and reads what comes back. This page separates what Microsoft documents from what the lab assumes, so you know what to rely on, what to check against your own deployment and where to change the lab when the service differs.

The [Learn article](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-microsoft-decision) describes the request, the three question types and how to sign in. It does not print a literal response body, a list of limits or the layout of an error. The lab fills those gaps with assumptions taken from other Microsoft pages and from the shapes services commonly use. The service is the authority: when it behaves differently from this page, the service is right and the lab should change. Where the lab checks a request against a figure that Microsoft has published, it warns, and the service decides what it accepts. The lab's own guard rails are the exception, and [Limits, by figure](#limits-by-figure) lists them.

## Status

- The lab's requests, its reading of answers and its limit checks have been exercised against the lab's own mock server. That server was written from the same assumptions as the lab, so on its own it cannot show that they are right.
- **`npm run smoke:live -- --limits` has been run against a live Microsoft-Decision-1.1 deployment (Global Standard, November 2026).** The answer layout, the question field, the error layout, the criteria rules, the image rules and the limits below held. One rule did not: the service takes a reference to an image that is not attached. The lab still stops such a request, as its own guard rail. [What a live deployment showed](#what-a-live-deployment-showed) lists each finding. Run the check against your own deployment, because a service can change.
- The repository holds no recorded answers yet. `npm run record` creates them from a live deployment ([Recorded mode](recorded-mode.md)).

## Sources

The pages were read in November 2026. The date is the "last updated" date each page showed.

| Source                                                                                                                                                                             | What the lab takes from it                                                                                                                 | Updated       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------- |
| [Deploy and use Microsoft-Decision-1.1](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-microsoft-decision)                               | The request in outline, the three question types, the endpoint path, signing in, image assets, the error table and the best practices      | 9 Oct 2026    |
| [Microsoft's launch blog](https://techcommunity.microsoft.com/blog/azure-ai-foundry-blog/introducing-microsoft-decision-1-1-build-faster-more-efficient-ai-applications-w/4573877) | Microsoft's published benchmark claims, the image rules, the price per million input tokens and the role needed to call the model          | 18 Nov 2026   |
| [Microsoft's architecture blog](https://techcommunity.microsoft.com/blog/azure-ai-foundry-blog/designing-systems-with-microsoft-decision-1-1-in-microsoft-foundry/4570228)         | Microsoft's published latency claims: a 123 ms median task time, and about 370 ms of worst-case overhead for three gates                   | 18 Nov 2026   |
| [Model catalog card](https://ai.azure.com/catalog/models/Microsoft-Decision-1.1)                                                                                                   | The limits Microsoft publishes on the card: 32K tokens of context and 8 images per call                                                    | No date shown |
| [Quotas and limits](https://learn.microsoft.com/azure/foundry/foundry-models/quotas-limits)                                                                                        | The quota tiers in the Deploy tab                                                                                                          | 24 Nov 2026   |
| [Pricing](https://azure.microsoft.com/en-us/pricing/details/ai-foundry-models/microsoft/)                                                                                          | Nothing. The lab does not read it. It is where to confirm prices                                                                           | No date shown |
| [Configure Microsoft Entra ID](https://learn.microsoft.com/azure/foundry/foundry-models/how-to/configure-entra-id)                                                                 | The Cognitive Services User role at the Foundry resource, which can take up to 5 minutes to apply                                          | 24 Nov 2026   |
| [Deployment types](https://learn.microsoft.com/azure/foundry/foundry-models/concepts/deployment-types)                                                                             | Global Standard and Data Zone Standard                                                                                                     | 12 Aug 2026   |
| [Evaluation judge](https://learn.microsoft.com/azure/foundry/observability/how-to/decision-model-judge)                                                                            | Whether the model can act as an evaluation judge                                                                                           | 17 Nov 2026   |
| [Azure Databricks `ai_decide`](https://learn.microsoft.com/azure/databricks/sql/language-manual/functions/ai_decide)                                                               | A different Microsoft product, in Beta, with a similar contract: the layout of an answer and the figures of 255 options and 2 to 10 levels | 5 Nov 2026    |

## What the Learn article documents

The lab relies on these without assumptions.

| Topic            | What the article says                                                                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Purpose          | The model suits classification, routing, ranking, grading and binary decisions. It "doesn't generate a free-form response or written rationale" and "returns a typed, numerical decision".             |
| Request          | A state and one or more typed questions. The state can be text or JSON and can reference uploaded images supplied in `assets`.                                                                         |
| Question types   | `noul`: a probability from 0 through 1. `choice`: one selected option and the probability for each option. `score`: a value on an ordered scale and the probability for each level.                    |
| Criteria         | Optional on `noul`, with descriptions for `true` and `false`. On `choice`, an object of option descriptions. On `score`, an array of level descriptions from lowest to highest.                        |
| Scores           | The returned score is the probability-weighted average of the level indexes. Use it for relative ordering and thresholds, not as an absolute, calibrated rating.                                       |
| Choices          | A low top probability is a signal to escalate.                                                                                                                                                         |
| Endpoint         | `<resource-endpoint>/providers/microsoft/v1/systemone`. The request's `model` is the deployment name; the response's `model` is the underlying model.                                                  |
| Signing in       | Microsoft Entra ID (recommended) or an API key in the `api-key` header.                                                                                                                                |
| Images           | Entries in `assets` with `type: "image"`, `format: "png"` and `data_base64`, referenced as `image:<name>` in the state, in a question's `instructions` or in a `choice` question's `criteria`.         |
| Deployment types | `GlobalStandard` or `DataZoneStandard`.                                                                                                                                                                |
| Errors           | A table of the status codes 400, 401, 403, 404, 422 and 429 with their usual causes.                                                                                                                   |
| Responsible use  | Known limitations (fairness, sensitivity to wording, reliability, harmful content) and best practices (validate on representative data, set thresholds by the cost of each kind of mistake, and more). |

What the article does not show: a literal response body, so the names of the probability and usage fields; any numeric limit, such as the context length, the number of options or levels, or the size and number of images; what an error body looks like.

## What the lab assumes

### 1. The layout of an answer

The article says that the response has an `answers` object keyed by the question names, the model name and token usage. The lab reads these fields.

| Part         | Fields the lab reads                                                                                                            | Notes                                                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every answer | `type`: `noul`, `choice` or `score`                                                                                             | Without `type`, the lab infers it from the fields: `choice`, `score`, or `noul` or `probability`.                                                                     |
| `noul`       | `noul` (or `probability`): a number from 0 to 1                                                                                 | A value outside 0 to 1 is an error, with the hint that the service may be returning percentages.                                                                      |
| `choice`     | `choice`: the selected option. `probabilities`: option to probability. Optional `confidence`                                    | Without `confidence`, the lab uses the probability of the selected option.                                                                                            |
| `score`      | `score`: a number. `probabilities`: level index to probability, where 0 is the lowest level. Optional `legend` and `confidence` | The legend maps a level index to its label.                                                                                                                           |
| Token usage  | `usage.input_tokens`, `usage.output_tokens` and `usage.total_tokens`                                                            | The lab also reads `prompt_tokens`, `completion_tokens` and camel-case spellings. Missing output tokens count as 0, and a missing total is the input plus the output. |
| Model        | `model`, a string                                                                                                               | Read when present.                                                                                                                                                    |

Where this comes from: the Learn quickstart reads `answers.<name>` with `type == "choice"` and `choice`, and its image example reads `answers.damaged.noul`. The rest follows the answer layout in Microsoft's Azure Databricks `ai_decide` reference, which describes a different product.

**Check:** the Playground shows the raw response under the answer, and its notes about the run list what the lab could not read. The check "Yes/no, choice and score in one request" in `npm run smoke:live` reads the raw layout of all three types.

**If it differs:** the lab shows an answer it cannot read as an error with the reason, and lists smaller differences as notes. Change `shared/decision/parse.ts`, the one place that turns a response into an answer.

### 2. Which field holds the question text

Every question example in the Learn article puts the question text in `instructions`, so the lab does too. The setting `DECISION_QUESTION_KEY` can be `instructions` or `question`.

**Check:** the Question field check sends a question and its opposite under each name and compares the answers. If they differ by more than the usual variation between identical requests, the service read that name.

**If it differs:** set `DECISION_QUESTION_KEY` in `.env` and restart the lab.

### 3. The layout of an error

The Learn article lists the status codes with their usual causes and does not show a body. The lab reads the shapes that services commonly use: `error.message`, a plain `error` string, `message`, a `detail` string, a `detail` list of the kind FastAPI sends, and an `error.details` list with `message`, `target` and `code`. A body that is not JSON is shown as text. For 400 and 422 it turns a list into per-field problems. It cuts the service's text to 1,000 characters, reads `Retry-After` and the request id (`x-request-id`, `apim-request-id`, `x-ms-request-id`, `request-id` or `x-ms-client-request-id`), and adds its own advice for each status code ([Troubleshooting](troubleshooting.md)). If the body has none of these shapes, the lab shows the status code and its advice without the service's text.

**Check:** the Error answers check sends four requests that must fail: an unknown deployment, no questions, no state and a wrong key.

**If it differs:** change `extractUpstreamMessage` in `shared/errors.ts`, and the advice in `shared/troubleshooting.ts`.

### 4. How an image is referenced

The Learn article references an uploaded image as `image:<name>` in the state, in a question's `instructions` or in a `choice` question's `criteria`. Microsoft's launch blog says to use the asset's exact key, to declare only the assets that a request references, and that references belong in string values, not in object keys. The two pages are worded differently and may describe the same thing.

The lab follows the Learn spelling, `image:<name>`, and the launch blog on the rest:

- It sends only the assets that the request references. It removes the others before sending and says so.
- It counts a reference in any string value, at any depth of a JSON state. It does not count a reference in an object key. It warns, and an image that is named only that way is removed as unreferenced.
- It stops a request that references an image that is not attached. That is the lab's own guard rail, not a rule of the service: a live deployment accepted such a request and read the reference as plain text, so the answer was made without the picture.
- The Images check sends the same image as `image:photo` and, as a diagnostic, as `[photo]`, and reports whether the service read the second spelling as a reference. A live deployment did, but the lab still writes `image:<name>`, the spelling the Learn article documents. No check probes references in object keys.

**If it differs:** change `imageBudget` in `shared/decision/assets.ts` and `LIMITS.imageOccurrencesPerQuestion` in `shared/decision/limits.ts`, then run the check again.

## Limits, by figure

The Learn article gives no numeric limit. These are the figures the lab uses and where each comes from.

| Figure                         | Value                                                                                                                  | Where it comes from                                                                               | What the lab does with it                                                                                                                                                                                                                           |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Context length                 | Up to 32K tokens                                                                                                       | Microsoft's published model catalog card                                                          | Nothing. The lab does not check the length of a request. The Cost estimator counts a token as four characters and does not count images.                                                                                                            |
| Images per request             | Up to 8                                                                                                                | Microsoft's published model catalog card                                                          | Warns when more than eight attached images are referenced.                                                                                                                                                                                          |
| Image references per question  | Eight rendered occurrences, and a reference in the question text can render twice                                      | Microsoft's published launch blog                                                                 | Counts a reference in the state once and a reference in the question text twice. Warns above eight.                                                                                                                                                 |
| Image size                     | 280 to 1,568 px on each side                                                                                           | Microsoft's published launch blog                                                                 | Warns outside that range, or when the size cannot be read.                                                                                                                                                                                          |
| Image format                   | PNG or JPEG bytes as base64, with no URLs and no data URIs                                                             | Microsoft's published launch blog. The Learn article shows PNG                                    | Reports an error for another format, or for a format that does not match the bytes.                                                                                                                                                                 |
| Options in a `choice` question | Up to 255                                                                                                              | Microsoft's Azure Databricks `ai_decide` reference, a different product. Not in the Learn article | Warns above 255. Notes a single option.                                                                                                                                                                                                             |
| Levels in a `score` question   | 2 to 10                                                                                                                | Microsoft's Azure Databricks `ai_decide` reference, a different product. Not in the Learn article | Warns above 10. Accepts a single level with a note. No levels, or an empty level, is an error.                                                                                                                                                      |
| The lab's own guard rails      | 64 questions per request, 30 MiB per request, 16 attached images, 20,000 dataset rows, every referenced image attached | The lab. These are not Microsoft figures                                                          | Refuses a request with more than 64 questions or more than 30 MiB. Does not let you attach a 17th image and warns if a request has one. Does not load a dataset above 20,000 rows. Refuses a request that references an image that is not attached. |

The context length deserves a second look. A public question-and-answer thread about the earlier Microsoft-Decision-1 reported a 422 for a very long input even though the reported token count was below the published context length. A live deployment of Microsoft-Decision-1.1 showed a likely reason: it also measures a request by its characters, at about four to a token. See [What a live deployment showed](#what-a-live-deployment-showed). `npm run smoke:live -- --limits` probes it against your deployment.

## What a live deployment showed

`npm run smoke:live -- --limits` was run twice against a Global Standard deployment of Microsoft-Decision-1.1 in November 2026. These are its findings. They describe that deployment at that time, so check your own before you quote them to a customer.

| Topic                         | What the deployment did                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Answer layout                 | The response held `model`, `answers` and `usage`. A `noul` answer had `type` and `noul`. A `choice` answer had `type`, `choice`, `confidence` and `probabilities`. A `score` answer had `type`, `score`, `confidence`, `legend` and `probabilities`. `model` named the underlying model, `microsoft-decision-1.1`, not the deployment.                                                                                                                                                                                                                |
| Token usage                   | `usage` held `input_tokens` and `output_tokens`, and no `total_tokens`. The lab adds the two up.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Question field                | The service read `instructions`: the answer followed the question when it was reversed. It accepted `question` too, but the answer did not change.                                                                                                                                                                                                                                                                                                                                                                                                    |
| Repeatability and latency     | The same request sent five times gave the same answer each time. The median time was 116 ms, 155 ms and 174 ms in three runs, from 107 to 707 ms, measured from the client and including the network.                                                                                                                                                                                                                                                                                                                                                 |
| Criteria                      | Descriptions on a yes/no question were accepted. A choice question without options and a score question without levels were refused with 422 and "Field required".                                                                                                                                                                                                                                                                                                                                                                                    |
| Errors                        | An unknown deployment gave 404 and a wrong key 401, each with an Azure-style `error` object. A request without questions or without a state gave 422 with a FastAPI-style `detail` list. Image problems gave 400 `invalid_image`, and an image that is too large 413 `image_too_large`. Every error carried a request id header.                                                                                                                                                                                                                      |
| Image references              | `image:<name>` worked in the question text and in a state value, and `[name]` was read as a reference too. An attached image that nothing references was refused with 400. A reference to an image that is not attached was accepted and added no image tokens, so the service read it as plain text. The lab stops that request before sending.                                                                                                                                                                                                      |
| Image size                    | 200 px was refused with 400, 280 px and 1,568 px were accepted, and 1,600 px was refused with 413. That matches Microsoft's published range.                                                                                                                                                                                                                                                                                                                                                                                                          |
| Image references per question | Eight references in the state were accepted and nine refused. Four in the question text were accepted and five refused, which matches the lab counting a reference in the question text twice.                                                                                                                                                                                                                                                                                                                                                        |
| Image tokens                  | An image of 320 px and one at the largest published size each added about 260 input tokens. The Cost estimator does not count them.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Context length                | A state that the service counted at 28,114 input tokens was accepted. A larger one, about 40,000 tokens at the same rate, was refused with 422: "request is about 71021 tokens; the limit for the state plus all questions is 64000". That count is about one token for every four characters, not the tokens the service reports in `usage`. So the service refuses more than about 256,000 characters of state and questions, whatever `usage` would say. Whether it also refuses above Microsoft's published 32K tokens in `usage` was not tested. |
| Questions per request         | 64 questions, the lab's maximum, were accepted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Options and levels            | A choice question took 255 options and refused 256. A score question took 10 levels and refused 11. Both refusals were 422. That matches the limits Microsoft publishes for Azure Databricks `ai_decide`.                                                                                                                                                                                                                                                                                                                                             |

## Where Microsoft's pages differ

- **The judge.** Microsoft's launch blog says Microsoft-Decision-1.1 is also available as a judge in Foundry Evaluations. Microsoft's [evaluation judge article](https://learn.microsoft.com/azure/foundry/observability/how-to/decision-model-judge) says it is not supported as an evaluation judge and to use Microsoft-Decision-1 instead. The lab does not use the model as a judge. Confirm the current state before you tell a customer either way.
- **Image references.** The two pages word the reference differently. See [How an image is referenced](#4-how-an-image-is-referenced).
- **The timeout.** The Python client in the Learn quickstart waits 60 seconds. The one in Microsoft's launch blog waits 120. The lab waits up to 60 seconds for each attempt. `UPSTREAM_TIMEOUT_MS` changes that.

## Pricing and quota

- The Cost estimator's prices are editable. The defaults are the prices per million input tokens that Microsoft's launch blog lists: $0.042 for Global Standard, $0.046 for the US Data Zone, and $0.050 for the EU and APAC Data Zones. The blog lists no price for output tokens, so the estimator uses 0 for output. It does not count image tokens. Confirm current prices on the [pricing page](https://azure.microsoft.com/en-us/pricing/details/ai-foundry-models/microsoft/).
- The Deploy tab shows the quota tiers, T1 to T6, as Microsoft's [quotas page](https://learn.microsoft.com/azure/foundry/foundry-models/quotas-limits) listed them when the lab was written. Limits change, so check the page before you size a deployment.

## Check your deployment

You need a deployment of Microsoft-Decision-1.1 and a way to sign in: `az login` for Microsoft Entra ID, or an API key. Set `DECISION_ENDPOINT` and `DECISION_DEPLOYMENT`, and `DECISION_API_KEY` if you use a key, in `.env` or in your terminal. If your subscription is in another tenant, also set `AZURE_TENANT_ID` and sign in with `az login --tenant <tenant-id>`. The [README](../README.md#connect-to-your-deployment) lists every setting.

```
npm run smoke:live
npm run smoke:live -- --limits
npm run smoke:live -- --report <path>
```

The check sends about thirty small requests one after another, and about forty with `--limits`, which adds a few larger ones. The requests hold invented orders and cost very little. Each check prints a tag:

- `[ok]`: the service behaved as the lab assumes.
- `[differs]`: the service answered, but not the way the lab assumes.
- `[failed]`: no usable answer came back.
- `[skipped]`: the check did not run, and says why.

At the end, `Result:` counts the tags, then either "What to do next" lists what to change or "Nothing to change" says the assumptions held. Exit code 0 means the basic request works, and findings that differ do not change it. Exit code 1 means the basic request failed or you stopped the run with Ctrl+C, and 2 means an unknown option or no connection settings. Pressing Ctrl+C a second time exits at once with 130.

The report is written to `recordings/user/live-smoke.json` unless you pass `--report`. It holds the kind of host, how you signed in and what each check found. It never holds the endpoint, the deployment name, a tenant or a key. The folder is ignored by git.

| Check                                     | What it looks at                                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Basic request                             | The same yes/no question five times: whether the call works, whether the answer can be read and how much it varies. |
| Question field                            | Which of `instructions` and `question` the service reads.                                                           |
| Yes/no, choice and score in one request   | The raw layout of the three answer types. If the service refuses the mix, the check asks each type alone.           |
| Criteria rules                            | Yes/no criteria are accepted, and a choice without options and a score without levels are rejected.                 |
| Error answers                             | Four requests that must fail, and whether the lab can read each error.                                              |
| Images                                    | References, sizes, the number of images and references in the question text, at the edges of the published range.   |
| Context length (`--limits`)               | A long text, calibrated with the service's own token count, near and above the published context length.            |
| Questions per request (`--limits`)        | The lab's 64 questions, then fewer if the service refuses.                                                          |
| Options in a choice question (`--limits`) | The published maximum and one above it, then fewer if the service refuses.                                          |
| Levels in a score question (`--limits`)   | The published maximum and one above it, then fewer if the service refuses.                                          |

After a finding, change the setting that the advice names:

- The question field: `DECISION_QUESTION_KEY` in `.env`, then restart the lab.
- The limits: `LIMITS.choiceOptions.max`, `LIMITS.scoreLevels.max` and `LAB_LIMITS.maxQuestionsPerRequest` in `shared/decision/limits.ts`.
- The way images are counted: `imageBudget` in `shared/decision/assets.ts`.
- The way answers are read: `shared/decision/parse.ts`. The way errors are read: `shared/errors.ts`.

To check one thing by hand, use the Playground. It shows the request as JSON before you send it and the raw response under the answer.

## How the lab reads responses

The lab reads an answer tolerantly, so a small difference in a field name does not stop the whole result.

- **An error, shown with the reason:** the body is not a JSON object, or has no `answers` object or an empty one; an answer is not an object, or has a type that is unknown and cannot be inferred from its fields; a `noul` answer has no number from 0 to 1; a `choice` answer has no `choice` string; a `score` answer has no number.
- **A note about the run:** a `choice` answer without per-option probabilities, or without one for the selected option, or with probabilities that do not add up to 1 within 0.02; a score outside the range of its levels; a probability that is not a number; a probability key that is not a level index; no token usage or no input token count.
- **A note from comparing with the request:** a question without an answer, an answer for a question that was not asked, an answer of the wrong type, a selected option that was not among the options sent, or a score outside the levels sent.

[Recorded mode](recorded-mode.md) replays exactly what the service sent and reads it with the same code, so a wrong assumption about the layout shows up in recordings the same way. The lab does not save an answer it could not read. [About the model](about-decision.md) explains what the model is for, and the [architecture notes](architecture.md) explain how the lab calls the service.
