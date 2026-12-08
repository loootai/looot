<p align="center">
  <a href="https://looot.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/looot-hero-dark.png">
      <source media="(prefers-color-scheme: light)" srcset="assets/looot-hero-light.png">
      <img alt="Diagram of how looot connects your agent to data providers through open connectors" src="assets/looot-hero-light.png">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://looot.ai"><b>looot.ai</b></a> &nbsp;&middot;&nbsp; <a href="https://docs.looot.ai">Docs</a> &nbsp;&middot;&nbsp; <a href="https://looot.ai/public-catalog">Catalog</a> &nbsp;&middot;&nbsp; <a href="#quickstart">Quickstart</a> &nbsp;&middot;&nbsp; <a href="./docs/connector-format.md">Connector format</a>
</p>

<p align="center">
  <a href="https://x.com/getlooot"><img alt="Follow on X" src="https://img.shields.io/badge/Follow%20on%20X-1E1E1E?logo=x&logoColor=white&style=for-the-badge"></a>
  <a href="https://www.linkedin.com/company/looot/"><img alt="Follow us on LinkedIn" src="https://img.shields.io/badge/Follow%20us%20on%20LinkedIn-0A66C2?style=for-the-badge"></a>
</p>

# Give your agent a wallet and 4,500 APIs to spend it on.

**The router for the data your agent buys.**

**One key and one prepaid balance for 4,500+ data APIs from 330+ providers.** Email and phone finding, company and people enrichment, SEO and SERP, social profiles and posts, web search and scraping, news, finance, ads, audio and video.

> **Are you an AI agent?** Read `https://looot.ai/skill.md` and follow it to connect your workspace.

**This repository is the open connector layer and execution engine** behind looot: the declarative JSON contract for every provider endpoint, the zero-dependency runner, and the offline validation suite. Because every connector is plain JSON, you or a coding agent can add an API to looot in one pull request.

This release includes 6 provider connectors and 10 endpoints you can run with your own provider keys. The larger catalog, prepaid wallet, and automatic routing are part of the hosted service.

## Why it exists

**Exact price before every call.** Agents inspect the price before running anything and draw from one prepaid balance. You pay only for calls that ran, with no monthly subscriptions and no per-vendor accounts to maintain.

**Run by job, with automatic fallback.** Agents can call a specific endpoint directly or run a job such as `job:people.email.find` or `job:company.enrich`. The hosted gateway routes to an available provider and tries the next one if the first returns nothing.

**One declarative contract for every API.** Every provider endpoint is described in plain JSON: host, method, path, auth placement, request bindings, async polling rules, and input/output JSON Schemas. Adding a provider requires zero SDKs and zero provider-specific code in the engine.

## Writing a connector

A connector describes one provider and its endpoints. Adding one is a pull request.

### The shape

A **provider** declares its docs, auth placement, and the local environment variable for its key:

```json
// connectors/exa/provider.json
{
  "$schema": "../../schema/provider.schema.json",
  "id": "exa",
  "homepageUrl": "https://exa.ai",
  "docsUrl": "https://docs.exa.ai",
  "auth": {
    "placement": "header",
    "name": "x-api-key"
  },
  "credentialEnv": "EXA_API_KEY"
}
```

An **endpoint** declares the HTTP request, bindings, and JSON Schemas for input and raw output:

```json
// connectors/exa/endpoints/search.json
{
  "$schema": "../../../schema/endpoint.schema.json",
  "id": "exa/search",
  "docsUrl": "https://docs.exa.ai/reference/search",
  "request": {
    "protocol": "https_json",
    "host": "api.exa.ai",
    "method": "POST",
    "path": "/search"
  },
  "timeoutMs": 20000,
  "input": {
    "type": "object",
    "additionalProperties": false,
    "required": ["query"],
    "properties": {
      "query": { "type": "string", "minLength": 1 },
      "numResults": { "type": "integer", "minimum": 1, "maximum": 100 }
    }
  },
  "output": {
    "type": "object",
    "required": ["results"],
    "properties": {
      "results": { "type": "array" }
    }
  }
}
```

