# Architecture

The lab runs on your machine. A browser app talks to a small local server, and the server talks to your Decision deployment. This page names the parts, follows one request through them, and gives the reasons behind the main choices.

## The parts

```text
Browser app  ------>  Local server  ------>  Your Decision deployment
web/                  server/                Microsoft Foundry
React, Fluent UI      127.0.0.1 only         Entra ID or API key
                      recordings on disk
```

- **The browser app** is in `web/`. It is a React 19 single-page app built with Vite and Fluent UI 9. It holds the screens and the logic for editing questions, running evaluations and drawing results.
- **The local server** is in `server/`. It is an Express 5 app that listens on `127.0.0.1` only. It keeps the connection, signs in to your deployment, retries and limits calls, reads and writes recordings, and serves the built web app.
- **The shared contract** is in `shared/`. It is plain TypeScript that the browser, the server, the scripts and the tests all import. It defines the question types, the request and response shapes, validation, the wire format, the metrics, the cost estimate, the code snippets and the error codes, so that every part agrees.
- **Content** is in `scenarios/` and `datasets/`. A scenario is a JSON file. A dataset is a JSONL file with a manifest next to it. The [scenario](scenarios.md) and [dataset](datasets.md) pages list them.
- **Scripts** are in `scripts/`. They generate the datasets, record answers, check a live deployment, build the documentation and bundle the server.

## Why there is a server

- The browser never holds your API key or token. The server asks for a Microsoft Entra ID token with `DefaultAzureCredential`, which uses your `az login`, or it adds the `api-key` header from memory. It gives each command-line sign-in tool 15 seconds, so a tool that waits for a browser sign-in cannot hold up the lab.
- Retries, timeouts and the limit on parallel calls belong in one place that every tab shares.
- Recorded mode needs somewhere to keep recordings and look them up. The server reads and writes them as files.
- The page's content security policy lets it connect to its own origin only, which stops scripts in the page from sending data to other sites.

## One request, end to end

1. A tab builds a request: the state as text or JSON, the questions and any images. The shared validation code shows problems next to the editor, and the service stays the authority on what it accepts.
2. `web/src/api/client.ts` posts the request to `/api/decide` with the session token.
3. The server checks the shape of the request, which may hold up to 64 questions, and hashes it.
4. In Recorded mode the server looks the hash up in the recordings and answers from there. It never calls Azure. [Recorded mode](recorded-mode.md) explains the matching.
5. In Live mode the server resolves the connection, adds the bearer token or the `api-key` header, builds the wire body with `toWireBody` and waits for a free slot. The limit is `MAX_CONCURRENCY`, 4 by default.
6. The server calls the deployment. Each attempt has its own time limit, `UPSTREAM_TIMEOUT_MS`, 60 seconds by default, and a request gets up to four attempts. It retries network errors, timeouts and the statuses 408, 429, 502, 503 and 504, with exponential backoff and jitter. It waits at least as long as `Retry-After` asks, up to 30 seconds. It does not retry a 500, because that can be a plain rejection of the request.
7. The server parses the response and compares the answers with the questions. An answer that is missing or that nobody asked for becomes a warning. If **Record live calls** is on, it saves the answer.
8. The browser shows the answers, the timing, the raw JSON and the code that would send the same request.

If the browser closes the connection before the answer arrives, the server stops the call to the service instead of finishing it for nobody.

## The server

| Route                                                     | What it does                                                               |
| --------------------------------------------------------- | -------------------------------------------------------------------------- |
| `GET /api/health`                                         | Says the server is up.                                                     |
| `GET /api/session`                                        | Returns the session token, the mode, the connection status and the limits. |
| `PUT /api/mode`                                           | Switches between Live and Recorded.                                        |
| `POST /api/recording`, `DELETE /api/recording`            | Turns recording on or off, and clears your recordings.                     |
| `PUT /api/connection`, `DELETE /api/connection`           | Sets or clears the connection to the Decision deployment.                  |
| `POST /api/connection/test`                               | Sends a small request to check the connection.                             |
| `POST /api/decide`                                        | Sends one request to the service, or replays it in Recorded mode.          |
| `GET /api/content/scenarios`, `GET /api/content/datasets` | List the scenarios and datasets. `/api/content/datasets/<id>` returns one. |
| `GET`, `PUT` and `DELETE /api/llm/connection`             | Read, set and clear the optional chat model for the Hybrid tab.            |
| `POST /api/llm/connection/test`                           | Sends a small prompt to check the chat model.                              |
| `POST /api/llm/respond`                                   | Sends one prompt to the chat model.                                        |

Every request passes these checks, in this order:

- **Host and origin.** The server accepts the hosts `localhost`, `127.0.0.1` and `[::1]` and rejects requests from other origins. It sends no CORS headers and answers preflight requests with 404, so other web pages cannot call it.
- **Session token.** Every `/api` route except `/api/health` and `/api/session` needs the `X-Lab-Token` header. The token is made when the server starts. The browser reads it from `/api/session` and fetches a new one if the server was restarted.
- **Body size.** A request body can be up to 30 MiB, which leaves room for images.
- **Errors.** An error response never carries a stack trace. The server removes the key and token from every message it logs or returns.

