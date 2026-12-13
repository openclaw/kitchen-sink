import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);

// The published package keeps this owner-specific shim for bundled-plugin
// compatibility, but current OpenClaw marks it reserved rather than public.
const reservedBundledPluginSdkExports = new Set([
  "openclaw/plugin-sdk/codex-mcp-projection",
]);

// These compatibility seams remain available for older plugins but are no
// longer part of the current fixture surface.
const deprecatedPluginSdkExports = new Set(["openclaw/plugin-sdk"]);
const deprecatedPluginRegistrars = new Set(["registerMemoryEmbeddingProvider"]);
const deprecatedManifestContracts = new Set(["memoryEmbeddingProviders"]);
const knownDeprecatedPluginHooks = new Set(["before_agent_start"]);
const legacySyncPluginHooks = ["before_message_write", "tool_result_persist"];

export const registrarProbeExclusions = {
  registerDetachedTaskRuntime:
    "Would replace the host's durable task lifecycle with an isolated in-memory fixture.",
};

// These bundled-plugin convenience barrels existed in published OpenClaw builds
// but were retired from the public package export contract on current main.
const retiredPluginSdkExports = new Set([
  "openclaw/plugin-sdk/bluebubbles",
  "openclaw/plugin-sdk/bluebubbles-policy",
  "openclaw/plugin-sdk/browser-cdp",
  "openclaw/plugin-sdk/browser-config-runtime",
  "openclaw/plugin-sdk/browser-config-support",
  "openclaw/plugin-sdk/browser-control-auth",
  "openclaw/plugin-sdk/browser-node-runtime",
  "openclaw/plugin-sdk/browser-profiles",
  "openclaw/plugin-sdk/browser-security-runtime",
  "openclaw/plugin-sdk/browser-setup-tools",
  "openclaw/plugin-sdk/browser-support",
  "openclaw/plugin-sdk/diagnostics-otel",
  "openclaw/plugin-sdk/diagnostics-prometheus",
  "openclaw/plugin-sdk/diffs",
  "openclaw/plugin-sdk/feishu",
  "openclaw/plugin-sdk/feishu-conversation",
  "openclaw/plugin-sdk/feishu-setup",
  "openclaw/plugin-sdk/github-copilot-login",
  "openclaw/plugin-sdk/github-copilot-token",
  "openclaw/plugin-sdk/googlechat",
  "openclaw/plugin-sdk/googlechat-runtime-shared",
  "openclaw/plugin-sdk/irc",
  "openclaw/plugin-sdk/irc-surface",
  "openclaw/plugin-sdk/line",
  "openclaw/plugin-sdk/line-core",
  "openclaw/plugin-sdk/line-runtime",
  "openclaw/plugin-sdk/line-surface",
  "openclaw/plugin-sdk/llm-task",
  "openclaw/plugin-sdk/matrix",
  "openclaw/plugin-sdk/matrix-helper",
  "openclaw/plugin-sdk/matrix-runtime-heavy",
  "openclaw/plugin-sdk/matrix-runtime-shared",
  "openclaw/plugin-sdk/matrix-runtime-surface",
  "openclaw/plugin-sdk/matrix-surface",
  "openclaw/plugin-sdk/matrix-thread-bindings",
  "openclaw/plugin-sdk/mattermost",
  "openclaw/plugin-sdk/mattermost-policy",
  "openclaw/plugin-sdk/memory-core",
  "openclaw/plugin-sdk/memory-lancedb",
  "openclaw/plugin-sdk/msteams",
  "openclaw/plugin-sdk/nextcloud-talk",
  "openclaw/plugin-sdk/nostr",
  "openclaw/plugin-sdk/opencode",
  "openclaw/plugin-sdk/telegram-command-ui",
  "openclaw/plugin-sdk/thread-ownership",
  "openclaw/plugin-sdk/tlon",
  "openclaw/plugin-sdk/twitch",
  "openclaw/plugin-sdk/voice-call",
  "openclaw/plugin-sdk/volc-model-catalog-shared",
  "openclaw/plugin-sdk/zalo",
  "openclaw/plugin-sdk/zalo-setup",
  "openclaw/plugin-sdk/zalouser",
]);

