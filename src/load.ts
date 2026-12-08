// Reads connectors/<provider>/provider.json, endpoints/<slug>.json and fixtures/<slug>/<case>.json.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ConnectorSet, Endpoint, Fixture, Provider } from "./types.ts";

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file}: ${(error as Error).message}`);
  }
}

function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
}

export interface LoadedFile<T> {
  file: string;
  value: T;
}

export interface RawConnectorSet {
  providers: LoadedFile<Provider>[];
  endpoints: (LoadedFile<Endpoint> & { providerDir: string; slug: string })[];
  fixtures: (LoadedFile<Fixture> & { endpointId: string; name: string })[];
}

export function readConnectorFiles(root: string): RawConnectorSet {
  const raw: RawConnectorSet = { providers: [], endpoints: [], fixtures: [] };
  const connectorsDir = join(root, "connectors");
  for (const providerDir of readdirSync(connectorsDir).sort()) {
    const dir = join(connectorsDir, providerDir);
    if (!statSync(dir).isDirectory()) continue;
    const providerFile = join(dir, "provider.json");
    raw.providers.push({ file: providerFile, value: readJson(providerFile) as Provider });
    for (const name of jsonFiles(join(dir, "endpoints"))) {
      const file = join(dir, "endpoints", name);
      raw.endpoints.push({ file, value: readJson(file) as Endpoint, providerDir, slug: name.slice(0, -5) });
    }
    const fixturesDir = join(dir, "fixtures");
    if (!existsSync(fixturesDir)) continue;
    for (const slug of readdirSync(fixturesDir).sort()) {
      for (const name of jsonFiles(join(fixturesDir, slug))) {
        const file = join(fixturesDir, slug, name);
        raw.fixtures.push({ file, value: readJson(file) as Fixture, endpointId: `${providerDir}/${slug}`, name: name.slice(0, -5) });
      }
    }
  }
  return raw;
}

export function toConnectorSet(raw: RawConnectorSet): ConnectorSet {
  const set: ConnectorSet = { providers: new Map(), endpoints: new Map(), fixtures: new Map() };
  for (const { value } of raw.providers) set.providers.set(value.id, value);
  for (const { value } of raw.endpoints) set.endpoints.set(value.id, value);
  for (const fixture of raw.fixtures) {
    const byName = set.fixtures.get(fixture.endpointId) ?? new Map<string, Fixture>();
    byName.set(fixture.name, fixture.value);
    set.fixtures.set(fixture.endpointId, byName);
  }
  return set;
}

export function loadConnectors(root: string): ConnectorSet {
  return toConnectorSet(readConnectorFiles(root));
}