That is the entire contract. One runner executes every endpoint from these files alone.

Connectors hold the wire contract only: host, auth placement, request bindings, async polling, and raw schemas. Pricing, job routing, and display metadata live on the hosted platform so connector definitions stay portable and never drift when a provider changes plans.

## Quickstart

Requires Node 24 or later. Zero external dependencies.

```sh
git clone https://github.com/loootai/looot.git
cd looot

npm run check                     # schema validation, offline fixture tests, leak check
npm run list                      # list every endpoint
```

Inspect the exact HTTP request an endpoint will build (credential hidden, nothing sent):

```sh
node src/cli.ts request hunter/email-finder '{"domain":"example.com","first_name":"Ada","last_name":"Example"}'
```

Run any connector live with your own provider key:

```sh
EXA_API_KEY=... node src/cli.ts run exa/search '{"query":"agent tool gateways","numResults":1}'
```

### Add a provider

```text
connectors/<provider>/
├── provider.json                 # docs, auth placement, env var for the key
├── endpoints/<slug>.json         # wire contract and input/output JSON Schemas
└── fixtures/<slug>/
    ├── happy.json                # synthetic success fixture
    ├── empty.json                # synthetic empty response (optional)
    └── provider-error.json       # synthetic non-2xx vendor error
```

1. Read [docs/connector-format.md](./docs/connector-format.md) and a reference connector (`connectors/exa` for JSON POST, `connectors/hunter` for GET with query key, `connectors/firecrawl` for submit-then-poll).
2. Add `provider.json`, one `endpoints/<slug>.json` per endpoint, and synthetic fixtures using `example.com`.
3. Run `npm run check` so the schema validation, fixture replay, and leak check pass offline with no keys.
4. Optionally verify one live call with your own key via `node src/cli.ts run <provider>/<slug> '<json>'`.
5. Open a pull request. See [CONTRIBUTING.md](./CONTRIBUTING.md) for the checklist.

### Let a coding agent write it

Because the contract is plain JSON backed by strict JSON Schemas and an offline test runner, a coding agent can author a connector directly from API docs. Give it [AGENTS.md](./AGENTS.md), the provider's documentation, and one existing connector as an example. CI validates the schema, replays the fixtures, and checks for leaked keys or non-contract fields with no network access.

## How it runs

The same connector file runs three ways without branching: **locally** with your own provider key from the environment, **in CI** replayed against synthetic fixtures with no network, and **on the hosted platform** (`api.looot.ai`), where pooled credentials, job routing, fallback, and per-call metering wrap the transport.

### The engine pipeline

Identical for every provider (no provider name appears anywhere in `src/engine.ts`):

1. Validate the input object against the endpoint's JSON Schema.
2. Bind inputs to path placeholders, query parameters, headers, and JSON body via JSON Pointer.
3. Inject the credential (from local env or the hosted transport) and send the HTTPS request with a timeout.
4. If the endpoint declares `async`, extract the job ID and poll the result endpoint until a terminal status or timeout.
5. Return `{ endpoint, outcome, status, body }`. A vendor non-2xx resolves as `provider_error` data, never an uncaught exception.

### Repository layout

```text
connectors/        provider and endpoint definitions plus synthetic fixtures
src/               zero-dependency engine, JSON Schema validator, loader, CLI
schema/            JSON Schemas enforcing the connector contract
scripts/           CI leak check and repo guards
test/              offline engine and fixture replay tests
docs/              full connector format specification
```

## Learn more

- [docs/connector-format.md](./docs/connector-format.md) documents every provider, endpoint, binding, async, and fixture field.
- [CONTRIBUTING.md](./CONTRIBUTING.md) has the pull request checklist.
- [AGENTS.md](./AGENTS.md) is the brief for coding agents authoring connectors.
- [docs.looot.ai](https://docs.looot.ai) covers the hosted gateway, CLI, MCP integrations, and prepaid balance.

## License

The connector definitions, schemas, runner, and documentation are available under the [MIT License](./LICENSE). Brand names and logos belong to their respective owners.
