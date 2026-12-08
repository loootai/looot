// Refuses anything that should never be in this repo: keys, private hosts, real-looking emails,
// and commercial fields. Runs in CI and before every release.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SKIP_DIRS = new Set([".git", "node_modules"]);
const SELF = "scripts/leak-check.ts";

interface Rule {
  name: string;
  pattern: RegExp;
  /** Only files under this prefix. */
  under?: string;
}

// Patterns are assembled from parts so this file does not match itself in other scanners.
const RULES: Rule[] = [
  { name: "private key block", pattern: new RegExp(["-----BEGIN", "[A-Z ]*PRIVATE KEY-----"].join(" ?")) },
  { name: "AWS access key", pattern: /AKIA[0-9A-Z]{16}/ },
  { name: "GitHub token", pattern: /gh[pousr]_[A-Za-z0-9]{30,}/ },
  { name: "Stripe key", pattern: /(sk|rk)_(live|test)_[A-Za-z0-9]{10,}/ },
  { name: "OpenAI style key", pattern: /sk-[A-Za-z0-9_-]{20,}/ },
  { name: "bearer token value", pattern: /Bearer [A-Za-z0-9._-]{20,}/ },
  { name: "JWT", pattern: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { name: "database URL", pattern: /postgres(ql)?:\/\/[^\s"']+/i },
  { name: "private platform name", pattern: new RegExp(["co", "set"].join(""), "i") },
  { name: "hosted database vendor", pattern: new RegExp(["supa", "base"].join(""), "i") },
  { name: "connection pooler", pattern: /pooler/i },
  { name: "internal host", pattern: /\b(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)\b/, under: "connectors/" },
  { name: "email outside example domains", pattern: /[A-Za-z0-9._%+-]+@(?!example\.(com|org|net)\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/ },
  // Checked on parsed connector files only (see connectorTopLevelHits), so schema property names are fine.
  { name: "non-contract field", pattern: /$^/, under: "connectors/" },
];

function walk(dir: string, root: string, out: string[]): void {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, root, out);
    else out.push(relative(root, full));
  }
}

/** The curated-field rule applies to connector top level, not to JSON Schema property names. */
function connectorTopLevelHits(text: string): string[] {
  const hits: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return hits;
  }
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    for (const key of Object.keys(parsed)) {
      if (/^(name|title|displayName|description|summary|capability|category|categories|status|job|price.*|cost.*|margin.*|markup.*|plan|tier|credits?|rate_?card)$/i.test(key)) hits.push(key);
    }
  }
  return hits;
}

export function scan(root: string): string[] {
  const files: string[] = [];
  walk(root, root, files);
  const problems: string[] = [];
  for (const file of files) {
    if (file === SELF) continue;
    const text = readFileSync(join(root, file), "utf8");
    const isConnectorDefinition = /^connectors\/[^/]+\/(provider\.json|endpoints\/[^/]+\.json)$/.test(file);
    for (const rule of RULES) {
      if (rule.under && !file.startsWith(rule.under)) continue;
      if (rule.name === "non-contract field") {
        if (!isConnectorDefinition) continue;
        for (const key of connectorTopLevelHits(text)) problems.push(`${file}: ${rule.name} "${key}" at top level`);
        continue;
      }
      const lines = text.split("\n");
      lines.forEach((line, index) => {
        if (rule.pattern.test(line)) problems.push(`${file}:${index + 1}: ${rule.name}`);
      });
    }
  }
  return [...new Set(problems)];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const problems = scan(root);
  for (const problem of problems) console.error(problem);
  console.log(problems.length === 0 ? "leak-check: clean" : `leak-check: ${problems.length} problems`);
  process.exit(problems.length === 0 ? 0 : 1);
}
