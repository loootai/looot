// Checks every connector before it can merge. The key lists are an allow-list on purpose:
// a field that is not part of the call contract (a price, a name, a status) is refused.
import { checkSchema } from "./jsonschema.ts";
import type { RawConnectorSet } from "./load.ts";
import { parsePointer } from "./pointer.ts";
import type { Auth, Endpoint, JsonSchema, Provider } from "./types.ts";

export const PROVIDER_KEYS = ["$schema", "id", "homepageUrl", "docsUrl", "auth", "credentialEnv", "defaultHeaders"];
export const ENDPOINT_KEYS = ["$schema", "id", "docsUrl", "request", "auth", "async", "timeoutMs", "input", "output"];
const REQUEST_KEYS = ["protocol", "host", "method", "path", "binding"];
const AUTH_KEYS = ["placement", "name", "prefix"];
const BINDING_KEYS = ["path", "query", "header", "body"];
const POLL_KEYS = ["kind", "resultEndpoint", "idPath", "idField", "statusPath", "doneWhen", "intervalMs", "timeoutMs"];
const FIXTURE_KEYS = ["input", "response", "polls"];
const REQUIRED_FIXTURES = ["happy", "provider-error"];
const SECRET_HEADER = /^(authorization|x-api-key|api-key|apikey|x-auth-token|cookie)$/i;

const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
const ENV = /^[A-Z][A-Z0-9_]*$/;

function onlyKeys(where: string, value: unknown, allowed: string[], errors: string[]): void {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    errors.push(`${where}: expected an object`);
    return;
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) errors.push(`${where}: "${key}" is not a connector field (allowed: ${allowed.join(", ")})`);
  }
}

function isPointer(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    return parsePointer(value).length > 0;
  } catch {
    return false;
  }
}

function checkHttpsUrl(where: string, value: unknown, errors: string[]): void {
  if (typeof value !== "string" || !value.startsWith("https://")) errors.push(`${where}: expected an https URL`);
}

function checkAuth(where: string, auth: Auth | undefined, errors: string[]): void {
  if (auth === undefined) {
    errors.push(`${where}: required`);
    return;
  }
  onlyKeys(where, auth, AUTH_KEYS, errors);
  if (!["header", "query", "none"].includes(auth.placement)) errors.push(`${where}.placement: header, query or none`);
  if (auth.placement !== "none" && (typeof auth.name !== "string" || auth.name === "")) errors.push(`${where}.name: required`);
}

function inputHasTopLevel(schema: JsonSchema, pointer: string): boolean {
  const first = parsePointer(pointer)[0];
  return schema.properties?.[first] !== undefined;
}

export function validateProvider(file: string, provider: Provider, dirName: string): string[] {
  const errors: string[] = [];
  onlyKeys(file, provider, PROVIDER_KEYS, errors);
  if (typeof provider.id !== "string" || !SLUG.test(provider.id)) errors.push(`${file}: id must be a lowercase slug`);
  if (provider.id !== dirName) errors.push(`${file}: id "${provider.id}" must match its folder "${dirName}"`);
  checkHttpsUrl(`${file}: homepageUrl`, provider.homepageUrl, errors);
  checkHttpsUrl(`${file}: docsUrl`, provider.docsUrl, errors);
  checkAuth(`${file}: auth`, provider.auth, errors);
  if (provider.auth?.placement !== "none" && (typeof provider.credentialEnv !== "string" || !ENV.test(provider.credentialEnv))) {
    errors.push(`${file}: credentialEnv must be an UPPER_SNAKE env var name`);
  }
  for (const name of Object.keys(provider.defaultHeaders ?? {})) {
    if (SECRET_HEADER.test(name)) errors.push(`${file}: defaultHeaders.${name} looks like a credential; use auth instead`);
  }
  return errors;
}

