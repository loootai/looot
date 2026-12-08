# Contributing a connector

1. Create `connectors/<provider>/provider.json` (skip if the provider already exists).
2. Add `connectors/<provider>/endpoints/<slug>.json` for each endpoint, written from the provider's public API docs.
3. Add `fixtures/<slug>/happy.json` and `provider-error.json` (plus `empty.json` if the API can return no results). Use synthetic data on `example.com` only.
4. Run `npm run check`. All checks must pass offline with no keys.
5. If you have a key, run one live call (`<ENV>=... node src/cli.ts run <provider>/<slug> '<input>'`) and note in the PR that it succeeded.
6. Open a pull request. One provider per PR.

## Rules

- Keep connectors strictly to the wire contract (host, auth placement, request bindings, async polling, and raw schemas). Pricing, routing, and display metadata live on the hosted platform, and CI rejects fields outside the schema.
- Never commit keys, tokens, personal emails, or account IDs anywhere, including fixtures and PR descriptions.
- The output schema must describe the provider's raw response unchanged.
- Mark optional inputs optional. Use `default` in a binding for values the API expects when the caller omits them.
- GET and DELETE endpoints bind every input to the path or query and set `"body": { "mode": "none" }`.

## After merge

We review every connector by hand. A merged connector can run with your own provider key. The looot team reviews hosted catalog availability separately.
