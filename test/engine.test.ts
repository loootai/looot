// Engine and validator rules, on small inline connectors.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildRequest, ConnectorError, redact, run } from "../src/engine.ts";
import { validateEndpoint, validateProvider } from "../src/validate.ts";
import type { ConnectorSet, Endpoint, Provider } from "../src/types.ts";
import { scan } from "../scripts/leak-check.ts";

const provider: Provider = {
  id: "demo",
  homepageUrl: "https://demo.example.com",
  docsUrl: "https://demo.example.com/docs",
  auth: { placement: "header", name: "Authorization", prefix: "Bearer " },
  credentialEnv: "DEMO_API_KEY",
};

const endpoint: Endpoint = {
  id: "demo/items",
  docsUrl: "https://demo.example.com/docs/items",
  request: {
    protocol: "https_json",
    host: "api.demo.example.com",
    method: "POST",
    path: "/v1/accounts/{account}/items",
    binding: {
      path: { account: { from: "/account" } },
      query: { tags: { from: "/tags", encoding: "csv" }, mode: { from: "/mode", default: "fast" } },
      header: { "X-Trace": { from: "/trace" } },
      body: { mode: "remaining_object", fixed: { source: "looot" } },
    },
  },
  input: {
    type: "object",
    additionalProperties: false,
    required: ["account", "text"],
    properties: {
      account: { type: "string" },
      text: { type: "string" },
      tags: { type: "array", items: { type: "string" } },
      mode: { type: "string" },
      trace: { type: "string" },
    },
  },
  output: { type: "object" },
};

const set: ConnectorSet = {
  providers: new Map([["demo", provider]]),
  endpoints: new Map([["demo/items", endpoint]]),
  fixtures: new Map(),
};

test("binding places path, query, header and body fields", () => {
  const request = buildRequest(set, "demo/items", { account: "a b", text: "hi", tags: ["x", "y"], trace: "t1" }, "k");
  const url = new URL(request.url);
  assert.equal(url.pathname, "/v1/accounts/a%20b/items");
  assert.equal(url.searchParams.get("tags"), "x,y");
  assert.equal(url.searchParams.get("mode"), "fast");
  assert.equal(request.headers["X-Trace"], "t1");
  assert.equal(request.headers.Authorization, "Bearer k");
  assert.deepEqual(JSON.parse(request.body!), { text: "hi", source: "looot" });
});

test("invalid input is refused before any call", () => {
  assert.throws(() => buildRequest(set, "demo/items", { text: "hi" }, "k"), (error: unknown) => error instanceof ConnectorError && error.code === "invalid_input");
  assert.throws(() => buildRequest(set, "demo/items", { account: "a", text: "hi", extra: 1 }, "k"), /not allowed/);
});

test("a missing key fails with the env var name, and nothing is sent", async () => {
  let called = false;
  await assert.rejects(
    run(set, "demo/items", { account: "a", text: "hi" }, { env: {}, fetch: async () => { called = true; return new Response("{}"); } }),
    /DEMO_API_KEY/,
  );
  assert.equal(called, false);
});

test("redact hides the key in headers and URL", () => {
  const request = redact({ method: "GET", url: "https://x.example.com/?api_key=s3cret", headers: { Authorization: "Bearer s3cret" } }, "s3cret");
  assert.ok(!JSON.stringify(request).includes("s3cret"));
});

test("a non-JSON answer comes back as text", async () => {
  const result = await run(set, "demo/items", { account: "a", text: "hi" }, { env: { DEMO_API_KEY: "k" }, fetch: async () => new Response("plain", { status: 200 }) });
  assert.equal(result.body, "plain");
});

test("validator refuses fields that are not part of the call contract", () => {
  const withPrice = { ...provider, price: 1, description: "x" } as unknown as Provider;
  const errors = validateProvider("p.json", withPrice, "demo");
  assert.ok(errors.some((error) => error.includes('"price"')));
  assert.ok(errors.some((error) => error.includes('"description"')));
  const withName = { ...endpoint, name: "Items", capability: "x.y" } as unknown as Endpoint;
  const endpointErrors = validateEndpoint("e.json", withName, "demo", "items", new Set(["demo/items"]));
  assert.ok(endpointErrors.some((error) => error.includes('"name"')));
  assert.ok(endpointErrors.some((error) => error.includes('"capability"')));
});

test("validator refuses a credential in defaultHeaders", () => {
  const errors = validateProvider("p.json", { ...provider, defaultHeaders: { "X-API-Key": "abc" } }, "demo");
  assert.ok(errors.some((error) => error.includes("credential")));
});

test("validator refuses unbound placeholders, bad pointers and GET bodies", () => {
  const broken: Endpoint = {
    ...endpoint,
    request: { ...endpoint.request, method: "GET", path: "/v1/{missing}", binding: { query: { q: { from: "/nope" } } } },
  };
  const errors = validateEndpoint("e.json", broken, "demo", "items", new Set(["demo/items"]));
  assert.ok(errors.some((error) => error.includes("{missing}")));
  assert.ok(errors.some((error) => error.includes("/nope")));
  assert.ok(errors.some((error) => error.includes('"none"')));
});

test("async poll stops on a done status and reports timeout past the deadline", async () => {
  const submit: Endpoint = { ...endpoint, id: "demo/job", request: { protocol: "https_json", host: "api.demo.example.com", method: "POST", path: "/jobs" }, input: { type: "object" }, async: { kind: "poll", resultEndpoint: "demo/job-status", idPath: "/id", statusPath: "/state", doneWhen: ["done"], intervalMs: 1, timeoutMs: 10 } };
  const status: Endpoint = { ...endpoint, id: "demo/job-status", request: { protocol: "https_json", host: "api.demo.example.com", method: "GET", path: "/jobs/{id}", binding: { path: { id: { from: "/id" } }, body: { mode: "none" } } }, input: { type: "object", properties: { id: { type: "string" } } } };
  const jobs: ConnectorSet = { providers: set.providers, endpoints: new Map([["demo/job", submit], ["demo/job-status", status]]), fixtures: new Map() };
  const env = { DEMO_API_KEY: "k" };

  let clock = 0;
  const pending = await run(jobs, "demo/job", {}, {
    env,
    sleep: async () => { clock += 6; },
    now: () => clock,
    fetch: async (url) => new Response(JSON.stringify(url.endsWith("/jobs") ? { id: "j1" } : { state: "running" })),
  });
  assert.equal(pending.outcome, "timeout");

  const urls: string[] = [];
  const done = await run(jobs, "demo/job", {}, {
    env,
    sleep: async () => {},
    fetch: async (url) => { urls.push(url); return new Response(JSON.stringify(url.endsWith("/jobs") ? { id: "j1" } : { state: "done", rows: [1] })); },
  });
  assert.equal(done.outcome, "ok");
  assert.deepEqual(done.body, { state: "done", rows: [1] });
  assert.equal(urls[1], "https://api.demo.example.com/jobs/j1");
});

test("leak check is clean on the repo", () => {
  assert.deepEqual(scan(fileURLToPath(new URL("..", import.meta.url))), []);
});
