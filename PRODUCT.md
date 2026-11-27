# Product

<!-- impeccable:product-schema 1 -->

> Written without an interview: the question probe returned "user not available". Facts below come from the user's explicit brief and scoping answers earlier in the session. Items marked _(inferred)_ were not confirmed and should be corrected if wrong.

## Platform

web

## Users

- **Presenter-led:** a Microsoft seller, solution engineer or architect running the lab live in front of a logistics company's stakeholders (fraud and operations leads, data scientists, platform engineers, sponsors). The presenter needs a screen that reads from the back of a room, a reliable Recorded mode fallback and no accidental exposure of tenant, endpoint or deployment names.
- **Hands-on:** the customer's technical staff running the lab on their own machine against their own Foundry deployment, configuring each capability themselves.
- Both audiences are mixed in expertise. _(inferred)_ Expect fraud analysts who think in precision, recall and review capacity, and engineers who think in latency, throughput and cost.
- Customer context (from the user): a logistics company that "trialed its use in fraud detection for logistics orders".

## Product Purpose

An interactive, local-first lab that showcases Microsoft-Decision-1.1 in Microsoft Foundry, based on the Learn article "Deploy and use Microsoft-Decision-1.1 in Microsoft Foundry". Every capability can be configured interactively in a website running on the user's machine: connection and auth, the three question types, state input including images, batch evaluation, thresholds and policy, robustness, a gate-then-LLM pipeline, cost estimation, deployment help and troubleshooting.

Success means the audience understands how a calibrated, non-generative decision model differs from prompting a chat model, and leaves with their own measured evidence (metrics, costs, thresholds, failure modes) about whether it fits their fraud workflow.

## Positioning

Decision-1.1 answers structured questions about a state with calibrated probabilities instead of generating text. The lab makes that difference tangible: the same state can be scored (`noul`), classified (`choice`) or rated (`score`), and the audience can see the probabilities, the thresholds they choose and what those choices cost. A neighbouring chat-model demo could not truthfully show calibrated probabilities, expected cost of a policy or a measured review-capacity trade-off.

## Operating Context

- Runs locally: an Express proxy bound to 127.0.0.1 serves a React single-page app. Credentials stay in the proxy (Entra via `DefaultAzureCredential`, or an API key held in memory).
- Three modes: **Live** (real Foundry deployment), **Recorded** (replay of captured responses, so a demo survives poor Wi-Fi or a missing deployment) and a **mock** service used only for automated tests.
- Presenter mode enlarges type and hides endpoint, tenant and deployment details.
- The Learn article and the Foundry portal are the official references the lab links to.

## Capabilities and Constraints

- Question types: `noul` (probability of true), `choice` (one option with per-option probabilities), `score` (probability-weighted position on an ordered scale).
- Images are sent as base64 in `assets` and referenced as `image:<name>` (Learn shows PNG). Microsoft's launch blog adds JPEG, 280 to 1,568 px per side and at most 8 rendered occurrences per question; the model catalog card says up to 8 images per call.
- Auth: Entra token (scope `https://cognitiveservices.azure.com/.default`) or an `api-key` header. Deploying needs Cognitive Services Contributor; calling needs Cognitive Services User.
- Fraud is the flagship track (logistics orders, address changes, damage claims, invoice and bill-of-lading consistency, red-flag multi-label, injection robustness). A warm-up track covers generic patterns.
- All shipped data is synthetic. Prevalence is enriched in the datasets and the Policy tab re-weights to a realistic base rate.
- Vendor claims (for example benchmark scores and median latency) appear only in documentation with attribution, never as lab results.
- Learn's judge article says Decision-1.1 isn't supported as an evaluation judge (use Decision-1), while the launch blog says it is available as a judge; the lab follows the judge article and never presents 1.1 as a judge.
- Confirmed on a live deployment with `npm run smoke:live -- --limits`: the response field names, `instructions` as the question key, the error layouts, the image rules and the limits the lab uses. A configurable wire adapter (`DECISION_QUESTION_KEY`) still covers a deployment that differs. `docs/contract-notes.md` lists each assumption, the live findings and how to check them.
- Pricing figures in the cost estimator are editable defaults that must be verified before use.
- English UI only. _(inferred)_

## Brand Commitments

- Product is a Microsoft Foundry showcase, so the lab uses Fluent 2 components and Microsoft terminology (Foundry, deployment, Entra ID). _(inferred from the user's choice of Fluent UI)_
- Uses the name "Microsoft Decision Lab" for the app.
- No customer name appears in the app. _(inferred; the customer was described only as a logistics company)_

## Evidence on Hand

- Learn article and the Community Hub launch and architecture posts, used as references and not as lab results.
- Synthetic datasets generated by `scripts/generate-datasets.ts` (no real people, companies, brands, addresses or payment data).
- No real customer data, no customer-provided fraud labels, no customer testimonials. Future work must not fabricate any of these.
- No performance or accuracy claim about the customer's own fraud data exists; the lab's metrics describe synthetic data only.

## Product Principles

1. **Show the probability, not just the verdict.** Every answer surfaces its calibrated probabilities and what a threshold does with them.
2. **Evidence over assertion.** Results come from runs the audience can reproduce, with synthetic-data caveats and attributed vendor claims kept visibly separate.
3. **Decisions have costs.** Always connect scores to operational consequences: reviews, missed cases, false holds, latency and spend.
4. **Safe to demo.** Nothing leaks credentials or tenant details; Recorded mode is always one switch away; failures explain what to do next.
5. **Honest about limits.** Synthetic data, enriched prevalence and unverified contract details are labelled, not hidden.

## Accessibility & Inclusion

- Presenter-led use means legibility at distance and in bright rooms; light and dark themes are both required. _(inferred)_
- Target WCAG 2.2 AA for contrast, keyboard operation and visible focus. _(inferred)_
- Datasets must not contain protected attributes or proxies in the evidence the model sees; `region` and language are slice-only fields for fairness analysis.
