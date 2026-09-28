# The model layer ("Slimme assistent")

Every call to the owner's generative model — chat, plan explanations, narration, receipt photos, mail
classification, extraction and tasks, merchant and item categorisation, and Settings → AI's Test — goes through
`src/integrations/model/`. The layer is provider-neutral: callers speak in messages, parts, tools and outputs; one
adapter per provider API turns that into HTTP. TypeSafe Jev ("Snel sorteren") is a separate classifier and is not
part of this layer; `src/integrations/ai/route.ts` decides per task which of the two (or neither) runs.

## Layout

| File | What it holds |
|---|---|
| `model/index.ts` | `generate()`, `modelReady`, `visionReady`, `rememberModels`, and re-exports of everything below |
| `model/types.ts` | the neutral types, `ModelError`, message builders (`system`, `user`, `assistant`, `toolResult`, `textOf`) |
| `model/config.ts` | `getTaskConfig`, `setTaskConfig`, `canReadImages` |
| `model/presets.ts` | `presets()` (from `config/providers.json`), `apiOf`, `listModels`, `pickRecommended` |
| `model/keys.ts` | `getModelKey`, `setModelKey` (the OS keystore, via `llm/secrets.ts`) |
| `model/core.ts` | the neutral call loop, without database or keystore (`tools/llm-eval.ts` runs it in node) |
| `model/providers/types.ts` | the `ModelProvider` interface an adapter implements |
| `model/providers/registry.ts` | the adapters by `api` kind; `registerProvider` |
| `model/providers/openaiCompatible.ts` | the OpenAI-compatible adapter (DeepSeek, Gemini's OpenAI endpoint, OpenAI, a custom server) |

Prompts stay with their features in `src/integrations/llm/prompts/`; the task logic (categorise, narration,
explanations, the chat tool loop, mail and receipt reading) stays in its feature folder. They build neutral
messages and call `generate()`.

## The neutral interface

```ts
generate(db, {
  task: 'mailTask',                      // settings key ai.<task>, llm_calls.task
  promptVersion: MAIL_TASK_PROMPT.version, // llm_calls.prompt_version
  messages: [system(MAIL_TASK_PROMPT.system), user(text)],
  output: { json: MailTaskSchema },     // or 'text', or { text: z.string().max(280) }
  tools,                                // optional ModelTool[] (chat)
  maxTokens: 400,                       // default 2048
}, { fetchImpl })                       // → { data } or { text, toolCalls? }, plus usage, ms, retried, provider, model
```

- **Messages** are `{ role: 'system' | 'user' | 'assistant' | 'tool', parts }`. A part is `{ type: 'text', text }` or
  `{ type: 'image', mime, dataUrl | uri }`. An assistant message may carry `toolCalls`; a tool message answers one
  (`toolCallId`) and names the tool (`name`).
- **Tools** are `{ name, description, parameters }` (a JSON schema; `toolSpecs()` makes them from each tool's zod
  input). A **tool call** is `{ id, name, arguments }`, `arguments` an object or the JSON string the provider sent.
- **Outputs.** `'text'` returns the reply and any tool calls. `{ json: schema }` appends the JSON instruction to the
  last message (to its only text, or as one more text part after images), unwraps a fenced reply, parses and
  validates with the zod schema. `{ text: schema }` checks plain text with a string schema (a trim and length limit,
  for example a store insight). Both checked forms retry once, quoting the failure, then throw.
- **Errors** are one `ModelError` with a `code`: `not-configured` (no model for the task, or a hosted provider without
  a key), `auth`, `network` (also a 200 that is not JSON), `rate-limit`, `invalid-output` (not JSON), `schema` (JSON or
  text that fails its schema), `no-vision` (the provider refused the image).
- **Logging.** One `llm_calls` row per request, ok or not: task, provider, model, prompt version, tokens, ms, and the
  error. Recording never fails a call.

## Routing and config

- `ai.default` (Settings → AI → Slimme assistent) serves every task; an `ai.<task>` entry is a hidden override and
  wins. `receiptVision` takes `ai.default` only when that model reads images (`canReadImages`: the model id matches
  one of its preset's `recommended.vision` patterns); otherwise the owner can store the suggested vision model as
  `ai.receiptVision` (`visionReady`).
- Narration uses the `explain` task's model and llm_calls name, with its own prompt version.
- A key lives in the keystore as `llm.key.<providerId>`. The `custom` preset may run without one.
- Each preset in `config/providers.json` names its adapter with `api` (all `"openai-compatible"` today). A stored
  choice whose provider is not a preset uses the OpenAI-compatible adapter.
- `ai.models.<providerId>` keeps the model list checked when a key was saved, for the vision suggestion.

None of these keys or names changed with the layer; data stored by earlier versions is read as it is
(`model/__tests__/config.test.ts`).

## Adding a provider API

1. Write `src/integrations/model/providers/<name>.ts` exporting a `ModelProvider`:
   `{ api: '<name>', generate(req, fetchImpl), listModels(baseUrl, apiKey, fetchImpl) }`. `generate` maps the
   neutral messages, parts, tools and `json` flag to the provider's request, sends it, and returns
   `{ text, toolCalls?, usage? }`; it throws `ModelError('auth' | 'rate-limit' | 'network' | 'no-vision')` for HTTP
   failures. Retries, JSON parsing, validation and logging stay in the layer.
2. Add it to `builtIn` in `providers/registry.ts`.
3. Add a preset to `config/providers.json` with `"api": "<name>"` (and its base URL, key hint, policy URL and
   recommended model patterns).
4. Give it a wire test next to `providers/__tests__/openaiCompatible.test.ts`.

No caller changes. `model/__tests__/switch.test.ts` shows the swap: a fake adapter registered for one preset's `api`
serves that preset while the others stay on the OpenAI-compatible adapter.

## Proof and guard

- `providers/__tests__/wire.test.ts` holds the exact request (URL, method, headers, body string) and llm_calls row
  of every task — categorise, itemKinds, receiptVision with images, chat with tools and tool results, explain,
  narration, mailClassify and mailExtract with their retries, mailTask, storeInsight, eval and the model list —
  recorded from the adapter before the layer existed. The layer reproduces them byte for byte. Never regenerate them
  (`UPDATE_WIRE=1`) to make a change pass unless the change is meant to alter what is sent.
- `model/__tests__/boundary.test.ts` fails when any file in `src/`, `app/` or `tools/` outside
  `model/providers/` uses a wire term (`chat/completions`, `image_url`, `tool_calls`, `response_format`, the
  `function:` tool shape), imports an adapter directly, or imports a removed pre-layer module
  (`llm/openaiCompatible`, `llm/providers`, `llm/types`, `llm/settings`).
