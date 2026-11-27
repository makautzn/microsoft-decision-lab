# Microsoft Decision Lab

A local website for exploring [Microsoft-Decision-1.1 in Microsoft Foundry](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-microsoft-decision). Decision-1.1 answers structured questions about a situation with calibrated probabilities instead of generated text. The lab lets you set up each part of that yourself and read the results: the three question types, state input including images, batch evaluation, thresholds, robustness checks, a gate-then-chat-model pipeline, cost and deployment.

The flagship track is fraud detection on logistics orders. A warm-up track covers general patterns such as ticket routing and incident severity. Everything that ships with the lab is synthetic.

Use it to present to a customer, or hands-on on your own machine against your own deployment. Nothing in it benchmarks the model. The figures the lab shows describe the synthetic data and your own deployment, and the few figures from Microsoft's published material appear only in text, attributed to it.

## Requirements

- Node.js 22 or later, with npm.
- A current browser.
- For **Live** mode, a Microsoft-Decision-1.1 deployment in Microsoft Foundry and permission to call it. **Recorded** mode needs no deployment, but it replays only answers that were saved earlier. See [Recorded mode](docs/recorded-mode.md).

## Quick start

```bash
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). `npm run dev` starts the lab server on port 8787 and the web app on port 5173, and reloads both when you change the code.

To run the built lab the way you would for a presentation:

```bash
npm run build
npm start
```

Then open [http://127.0.0.1:8787](http://127.0.0.1:8787). The server listens on 127.0.0.1 only, so other machines on your network cannot reach it. If port 8787 is taken, set `PORT`.

## Connect to your deployment

The server keeps the connection in memory. The browser stores none of it, and the server never sends the API key back to the browser. Choose whichever way suits you:

- **In the app.** Choose the connection status in the app bar to open the connection settings. Enter the endpoint and the deployment name, choose how to sign in, and run the connection test.
- **In a `.env` file.** Copy `.env.example` to `.env` and fill in what you need. Every setting is optional, and the file is not committed.
- **With environment variables**, for example in a shell or a build job.

| Setting                                         | What it is                                                                                                                                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `DECISION_ENDPOINT`                             | The resource endpoint, for example `https://<resource>.services.ai.azure.com`. A path is removed, because the lab adds the API path itself. |
| `DECISION_DEPLOYMENT`                           | The name of your deployment. The lab sends it in the request's `model` field.                                                               |
| `AZURE_TENANT_ID`                               | Optional. The tenant to sign in with, when your subscription is not in your default tenant.                                                 |
| `DECISION_API_KEY`                              | Optional. Leave it empty to sign in with Microsoft Entra ID (`az login`).                                                                   |
| `LAB_MODE`                                      | `live` or `recorded`: the mode the lab starts in.                                                                                           |
| `PORT`                                          | The port of the lab server. The default is 8787.                                                                                            |
| `LLM_ENDPOINT`, `LLM_DEPLOYMENT`, `LLM_API_KEY` | Optional. A chat model for the Hybrid and Pipeline tabs. The lab calls it only in Live mode.                                                |

`.env.example` explains these and the advanced settings. By default the lab calls only hosts that end in `.services.ai.azure.com`, `.cognitiveservices.azure.com` or `.openai.azure.com`; `ALLOWED_ENDPOINT_SUFFIXES` adds more.

For a chat deployment such as `gpt-6-luna`, set `LLM_DEPLOYMENT` to the deployment name and `LLM_ENDPOINT` to the full `https://<resource>.services.ai.azure.com/openai/v1/responses` URL to use the Responses API. A resource root continues to use Chat Completions. Restart the server after changing `.env`; the Hybrid tab can override the chat connection for the current session.

Calling the deployment needs the **Cognitive Services User** role, and creating one needs **Cognitive Services Contributor**. A resource that has local authentication switched off accepts Entra ID only, so there is no key to use. The Deploy tab walks through deployment, access and the first connection.

## Live and Recorded mode

The app bar has an **Answer source** control.

- **Live** calls your deployment. The lab shows the real latency and token counts.
- **Recorded** replays answers that were saved earlier, so a session works without a network or a deployment. Nothing is sent to Azure. A request that was never recorded is reported as a recording miss; the lab does not answer it with a guess.

Recordings come from a real deployment and are never invented. If `recordings/samples/` is empty, run `npm run record` once with a connection to save answers for the lab's own examples, or switch on **Record live calls** in the connection settings to save what you run yourself. [Recorded mode](docs/recorded-mode.md) explains how it works.

## The tabs

<!-- tabs:start -->

| Group   | Tab        | What it does                                                                                 |
| ------- | ---------- | -------------------------------------------------------------------------------------------- |
| Start   | Guide      | Guided exercises, a talk track and the responsible-use notes.                                |
| Try     | Scenarios  | Ready-made cases, starting with logistics fraud. One click loads a case into the Playground. |
| Try     | Playground | Write a state and questions, run them, and read the probabilities.                           |
| Measure | Evaluate   | Run a labelled dataset and measure precision, recall, calibration, latency and cost.         |
| Measure | Policy     | Turn scores into approve, review and hold decisions and see what each threshold costs.       |
| Measure | Robustness | Shuffle options, reword questions and inject noise to see how stable the answers are.        |
| Compose | Pipeline   | Chain Decision questions into a gate and see how long each stage takes.                      |
| Compose | Hybrid     | Compare Decision with a generative model, or use Decision to gate it.                        |
| Ship    | Deploy     | Deploy the model, assign access, connect this lab and fix common errors.                     |

<!-- tabs:end -->

The [lab guide](docs/lab-guide.md) takes you through them with exercises, and the [presenter guide](docs/presenter-guide.md) gives a running order for a live session.

