# Recorded mode

Recorded mode answers from saved answers instead of calling your deployment. Use it to present without a network, to rehearse, or to click through the lab when you have no deployment to hand. This page explains what is saved, how the lab finds an answer again and what to do when it cannot.

Recorded mode never invents an answer. A recording is the answer your own deployment gave to one exact request, captured while the lab was in Live mode. It shows what the deployment returned at that time, not what it returns now.

## Switch modes

- **Answer source** in the app bar switches between **Live** and **Recorded**. Live calls your deployment. Recorded replays saved answers and sends nothing to Azure.
- To start in Recorded mode, set `LAB_MODE=recorded`. The [README](../README.md#connect-to-your-deployment) lists the other settings.
- The connection status in the app bar opens the connection settings. Its **Recordings** section has the **Record live calls** switch, shows how many recordings are your own and how many ship with the lab, and has the **Clear my recordings** button.

## Two sets of recordings

- **The lab's own** are in `recordings/samples/`. `npm run record` writes them, and the lab only reads them. The repository holds none until someone with a deployment runs that command, because the lab does not invent answers. Until then the connection settings say that the lab's own examples are not saved yet.
- **Yours** are in `recordings/user/recordings.jsonl`. The lab adds to this file while **Record live calls** is on. The folder is listed in `.gitignore`, so it stays on your machine. **Clear my recordings** deletes the file and leaves the lab's own recordings alone.

When both sets hold an answer for the same request, yours is used. Within one file, the later line wins. The lab reads the files again whenever they change, so answers that `npm run record` saves appear without restarting the lab.

## Record from the lab

1. Switch to Live and run the connection test.
2. Turn on **Record live calls**. It is off each time the lab starts.
3. Run what you want to replay later: send a request in the Playground, run an evaluation, run the robustness tests or run orders through the Pipeline tab.
4. Switch to Recorded and run the same thing again. Each answer now comes from a recording.

The lab saves only answers it could read. A failed call is not saved, and an answer that is the same as the recording already there is not saved again. If the file cannot be written, the result carries a warning and the call still succeeds.

## How a request finds its recording

The lab turns the request into a canonical form, hashes it with SHA-256, and uses the hash as the key. The hash covers the state, each question's type, criteria and instructions, and the images the questions refer to.

- The order of the questions and the order of the images do not matter. The lab sorts them by name.
- Everything else does, to the character: the state, the wording of a question, the order of the options and the order of the levels. They change what the model sees, so they change the key.
- The name of the deployment and the name of the field that carries the question text are left out, so recordings keep working when you connect a different deployment.
- Images that no question refers to are left out, because the lab does not send them either.

Changing one word of a question therefore makes a different request with no recording. That is why Recorded mode only replays what was captured, and why edits need Live mode.

## When there is no recording

- The lab answers with the error `recording_miss` and says that any edit needs Live mode. In Live mode, turn on **Record live calls** to capture the new answer for next time.
- In the Evaluate tab, a row without a recording counts as a miss and the run carries on with the other rows. The recorder saves the rows that the tab picks with its default settings, which are a sample of 100 rows and seed 1. If many rows miss, you probably changed the sample size, the seed or the dataset. Set them back, or record the new run in Live mode.
- In the Pipeline tab, Recorded mode offers the example order and the orders of the default sample, because only their requests were recorded. Switch to Live to pick any order.
- A recording that the lab can no longer read gives the error "The recorded answer is not in a shape the lab can read". Record it again in Live mode, or clear your recordings.

## What a replayed answer shows

- The source says it is a recorded replay and when it was captured.
- The latency shows how long the recorded call took, labelled "when recorded", and how long the replay took. The Evaluate tab uses the recorded latency, so its latency figures describe the capture and not the replay.
- The token counts come from the recording.

Chat model replies are never recorded or replayed. Anything that asks a chat model needs Live mode, including the investigator summary in the Pipeline tab. In Recorded mode the Hybrid tab can still show a chat-model run that you saved and imported earlier.

## What a recording holds

Each line of a recordings file is one JSON object with these fields:

- `v` is the format version, always 1.
- `key` is the hash described above.
- `recordedAt` is when the answer was captured.
- `upstreamMs` is how long the call took, or null.
- `responseModel` is the model name the service reported, or null.
- `raw` is the service's response as it came back.
- `meta` is optional. It holds the scenario id and a label, for people who read the file.

The request is never stored, only its hash. The lab adds no endpoint, tenant or key to a recording, and the service's response does not normally contain them. Look through a file before you share it anyway, because `raw` is whatever the service sent. Lines that are not valid recordings are skipped, and the log names the file and line number.

## Record the lab's own examples

Run the command with `--dry-run` first. It prints what would be sent, a rough cost at a list price and where the answers would be saved, and it sends nothing.

```bash
npm run record -- --dry-run
npm run record
```

The connection comes from the same settings as the lab: `DECISION_ENDPOINT`, `DECISION_DEPLOYMENT` and, when you do not sign in with Microsoft Entra ID, `DECISION_API_KEY`. For every scenario the command records, with the same code the tabs use:

- the example request that the Playground loads;
- the requests the Evaluate tab sends over the scenario's dataset with its default settings;
- the requests the Robustness tab sends with its starting settings.

It saves them to `recordings/samples/<scenario>.jsonl`. A request that already has a recording there is skipped, and a request that several scenarios ask for is sent once. You can run the command again after an interruption and it continues with what is missing. Ctrl+C stops after the requests that are in flight.

The Pipeline tab asks one question at a time, so its requests differ from those of the scenario a question comes from, which sends all its questions at once. The command also records the Pipeline tab's requests with its starting settings: each stage for the example order, and each stage over the default sample of the booking orders. It saves them with the scenario the stage's question comes from, so Route and Guard go with the gate and summary scenario and Prioritize goes with the investigation queue scenario.

| Option              | What it does                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--scenario <id>`   | Records only this scenario. Repeat the option or separate ids with commas.                                                                                         |
| `--limit <n>`       | Records only the first n rows of each dataset run, of each robustness variant and of each Pipeline stage.                                                          |
| `--examples-only`   | Records only the example request of each scenario and the example order of each Pipeline stage.                                                                    |
| `--dry-run`         | Prints the plan and sends nothing.                                                                                                                                 |
| `--force`           | Sends requests that already have a recording, and replaces it.                                                                                                     |
| `--prune`           | Drops recordings that no request asks for any more, from the scenarios in this run. With `--limit` or `--examples-only` it also drops the rows the run leaves out. |
| `--concurrency <n>` | Sets how many requests are in flight at once, from 1 to 32. The default is `MAX_CONCURRENCY`, or 4.                                                                |

The examples are always included with `--limit`. With `--scenario`, a Pipeline stage is recorded when the scenario its question comes from is in the run. If the plan lists requests under "Left out", the command could not build them, for example a dataset row that does not turn into a request, and a problem with the Pipeline tab's requests is listed under `pipeline`. It then exits with code 1, in a dry run too, so that a script notices. It exits with code 2 when it has no connection to send with.
