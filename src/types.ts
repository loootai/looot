// Public connector format. A connector says how to call one provider's API and nothing else.
// Names, descriptions, job mapping, prices and status live on the looot platform, not here.

export type Scalar = string | number | boolean;

export interface JsonSchema {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  additionalProperties?: boolean;
  format?: string;
  description?: string;
  default?: unknown;
}

export type AuthPlacement = "header" | "query" | "none";

export interface Auth {
  placement: AuthPlacement;
  /** Header or query parameter name. Required unless placement is "none". */
  name?: string;
  /** Text put before the key in a header, for example "Bearer ". */
  prefix?: string;
}

export interface Provider {
  id: string;
  homepageUrl: string;
  docsUrl: string;
  auth: Auth;
  /** Environment variable the local runner reads the key from, for example EXA_API_KEY. */
  credentialEnv?: string;
  /** Headers sent on every call to this provider. Never a credential. */
  defaultHeaders?: Record<string, string>;
}

export interface BoundField {
  /** JSON pointer into the input, for example "/domain". */
  from: string;
  /** Sent when the caller leaves the field out. */
  default?: Scalar;
}

export interface QueryField extends BoundField {
  /** How an array value is written: scalar (one value), repeat (a=1&a=2), csv (a=1,2), json. */
  encoding?: "scalar" | "repeat" | "csv" | "json";
}

export type BodyBinding =
  | { mode: "remaining_object"; fixed?: Record<string, Scalar> }
  | { mode: "field_root"; from: string }
  | { mode: "none" };

export interface Binding {
  path?: Record<string, BoundField>;
  query?: Record<string, QueryField>;
  header?: Record<string, BoundField>;
  /** Input fields not bound above. Default: every remaining field becomes one JSON object body. */
  body?: BodyBinding;
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface RequestSpec {
  protocol: "https_json";
  host: string;
  method: HttpMethod;
  /** Path with {name} placeholders, each bound in binding.path. */
  path: string;
  binding?: Binding;
}

/** Submit now, read later: the submit answer holds an id, a second endpoint reads the result. */
export interface PollPattern {
  kind: "poll";
  resultEndpoint: string;
  idPath: string;
  idField?: string;
  statusPath: string;
  doneWhen: string[];
  intervalMs?: number;
  timeoutMs?: number;
}

export interface Endpoint {
  id: string;
  docsUrl: string;
  request: RequestSpec;
  /** Overrides the provider's auth for this endpoint only. */
  auth?: Auth;
  async?: PollPattern;
  timeoutMs?: number;
  input: JsonSchema;
  /** The provider's raw answer, unchanged. */
  output: JsonSchema;
}

export interface FixtureResponse {
  status: number;
  body: unknown;
}

export interface Fixture {
  input: Record<string, unknown>;
  response: FixtureResponse;
  /** Poll answers in order, for async endpoints. */
  polls?: FixtureResponse[];
}

export interface Connector {
  provider: Provider;
  endpoints: Map<string, { endpoint: Endpoint; fixtures: Map<string, Fixture> }>;
}

export interface ConnectorSet {
  providers: Map<string, Provider>;
  endpoints: Map<string, Endpoint>;
  fixtures: Map<string, Map<string, Fixture>>;
}