export function readOpenClawSurface() {
  const packageEntryPath = resolveOpenClawPackageEntry();
  const packageRoot = findPackageRoot(packageEntryPath);
  const packageJsonPath = path.join(packageRoot, "package.json");
  const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"));
  const pluginSdkExports = Object.keys(packageJson.exports ?? {})
    .filter((specifier) => specifier === "./plugin-sdk" || specifier.startsWith("./plugin-sdk/"))
    .map((specifier) => `openclaw/${specifier.slice(2)}`)
    .filter(
      (specifier) =>
        !reservedBundledPluginSdkExports.has(specifier) &&
        !deprecatedPluginSdkExports.has(specifier) &&
        !retiredPluginSdkExports.has(specifier),
    )
    .sort();

  const { fields: registrarNames } = readSurfaceFields(packageRoot, {
    stablePaths: [
      "src/plugins/plugin-api.types.ts",
      "src/plugins/types.ts",
      "dist/plugin-sdk/src/plugins/plugin-api.types.d.ts",
      "dist/plugin-sdk/src/plugins/types.d.ts",
    ],
    fallbackDirs: ["dist/plugin-sdk", "dist"],
    parse: parseApiRegistrarFields,
  });
  const { fields: hookNames, source: hookTypesSource } = readSurfaceFields(packageRoot, {
    stablePaths: ["src/plugins/hook-types.ts", "dist/plugin-sdk/src/plugins/hook-types.d.ts"],
    fallbackDirs: ["dist/plugin-sdk", "dist"],
    parse: parseHookNames,
  });
  const { fields: contractNames } = readSurfaceFields(packageRoot, {
    stablePaths: [
      "src/plugins/manifest-types.ts",
      "src/plugins/manifest.ts",
      "dist/plugin-sdk/src/plugins/manifest-types.d.ts",
      "dist/plugin-sdk/src/plugins/manifest.d.ts",
    ],
    fallbackDirs: ["dist/plugin-sdk", "dist"],
    parse: (source) => parseTypeFields(source, "PluginManifestContracts"),
  });
  const registrars = registrarNames.filter(
    (registrar) => !deprecatedPluginRegistrars.has(registrar),
  );
  const deprecatedPluginHooks = new Set([
    ...knownDeprecatedPluginHooks,
    ...parseDeprecatedHookNames(hookTypesSource),
  ]);
  const hooks = hookNames.filter((hook) => !deprecatedPluginHooks.has(hook));
  const parsedSyncHooks = parseSyncHookNames(hookTypesSource);
  const syncHooks = (parsedSyncHooks.length > 0 ? parsedSyncHooks : legacySyncPluginHooks)
    .filter((hook) => hooks.includes(hook))
    .sort();
  const manifestContracts = contractNames.filter(
    (contract) => !deprecatedManifestContracts.has(contract),
  );

  assertNonEmptySurface(packageJson.version, "registrars", registrars);
  assertNonEmptySurface(packageJson.version, "hooks", hooks);
  assertNonEmptySurface(packageJson.version, "manifest contracts", manifestContracts);

  return {
    packageJsonPath,
    packageVersion: packageJson.version,
    pluginSdkExports,
    registrars,
    runtimeRegistrars: registrars.filter(
      (registrar) => !Object.hasOwn(registrarProbeExclusions, registrar),
    ),
    hooks,
    syncHooks,
    manifestContracts,
  };
}

function resolveOpenClawPackageEntry() {
  const packageRoot = process.env.OPENCLAW_PACKAGE_ROOT;
  if (packageRoot) {
    return path.join(path.resolve(packageRoot), "package.json");
  }
  return require.resolve("openclaw");
}

