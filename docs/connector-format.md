# Connector format

Two kinds of file per provider, both JSON, both checked by `npm run validate`. Editors pick up the JSON Schemas in `schema/` through the `$schema` line.

## provider.json

```json
{
  "$schema": "../../schema/provider.schema.json",
  "id": "jina",
  "homepageUrl": "https://jina.ai",
  "docsUrl": "https://jina.ai/reader",
  "auth": { "placement": "header", "name": "Authorization", "prefix": "Bearer " },
  "credentialEnv": "JINA_API_KEY",
  "defaultHeaders": { "Accept": "application/json" }
}
```

| Field | Rule |
|---|---|
| `id` | Lowercase slug, same as the folder name. |
| `homepageUrl`, `docsUrl` | https URLs. |
| `auth.placement` | `header`, `query` or `none`. |
| `auth.name` | Header or query parameter that carries the key. Required unless `none`. |
| `auth.prefix` | Optional text before the key, for example `Bearer `. |
| `credentialEnv` | UPPER_SNAKE env var the local runner reads the key from. Required unless `none`. |
| `defaultHeaders` | Sent on every call. Never a credential (the validator refuses names like `Authorization` or `X-API-Key` here). |

## endpoints/<slug>.json

```json
{
  "$schema": "../../../schema/endpoint.schema.json",
  "id": "hunter/email-finder",
  "docsUrl": "https://hunter.io/api-documentation/v2#email-finder",
  "request": {
    "protocol": "https_json",
    "host": "api.hunter.io",
    "method": "GET",
    "path": "/v2/email-finder",
    "binding": {
      "query": { "domain": { "from": "/domain" }, "first_name": { "from": "/first_name" } },
      "body": { "mode": "none" }
    }
  },
  "timeoutMs": 20000,
  "input": { "type": "object", "properties": { "domain": { "type": "string" }, "first_name": { "type": "string" } } },
  "output": { "type": "object", "properties": { "data": { "type": "object" } } }
}
```

| Field | Rule |
|---|---|
| `id` | `<provider>/<file name>`. |
| `request.host` | Bare hostname, no scheme, no port. |
| `request.path` | Starts with `/`, no query string. `{name}` placeholders must each be bound in `binding.path`. |
| `request.binding` | Where input fields go. See below. |
| `auth` | Optional. Overrides the provider's auth for this endpoint. |
| `timeoutMs` | Optional, 1000 to 120000. Default 30000. |
| `async` | Optional. Submit now, read later. See below. |
| `input` | JSON Schema of what the caller sends. Must be an object schema. |
| `output` | JSON Schema of the provider's raw answer, unchanged. |

### Binding

Each bound field reads one input field by JSON pointer (`"from": "/domain"`), with an optional `default` used when the caller leaves it out.

- `path`: fills `{name}` in the path, URL-encoded.
- `query`: adds `?name=value`. `encoding` for arrays: `scalar`, `repeat` (`a=1&a=2`), `csv` (`a=1,2`), `json`.
- `header`: sets a header from an input field.
- `body`: what happens to the input fields not bound above.
  - `remaining_object` (default): they become one JSON object body. `fixed` adds constants that are always sent.
  - `field_root`: the body is the value of one field (for APIs that take a top-level array).
  - `none`: no body. Required for GET and DELETE.

### Async (submit, then poll)

```json
"async": {
  "kind": "poll",
  "resultEndpoint": "firecrawl/crawl-status",
  "idPath": "/id",
  "idField": "id",
  "statusPath": "/status",
  "doneWhen": ["completed", "failed", "cancelled"],
  "intervalMs": 3000,
  "timeoutMs": 600000
}
```

The submit answer holds a job id at `idPath`. The runner calls `resultEndpoint` with `{ [idField]: id }` until the value at `statusPath` is one of `doneWhen`, or `timeoutMs` passes. The result endpoint is a normal connector in the same folder.

## Fixtures

`fixtures/<slug>/<case>.json`, made up by hand. Never paste a real answer: real answers can hold personal data or account ids.

```json
{
  "input": { "query": "example query" },
  "response": { "status": 200, "body": { "results": [] } },
  "polls": [ { "status": 200, "body": { "status": "completed" } } ]
}
```

- `happy` and `provider-error` are required. `empty` (a valid call with no results) is recommended.
- Inputs must pass the input schema. The `happy` answer must pass the output schema.
- `polls` only for async endpoints, in order.
- People, emails and sites use example.com, example.org or example.net.