Responses carry `nosniff`, `no-referrer`, `X-Frame-Options: DENY` and `Cross-Origin-Resource-Policy: same-origin`, and API responses carry `Cache-Control: no-store`.

The server keeps the connection in memory only. A restart forgets it, apart from what you set in the environment or in `.env`. The status the browser reads says only that a key is set.

## The web app

- **Tabs.** Nine tabs in five groups are listed in `web/src/nav.ts`. Each tab loads on first visit through `web/src/tabs/registry.ts`, so opening the lab does not pay for the tabs you never use. Deep links use the hash, for example `#/playground?scenario=f1-order-risk-at-booking`.
- **Logic apart from screens.** Each tab keeps its plans, view models and text in plain modules next to the React components. The tests run those modules in Node, and the scripts import some of them, so the recorder builds the same requests the tabs send.
- **Batch work.** Evaluate, Robustness, Pipeline and Hybrid all run their calls through `web/src/lib/pool.ts`. It caps how many calls run at once, can cap how many start per minute, and stops cleanly: a call that has started always finishes.
- **Charts.** The gauges, bars, rails, confusion matrix and x/y charts in `web/src/ui/viz/` are SVG written for the lab. There is no charting library.
- **What the browser stores.** Only preferences and the state of your work, in these `localStorage` keys: `decision-lab.prefs.v1`, `decision-lab.pricing.v1`, `decision-lab.guide.v1`, `decision-lab.hybrid.v1`, `decision-lab.pipeline.v1` and `decision-lab.robustness.v1`. No key, token or endpoint is stored there.

## The shared contract

`shared/` has no dependency on the browser or on Node, apart from `zod`.

- `shared/decision/` holds the question and request types, validation and its soft warnings, the tolerant response parser and the wire format. `limits.ts` has the one list of the service limits the lab warns about, and the lab's own guard rails. The [contract notes](contract-notes.md) say where each figure comes from.
- `shared/metrics/` holds the accuracy, calibration, threshold and cost-of-error maths. `shared/snippets/` writes the code samples. `shared/cost.ts` estimates cost from the token count and a price you can edit.
- `shared/api.ts` lists the routes and their payloads, and `shared/errors.ts` lists the error codes.
- `shared/scenario.ts` and `shared/dataset.ts` describe the content files, so the server, the scripts and the tests read them the same way.
- `shared/troubleshooting.ts` holds the entries of the Deploy tab's troubleshooting list, and the same entries feed [Troubleshooting](troubleshooting.md).

## Content and scripts

- The server loads the scenarios and datasets with `createContentLoader`. A file with a problem produces a warning instead of stopping the server, and `npm run docs` refuses to run while any warning remains.
- The datasets are synthetic. `npm run generate-datasets` makes them from fixed seeds, so the same command makes the same files. No customer data is in the repository.
- `npm run record` and `npm run smoke:live` use the server's own configuration, sign-in and client code. The recorder builds the same requests the tabs send and writes the files the lab reads.
- `npm run build` bundles `web/` with Vite into `dist/web` and the server and the shared code with esbuild into `dist/server`. The dependencies stay in `node_modules`.

## Tests

- **Unit tests** run with Vitest in Node. They are in `tests/shared`, `tests/server`, `tests/scripts`, `tests/datasets`, `tests/images` and `tests/web`. The web tests cover the logic modules and render a few components to static markup. They do not run a browser.
- **The mock Decision service** in `tests/mock/` follows the request and response shapes the lab expects and rejects malformed questions with errors, so the lab's error handling can be tested. Its answers are pseudo-random numbers derived from the request, so they say nothing about the model. `npm run mock` starts it, and the end-to-end tests use it.
- **End-to-end tests** in `tests/e2e/` use Playwright. They start the built app, the mock service and a mock chat model on ports 8791 to 8793, and click through the tabs.
- **The live check** `npm run smoke:live` is the only code that talks to a real deployment. It is not part of `npm test`.

## Choices and trade-offs

- **One contract, one list of limits.** The editors, the validators, the recorder and the code snippets all read the limits from `shared/decision/limits.ts`. The published limits only warn. The lab does not refuse a request that the service might accept.
- **A tolerant parser.** The parser accepts `noul` and `probability` as names for a probability answer and infers a question's type when the response leaves it out. The service is the authority, and the lab shows what came back.
- **Hash-keyed recordings.** Matching by a hash of the request means a recording can never answer a different question. It also means that an edit with no recording stops with a clear message, instead of showing an answer that does not belong to it.
- **Synthetic, seeded data.** Everyone who runs `npm run generate-datasets` gets the same rows, so results can be compared between runs and between machines.
- **A local server instead of a hosted one.** Nothing about your deployment or your data leaves your machine, except the calls you make to your own deployment and, if you set one, to your own chat model.
