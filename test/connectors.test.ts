// Every connector: valid, its fixtures drive the engine offline, and its request lands where the docs say.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildRequest, run, type FetchLike } from "../src/engine.ts";
import { readConnectorFiles, toConnectorSet } from "../src/load.ts";
import { validateAll } from "../src/validate.ts";
import type { FixtureResponse } from "../src/types.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const raw = readConnectorFiles(root);
const set = toConnectorSet(raw);
const KEY = "test-key-123";

function scriptedFetch(answers: FixtureResponse[], seen: string[]): FetchLike {
  let index = 0;
  return async (url) => {
    seen.push(url);
    const answer = answers[Math.min(index, answers.length - 1)];
    index += 1;
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } });
  };
}

function envFor(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const provider of set.providers.values()) if (provider.credentialEnv) env[provider.credentialEnv] = KEY;
  return env;
}

test("every connector passes validation", () => {
  assert.deepEqual(validateAll(raw), []);
});

for (const [id, endpoint] of set.endpoints) {
  const fixtures = set.fixtures.get(id)!;

  test(`${id}: request goes to the declared host and path, key placed once`, () => {
    const happy = fixtures.get("happy")!;
    const provider = set.providers.get(id.split("/")[0])!;
    const auth = endpoint.auth ?? provider.auth;
    const request = buildRequest(set, id, happy.input, auth.placement === "none" ? undefined : KEY);
    const url = new URL(request.url);
    assert.equal(url.protocol, "https:");
    assert.equal(url.host, endpoint.request.host);
    assert.equal(request.method, endpoint.request.method);
    if (!endpoint.request.path.includes("{")) assert.equal(url.pathname, endpoint.request.path);
    if (auth.placement === "header") assert.equal(request.headers[auth.name!], `${auth.prefix ?? ""}${KEY}`);
    if (auth.placement === "query") assert.equal(url.searchParams.get(auth.name!), KEY);
    if (auth.placement !== "query") assert.ok(!request.url.includes(KEY), "key leaked into the URL");
    if (request.body !== undefined) assert.ok(!request.body.includes(KEY), "key leaked into the body");
    if (["GET", "DELETE"].includes(endpoint.request.method)) assert.equal(request.body, undefined);
  });

  for (const [name, fixture] of fixtures) {
    test(`${id}: ${name} fixture runs offline`, async () => {
      const seen: string[] = [];
      const answers = [fixture.response, ...(fixture.polls ?? [])];
      const result = await run(set, id, fixture.input, { env: envFor(), fetch: scriptedFetch(answers, seen), sleep: async () => {} });
      const expected = fixture.response.status >= 200 && fixture.response.status < 300 ? "ok" : "provider_error";
      assert.equal(result.outcome, expected);
      if (fixture.polls?.length && expected === "ok") {
        assert.equal(result.polls, fixture.polls.length);
        assert.deepEqual(result.body, fixture.polls.at(-1)!.body);
        const resultEndpoint = set.endpoints.get(endpoint.async!.resultEndpoint)!;
        assert.equal(new URL(seen[1]).host, resultEndpoint.request.host);
      } else {
        assert.deepEqual(result.body, fixture.response.body);
        assert.equal(seen.length, 1);
      }
    });
  }
}