export function validateEndpoint(file: string, endpoint: Endpoint, providerDir: string, slug: string, allIds: Set<string>): string[] {
  const errors: string[] = [];
  onlyKeys(file, endpoint, ENDPOINT_KEYS, errors);
  if (endpoint.id !== `${providerDir}/${slug}`) errors.push(`${file}: id must be "${providerDir}/${slug}"`);
  checkHttpsUrl(`${file}: docsUrl`, endpoint.docsUrl, errors);
  if (endpoint.auth !== undefined) checkAuth(`${file}: auth`, endpoint.auth, errors);
  if (endpoint.timeoutMs !== undefined && !(Number.isInteger(endpoint.timeoutMs) && endpoint.timeoutMs >= 1_000 && endpoint.timeoutMs <= 120_000)) {
    errors.push(`${file}: timeoutMs must be 1000 to 120000`);
  }

  const request = endpoint.request;
  onlyKeys(`${file}: request`, request, REQUEST_KEYS, errors);
  if (request?.protocol !== "https_json") errors.push(`${file}: request.protocol must be https_json`);
  if (typeof request?.host !== "string" || !HOST.test(request.host)) errors.push(`${file}: request.host must be a bare hostname`);
  if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(request?.method)) errors.push(`${file}: request.method is not an HTTP method`);
  if (typeof request?.path !== "string" || !/^\/[^?#]*$/.test(request.path)) errors.push(`${file}: request.path must start with / and hold no query`);

  if (endpoint.input?.type !== "object") errors.push(`${file}: input must be an object schema`);
  if (endpoint.output === undefined || typeof endpoint.output !== "object") errors.push(`${file}: output schema required`);

  const binding = request?.binding ?? {};
  onlyKeys(`${file}: request.binding`, binding, BINDING_KEYS, errors);
  const placeholders = [...(request?.path ?? "").matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
  for (const name of placeholders) {
    if (binding.path?.[name] === undefined) errors.push(`${file}: path placeholder {${name}} is not bound in binding.path`);
  }
  for (const name of Object.keys(binding.path ?? {})) {
    if (!placeholders.includes(name)) errors.push(`${file}: binding.path.${name} has no {${name}} in request.path`);
  }
  for (const [group, fields] of Object.entries({ path: binding.path, query: binding.query, header: binding.header })) {
    for (const [name, field] of Object.entries(fields ?? {})) {
      if (!isPointer(field.from)) errors.push(`${file}: binding.${group}.${name}.from must be a JSON pointer`);
      else if (endpoint.input?.type === "object" && !inputHasTopLevel(endpoint.input, field.from)) {
        errors.push(`${file}: binding.${group}.${name}.from ${field.from} is not an input property`);
      }
    }
  }
  const body = binding.body ?? { mode: "remaining_object" };
  if (!["remaining_object", "field_root", "none"].includes(body.mode)) errors.push(`${file}: binding.body.mode is unknown`);
  if (["GET", "DELETE"].includes(request?.method) && body.mode !== "none") {
    errors.push(`${file}: a ${request.method} endpoint must bind every input field and set binding.body.mode to "none"`);
  }

  if (endpoint.async !== undefined) {
    const poll = endpoint.async;
    onlyKeys(`${file}: async`, poll, POLL_KEYS, errors);
    if (poll.kind !== "poll") errors.push(`${file}: async.kind must be poll`);
    if (!allIds.has(poll.resultEndpoint)) errors.push(`${file}: async.resultEndpoint ${poll.resultEndpoint} does not exist`);
    for (const key of ["idPath", "statusPath"] as const) if (!isPointer(poll[key])) errors.push(`${file}: async.${key} must be a JSON pointer`);
    if (!Array.isArray(poll.doneWhen) || poll.doneWhen.length === 0) errors.push(`${file}: async.doneWhen needs at least one status`);
  }
  return errors;
}

export function validateAll(raw: RawConnectorSet): string[] {
  const errors: string[] = [];
  const providerIds = new Set<string>();
  for (const { file, value } of raw.providers) {
    const dirName = file.split("/").slice(-2)[0];
    errors.push(...validateProvider(file, value, dirName));
    providerIds.add(value.id);
  }
  const ids = new Set(raw.endpoints.map((item) => item.value.id));
  const endpoints = new Map<string, Endpoint>();
  for (const { file, value, providerDir, slug } of raw.endpoints) {
    errors.push(...validateEndpoint(file, value, providerDir, slug, ids));
    endpoints.set(value.id, value);
  }

  const fixtureNames = new Map<string, Set<string>>();
  for (const { file, value, endpointId, name } of raw.fixtures) {
    const endpoint = endpoints.get(endpointId);
    if (!endpoint) {
      errors.push(`${file}: no endpoint ${endpointId} for this fixture`);
      continue;
    }
    onlyKeys(file, value, FIXTURE_KEYS, errors);
    const seen = fixtureNames.get(endpointId) ?? new Set<string>();
    seen.add(name);
    fixtureNames.set(endpointId, seen);
    errors.push(...checkSchema(endpoint.input, value.input).map((error) => `${file}: input ${error}`));
    if (typeof value.response?.status !== "number") errors.push(`${file}: response.status required`);
    if (name === "happy" && endpoint.async === undefined) {
      errors.push(...checkSchema(endpoint.output, value.response.body).map((error) => `${file}: output ${error}`));
    }
    if (name === "happy" && endpoint.async !== undefined && (value.polls ?? []).length === 0) {
      errors.push(`${file}: an async happy fixture needs polls`);
    }
  }
  for (const id of endpoints.keys()) {
    for (const required of REQUIRED_FIXTURES) {
      if (!fixtureNames.get(id)?.has(required)) errors.push(`${id}: missing fixtures/${id.split("/")[1]}/${required}.json`);
    }
  }
  return errors;
}
