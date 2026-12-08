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

# looot

**Give your agent a wallet with 4,500+ APIs to spend it on. Start with $2 free.**

[Get your $2 in welcome credit](https://looot.ai) when you sign in and choose a workspace. The credit is available once per person.

## Run connectors locally

Fork this repo to run the included connectors with your own provider keys or add a new data API in one pull request. Connectors are plain JSON and the runner has no external dependencies.

## Quickstart

Requires Node 24 or later. Zero external dependencies.

```sh
git clone https://github.com/loootai/looot.git
cd looot

npm run check                     # schema validation, offline fixture tests, leak check
npm run list                      # list every endpoint
```

Preview the request with its credential redacted. This command runs offline.

```sh
node src/cli.ts request hunter/email-finder '{"domain":"example.com","first_name":"Ada","last_name":"Example"}'
```

Run a connector with your own provider key.

```sh
EXA_API_KEY=... node src/cli.ts run exa/search '{"query":"agent tool gateways","numResults":1}'
```

## Add a provider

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

To use a coding agent, give it [AGENTS.md](./AGENTS.md), the provider's API docs, and an existing connector. The offline checks validate the schema, replay fixtures, and detect leaked keys.

## How connectors work

A provider file specifies where to send the API key. An endpoint file defines the HTTP request, input and output schemas, and polling rules for asynchronous requests. The runner validates the input, builds the request, and returns the provider's response. The same connector can run against synthetic fixtures in CI.

### Repository layout

```text
connectors/        provider and endpoint definitions plus synthetic fixtures
src/               zero-dependency engine, JSON Schema validator, loader, CLI
schema/            JSON Schemas enforcing the connector contract
scripts/           CI leak check and repo guards
test/              offline engine and fixture replay tests
docs/              full connector format specification
```

## Use looot with your agent

The [hosted catalog](https://looot.ai/public-catalog) lists 4,500+ data APIs from 330+ providers. Connect through MCP, the CLI, or HTTP to use one API key and a prepaid balance. The gateway shows the price before a call and can try another provider when a job returns no result.

To connect your workspace, follow the [setup instructions](https://looot.ai/skill.md) or see the [hosted docs](https://docs.looot.ai).

## License

The connector definitions, schemas, runner, and documentation are available under the [MIT License](./LICENSE). Brand names and logos belong to their respective owners.
