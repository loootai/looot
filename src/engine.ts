// Turns a connector plus an input into an HTTP call, and reads the answer.
// The engine is the same for every provider: no provider name appears in this file.
import { checkSchema } from "./jsonschema.ts";
import { getPointer, parsePointer } from "./pointer.ts";
import type { Auth, ConnectorSet, Endpoint, Provider, Scalar } from "./types.ts";

export class ConnectorError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface OutboundRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}

export interface Answer {
  status: number;
  body: unknown;
}

export type Outcome = "ok" | "provider_error" | "timeout";

export interface RunResult {
  endpoint: string;
  outcome: Outcome;
  status: number;
  body: unknown;
  polls?: number;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface RunOptions {
  env?: Record<string, string | undefined>;
  fetch?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

function lookup(set: ConnectorSet, endpointId: string): { endpoint: Endpoint; provider: Provider } {
  const endpoint = set.endpoints.get(endpointId);
  if (!endpoint) throw new ConnectorError("unknown_endpoint", `no endpoint ${endpointId}`);
  const provider = set.providers.get(endpointId.split("/")[0]);
  if (!provider) throw new ConnectorError("unknown_provider", `no provider for ${endpointId}`);
  return { endpoint, provider };
}

function valueOf(input: Record<string, unknown>, from: string, fallback: Scalar | undefined): unknown {
  const value = getPointer(input, from);
  return value === undefined ? fallback : value;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** Top-level input keys a binding consumes, so they are not repeated in the body. */
function boundKeys(endpoint: Endpoint): Set<string> {
  const binding = endpoint.request.binding ?? {};
  const keys = new Set<string>();
  for (const group of [binding.path, binding.query, binding.header]) {
    for (const field of Object.values(group ?? {})) keys.add(parsePointer(field.from)[0]);
  }
  return keys;
}

export function credentialFor(provider: Provider, auth: Auth, env: Record<string, string | undefined>): string | undefined {
  if (auth.placement === "none") return undefined;
  const name = provider.credentialEnv ?? "";
  const value = env[name];
  if (value === undefined || value === "") {
    throw new ConnectorError("missing_credential", `set ${name} to call ${provider.id}`);
  }
  return value;
}

export function buildRequest(
  set: ConnectorSet,
  endpointId: string,
  input: Record<string, unknown>,
  credential: string | undefined,
): OutboundRequest {
  const { endpoint, provider } = lookup(set, endpointId);
  const inputErrors = checkSchema(endpoint.input, input);
  if (inputErrors.length > 0) throw new ConnectorError("invalid_input", inputErrors.join("; "));

  const binding = endpoint.request.binding ?? {};
  const auth = endpoint.auth ?? provider.auth;

  let path = endpoint.request.path;
  for (const [name, field] of Object.entries(binding.path ?? {})) {
    const value = valueOf(input, field.from, field.default);
    if (value === undefined) throw new ConnectorError("invalid_input", `${field.from}: required for the path`);
    path = path.replace(`{${name}}`, encodeURIComponent(asText(value)));
  }

  const query = new URLSearchParams();
  for (const [name, field] of Object.entries(binding.query ?? {})) {
    const value = valueOf(input, field.from, field.default);
    if (value === undefined) continue;
    const encoding = field.encoding ?? "scalar";
    if (Array.isArray(value) && encoding === "repeat") value.forEach((item) => query.append(name, asText(item)));
    else if (Array.isArray(value) && encoding === "csv") query.append(name, value.map(asText).join(","));
    else if (encoding === "json") query.append(name, JSON.stringify(value));
    else query.append(name, asText(value));
  }

  const headers: Record<string, string> = { ...(provider.defaultHeaders ?? {}) };
  for (const [name, field] of Object.entries(binding.header ?? {})) {
    const value = valueOf(input, field.from, field.default);
    if (value !== undefined) headers[name] = asText(value);
  }

  let body: string | undefined;
  const bodyBinding = binding.body ?? { mode: "remaining_object" as const };
  if (bodyBinding.mode === "remaining_object") {
    const skip = boundKeys(endpoint);
    const object: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) if (!skip.has(key)) object[key] = value;
    Object.assign(object, bodyBinding.fixed ?? {});
    body = JSON.stringify(object);
  } else if (bodyBinding.mode === "field_root") {
    body = JSON.stringify(getPointer(input, bodyBinding.from) ?? null);
  }
  if (body !== undefined) headers["content-type"] = "application/json";

  if (auth.placement === "header" && credential !== undefined) {
    headers[auth.name as string] = `${auth.prefix ?? ""}${credential}`;
  } else if (auth.placement === "query" && credential !== undefined) {
    query.set(auth.name as string, credential);
  }

  const search = query.toString();
  const url = `https://${endpoint.request.host}${path}${search === "" ? "" : `?${search}`}`;
  return { method: endpoint.request.method, url, headers, body };
}

/** Same request with the credential replaced, safe to print. */
export function redact(request: OutboundRequest, credential: string | undefined): OutboundRequest {
  if (credential === undefined || credential === "") return request;
  const hide = (text: string) => text.split(credential).join("***").split(encodeURIComponent(credential)).join("***");
  return {
    ...request,
    url: hide(request.url),
    headers: Object.fromEntries(Object.entries(request.headers).map(([key, value]) => [key, hide(value)])),
  };
}

export async function send(request: OutboundRequest, timeoutMs: number, fetchImpl: FetchLike): Promise<Answer> {
  const response = await fetchImpl(request.url, {
    method: request.method,
    headers: request.headers,
    body: request.body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let body: unknown = text;
  if (text.trim() === "") body = null;
  else {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: response.status, body };
}

const isOk = (status: number) => status >= 200 && status < 300;

export async function run(
  set: ConnectorSet,
  endpointId: string,
  input: Record<string, unknown>,
  options: RunOptions = {},
): Promise<RunResult> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;

  const call = async (id: string, callInput: Record<string, unknown>): Promise<Answer> => {
    const { endpoint, provider } = lookup(set, id);
    const credential = credentialFor(provider, endpoint.auth ?? provider.auth, env);
    return send(buildRequest(set, id, callInput, credential), endpoint.timeoutMs ?? 30_000, fetchImpl);
  };

  const { endpoint } = lookup(set, endpointId);
  const first = await call(endpointId, input);
  if (!isOk(first.status) || endpoint.async === undefined) {
    return { endpoint: endpointId, outcome: isOk(first.status) ? "ok" : "provider_error", status: first.status, body: first.body };
  }

  const pattern = endpoint.async;
  const jobId = getPointer(first.body, pattern.idPath);
  if (jobId === undefined || jobId === null) {
    return { endpoint: endpointId, outcome: "provider_error", status: first.status, body: first.body };
  }
  const deadline = now() + (pattern.timeoutMs ?? 300_000);
  let polls = 0;
  for (;;) {
    await sleep(pattern.intervalMs ?? 2_000);
    const answer = await call(pattern.resultEndpoint, { [pattern.idField ?? "id"]: jobId });
    polls += 1;
    if (!isOk(answer.status)) return { endpoint: endpointId, outcome: "provider_error", status: answer.status, body: answer.body, polls };
    const state = getPointer(answer.body, pattern.statusPath);
    if (state !== undefined && pattern.doneWhen.includes(String(state))) {
      return { endpoint: endpointId, outcome: "ok", status: answer.status, body: answer.body, polls };
    }
    if (now() >= deadline) return { endpoint: endpointId, outcome: "timeout", status: answer.status, body: answer.body, polls };
  }
}
