# For coding agents

Task: turn a provider's API docs into looot connectors.

1. Read `docs/connector-format.md` and one existing connector of the same shape:
   - JSON POST with a header key: `connectors/exa`
   - GET with the key in the query: `connectors/hunter`
   - Submit then poll: `connectors/firecrawl/endpoints/crawl.json` + `crawl-status.json`
2. Read the provider's docs. Take host, method, path, auth placement, parameters and the answer shape from the docs only. Do not guess a field the docs do not show.
3. Write `provider.json`, one `endpoints/<slug>.json` per endpoint, and fixtures with made-up data on example.com.
4. Run `npm run check` until it passes. Fix the connector, never the validator.
5. Do not add fields outside the format, do not put any key in a file, and do not paste real API answers.

Done means: `npm run check` passes, and `node src/cli.ts request <id> '<input>'` prints the request the docs describe.