function findPackageRoot(entryPath) {
  let current = path.dirname(entryPath);
  while (current !== path.dirname(current)) {
    const candidate = path.join(current, "package.json");
    if (existsSync(candidate)) {
      return current;
    }
    current = path.dirname(current);
  }
  throw new Error(`Could not find openclaw package root from ${entryPath}`);
}

function* surfaceFiles(packageRoot, stablePaths, fallbackDirs) {
  for (const relativePath of stablePaths) {
    const filePath = path.join(packageRoot, relativePath);
    if (existsSync(filePath)) {
      yield filePath;
    }
  }
  yield* listDeclarationFiles(packageRoot, fallbackDirs);
}

function readSurfaceFields(packageRoot, { stablePaths, fallbackDirs, parse }) {
  for (const filePath of surfaceFiles(packageRoot, stablePaths, fallbackDirs)) {
    const source = readFileSync(filePath, "utf8");
    const fields = parse(source, filePath);
    if (fields.length > 0) {
      return { source, fields };
    }
  }

  return { source: "", fields: [] };
}

function listDeclarationFiles(packageRoot, relativeDirs) {
  const files = [];
  const seen = new Set();
  for (const relativeDir of relativeDirs) {
    const dir = path.join(packageRoot, relativeDir);
    if (!existsSync(dir)) {
      continue;
    }
    for (const filePath of walkDeclarationFiles(dir)) {
      if (seen.has(filePath)) {
        continue;
      }
      seen.add(filePath);
      files.push(filePath);
    }
  }
  return files.sort();
}

function walkDeclarationFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkDeclarationFiles(entryPath));
    } else if (entry.isFile() && entry.name.endsWith(".d.ts")) {
      files.push(entryPath);
    }
  }
  return files;
}

