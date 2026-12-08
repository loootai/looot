// looot CLI.
//   node src/cli.ts validate
//   node src/cli.ts list
//   node src/cli.ts request <endpoint> '<json input>'   print the request, key hidden, nothing sent
//   node src/cli.ts run <endpoint> '<json input>'       call the provider with your own key from env
import { fileURLToPath } from "node:url";
import { buildRequest, ConnectorError, credentialFor, redact, run } from "./engine.ts";
import { readConnectorFiles, toConnectorSet } from "./load.ts";
import { validateAll } from "./validate.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const [command, endpointId, inputText] = process.argv.slice(2);

function parseInput(text: string | undefined): Record<string, unknown> {
  if (text === undefined) return {};
  const value = JSON.parse(text);
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("input must be a JSON object");
  return value;
}

async function main(): Promise<number> {
  const raw = readConnectorFiles(root);
  if (command === "validate") {
    const errors = validateAll(raw);
    for (const error of errors) console.error(error);
    console.log(errors.length === 0 ? `ok: ${raw.providers.length} providers, ${raw.endpoints.length} endpoints` : `${errors.length} problems`);
    return errors.length === 0 ? 0 : 1;
  }
  const set = toConnectorSet(raw);
  if (command === "list") {
    for (const [id, endpoint] of set.endpoints) console.log(`${id}\t${endpoint.request.method} ${endpoint.request.host}${endpoint.request.path}`);
    return 0;
  }
  if ((command === "request" || command === "run") && endpointId) {
    const input = parseInput(inputText);
    if (command === "request") {
      const provider = set.providers.get(endpointId.split("/")[0]);
      const auth = set.endpoints.get(endpointId)?.auth ?? provider?.auth;
      const placeholder = auth && auth.placement !== "none" ? "YOUR_KEY" : undefined;
      console.log(JSON.stringify(redact(buildRequest(set, endpointId, input, placeholder), placeholder), null, 2));
      return 0;
    }
    const endpoint = set.endpoints.get(endpointId);
    const provider = set.providers.get(endpointId.split("/")[0]);
    if (endpoint && provider) credentialFor(provider, endpoint.auth ?? provider.auth, process.env);
    console.log(JSON.stringify(await run(set, endpointId, input), null, 2));
    return 0;
  }
  console.error("usage: node src/cli.ts validate | list | request <endpoint> '<json>' | run <endpoint> '<json>'");
  return 2;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error instanceof ConnectorError ? `${error.code}: ${error.message}` : (error as Error).message);
    process.exit(1);
  },
);