## Commands

| Command                     | What it does                                                                              |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run dev`               | Starts the lab server on port 8787 and the web app on port 5173, with reload on change.   |
| `npm run dev:server`        | Starts only the lab server, restarting it when the code changes.                          |
| `npm run dev:web`           | Starts only the web app's dev server.                                                     |
| `npm run build`             | Builds the web app and the server into `dist/`.                                           |
| `npm run build:web`         | Builds only the web app.                                                                  |
| `npm run build:server`      | Builds only the server.                                                                   |
| `npm start`                 | Runs the built lab at `http://127.0.0.1:8787`.                                            |
| `npm run typecheck`         | Type-checks the server and the web app.                                                   |
| `npm run lint`              | Runs ESLint.                                                                              |
| `npm run format`            | Formats the code and documents with Prettier.                                             |
| `npm test`                  | Runs the unit and integration tests once.                                                 |
| `npm run test:watch`        | Runs the tests again whenever a file changes.                                             |
| `npm run test:e2e`          | Builds the web app and runs the browser tests against the real server and a mock service. |
| `npm run generate-datasets` | Regenerates the synthetic datasets in `datasets/`. The same seed gives the same files.    |
| `npm run docs`              | Regenerates the generated pages in `docs/` and the table of tabs in this README.          |
| `npm run docs:check`        | Fails when those pages are out of date, and writes nothing.                               |
| `npm run record`            | Saves answers from your deployment as recordings for Recorded mode.                       |
| `npm run smoke:live`        | Checks your deployment against what the lab assumes about the service.                    |
| `npm run mock`              | Starts a mock Decision service on port 8799, for the lab's own tests.                     |

## Record answers for Recorded mode

```bash
npm run record -- --dry-run
npm run record
```

The first command prints what would be sent and a rough cost at a list price, and sends nothing. The second saves answers to `recordings/samples/`, one file for each scenario, and can be run again to continue after an interruption. Options such as `--scenario`, `--limit` and `--examples-only` narrow it; `npm run record -- --help` lists them. The connection comes from the same settings as the lab (see above).

## Check a deployment against the lab's assumptions

```bash
npm run smoke:live
npm run smoke:live -- --limits
```

The Learn article does not spell out every detail of the service. The lab treats a few as assumptions, and this command sends about thirty small requests with invented orders to check them against your deployment. It writes a report that lists anything that differs, and the report never holds your endpoint, deployment name, tenant or key. [Contract notes](docs/contract-notes.md) says what is documented and what is assumed.

## Try the interface without a deployment

`npm run mock` starts a stand-in for the Decision service and prints the settings that point the lab at it. Its answers are pseudo-random numbers derived from the request, so they say nothing about the model, and you should not present them as the model's. It exists for the lab's own tests and for clicking through the interface.

## Tests

```bash
npm run typecheck
npm run lint
npm test
npx playwright install chromium
npm run test:e2e
```

The unit and integration tests need no network. The browser tests start the real server with a mock Decision service and a mock chat model, so they need no deployment either. Install the browser once with `npx playwright install chromium`.

## Documentation

- [Lab guide](docs/lab-guide.md): the exercises of the Guide tab, with links that open the lab.
- [Presenter guide](docs/presenter-guide.md): the talk track and running order for a live session.
- [About Microsoft-Decision-1.1](docs/about-decision.md): what the model is and is not, the request at a glance and responsible use.
- [Scenarios](docs/scenarios.md): every scenario, with its questions and how it is scored.
- [Datasets](docs/datasets.md): every dataset, with its columns, labels and limitations.
- [Troubleshooting](docs/troubleshooting.md): errors and what to do about them.
- [Recorded mode](docs/recorded-mode.md): saving and replaying answers.
- [Contract notes](docs/contract-notes.md): what the lab takes from Microsoft's documentation and what it assumes.
- [Architecture](docs/architecture.md): how the lab is built.

Pages other than the README, the recorded mode page, the contract notes and the architecture page are generated by `npm run docs` from the lab's own data, so they match what the app shows. Change the source, then run it again.

## Project layout

| Path          | What is in it                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `web/`        | The React app, built with Fluent UI. Each tab has a folder under `web/src/tabs/`.                                 |
| `server/`     | The local Express server: the proxy to the service, sessions, recordings and the chat model route.                |
| `shared/`     | Code used by the server, the app and the scripts: the request contract, metrics, cost, snippets and guidance.     |
| `scenarios/`  | The scenario library, one JSON file for each scenario.                                                            |
| `datasets/`   | The synthetic datasets, each as a `.jsonl` file with a `.manifest.json` that describes it.                        |
| `recordings/` | Saved answers for Recorded mode. `samples/` is for the lab's own examples; `user/` is yours and is not committed. |
| `scripts/`    | Command-line tools: the dataset generator, the recorder, the live check and the documentation generator.          |
| `tests/`      | Unit, integration and browser tests, and the mock Decision service.                                               |
| `docs/`       | The documentation.                                                                                                |
| `PRODUCT.md`  | Who the lab is for and what it must not do.                                                                       |
| `DESIGN.md`   | The visual system the app follows: colour, type, layout and the named rules. Read it before adding a tab.         |

## Responsible use

- All data in the lab is synthetic. It holds no real people, companies, addresses or payment details.
- The metrics describe the synthetic data and your own deployment. They are not evidence about the model on your production data. Measure that with your own labelled examples in the Evaluate tab.
- The datasets have more fraud than real life so that rare cases show up. The Policy tab re-weights to a realistic base rate.
- Decision returns probabilities, not explanations. For consequential decisions about people, keep meaningful human review. [About Microsoft-Decision-1.1](docs/about-decision.md) covers responsible use in more detail.