function parseHookNames(source, filePath) {
  const arrayMatch = source.match(/PLUGIN_HOOK_NAMES[^=]*=\s*\[([\s\S]*?)\]/);
  if (arrayMatch) {
    return unique([...arrayMatch[1].matchAll(/["'`]([a-z0-9_:-]+)["'`]/g)].map((match) => match[1])).sort();
  }
  const declareArrayMatch = source.match(/PLUGIN_HOOK_NAMES[^:]*:\s*readonly\s*\[([\s\S]*?)\]/);
  if (declareArrayMatch) {
    return unique([...declareArrayMatch[1].matchAll(/["'`]([a-z0-9_:-]+)["'`]/g)].map((match) => match[1])).sort();
  }
  if (!/\btype\s+PluginHookName\s*=/.test(source)) {
    return [];
  }
  // The SDK composes its handler map from local and imported types. Only a
  // finite set of string literals proves we resolved the whole set of keys.
  const program = ts.createProgram([filePath], {
    module: ts.ModuleKind.NodeNext,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  });
  const alias = program.getSourceFile(filePath)?.statements.find(
    (node) => ts.isTypeAliasDeclaration(node) && node.name.text === "PluginHookName",
  );
  if (!alias) {
    return [];
  }
  const type = program.getTypeChecker().getTypeFromTypeNode(alias.type);
  const keys = type.isUnion() ? type.types : [type];
  return keys.every((key) => key.isStringLiteral()) ? keys.map((key) => key.value).sort() : [];
}

function parseDeprecatedHookNames(source) {
  const match = source.match(
    /DEPRECATED_PLUGIN_HOOKS[\s\S]*?(?:=|:)\s*\{([\s\S]*?)^\}(?:\s+as\s+const)?/m,
  );
  if (!match) {
    return [];
  }
  const fields = [
    ...match[1].matchAll(/^([ \t]*)(?:readonly\s+)?([a-z0-9_:-]+)\s*:\s*\{/gm),
  ];
  if (fields.length === 0) {
    return [];
  }
  const topLevelIndent = Math.min(...fields.map((field) => field[1].length));
  return unique(
    fields.filter((field) => field[1].length === topLevelIndent).map((field) => field[2]),
  ).sort();
}

function parseSyncHookNames(source) {
  const mapMatch = source.match(
    /(?:export\s+)?(?:declare\s+)?type\s+PluginHookHandlerMap\s*=\s*\{([\s\S]*?)\n\};/,
  );
  if (!mapMatch) {
    return [];
  }
  const fields = [...mapMatch[1].matchAll(/^  ([a-z0-9_:-]+):/gm)];
  return fields
    .filter((field, index) => {
      const start = field.index;
      const end = fields[index + 1]?.index ?? mapMatch[1].length;
      return !mapMatch[1].slice(start, end).includes("Promise<");
    })
    .map((field) => field[1])
    .sort();
}

function parseApiRegistrarFields(source) {
  return parseTypeFields(source, "OpenClawPluginApi")
    .filter((field) => field.startsWith("register"))
    .sort();
}

function parseTypeFields(source, typeName) {
  if (!source.includes(typeName)) {
    return [];
  }
  const sourceFile = ts.createSourceFile(
    "surface.ts",
    source,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TS,
  );
  const declaration = sourceFile.statements.find(
    (statement) => ts.isTypeAliasDeclaration(statement) && statement.name.text === typeName,
  );
  if (!declaration) {
    return [];
  }
  if (!ts.isTypeLiteralNode(declaration.type)) {
    return typeName === "PluginManifestContracts"
      ? parseManifestContractKeys(declaration.type, sourceFile)
      : [];
  }
  return unique(
    declaration.type.members.flatMap((member) => {
      if (!ts.isPropertySignature(member) && !ts.isMethodSignature(member)) {
        return [];
      }
      return ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)
        ? [member.name.text]
        : [];
    }),
  ).sort();
}

function parseManifestContractKeys(type, sourceFile) {
  const isReference = (node, name) =>
    ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName) && node.typeName.text === name;
  if (!isReference(type, "Partial") || type.typeArguments?.length !== 1) {
    return [];
  }
  const record = type.typeArguments[0];
  if (!isReference(record, "Record") || record.typeArguments?.length !== 2) {
    return [];
  }
  const keys = record.typeArguments[0];
  if (!ts.isIndexedAccessTypeNode(keys) || keys.indexType.kind !== ts.SyntaxKind.NumberKeyword) {
    return [];
  }
  const query = ts.isParenthesizedTypeNode(keys.objectType) ? keys.objectType.type : keys.objectType;
  if (!ts.isTypeQueryNode(query) || !ts.isIdentifier(query.exprName)) {
    return [];
  }
  const variable = sourceFile.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((entry) => ts.isIdentifier(entry.name) && entry.name.text === query.exprName.text);
  if (!variable) {
    return [];
  }
  // Published declarations use a readonly tuple; source builds keep the const array.
  const tuple = variable.type && ts.isTypeOperatorNode(variable.type)
    ? variable.type.type
    : variable.type;
  const initializer = variable.initializer && ts.isAsExpression(variable.initializer)
    ? variable.initializer.expression
    : variable.initializer;
  const elements = tuple && ts.isTupleTypeNode(tuple)
    ? tuple.elements.map((element) => ts.isLiteralTypeNode(element) ? element.literal : element)
    : initializer && ts.isArrayLiteralExpression(initializer) ? initializer.elements : [];
  if (!elements.every(ts.isStringLiteral)) {
    return [];
  }
  return unique(elements.map((element) => element.text)).sort();
}

function unique(values) {
  return [...new Set(values)];
}

function assertNonEmptySurface(packageVersion, label, values) {
  if (values.length > 0) {
    return;
  }
  throw new Error(
    `Could not read OpenClaw ${packageVersion} ${label} from package declarations. ` +
      "The package layout may have changed; refusing to generate an empty kitchen-sink surface.",
  );
}
