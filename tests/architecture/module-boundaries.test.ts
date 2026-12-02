import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import ts from "typescript"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const sourceRoots = ["app", "components", "features", "hooks", "lib", "workers"]
const config = ts.readConfigFile(join(root, "tsconfig.json"), ts.sys.readFile)
assert.equal(config.error, undefined, "tsconfig.json must be readable")
const compiler = ts.convertCompilerOptionsFromJson(config.config.compilerOptions, root)
assert.equal(compiler.errors.length, 0, "tsconfig compiler options must be valid")
const cache = ts.createModuleResolutionCache(root, (path) => path, compiler.options)

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? sourceFiles(path) : /\.(ts|tsx)$/.test(path) ? [path] : []
  })
}

type Dependency = { specifier: string; target?: string }

function dependencies(path: string): Dependency[] {
  const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true)
  const imports: string[] = []
  function visit(node: ts.Node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      imports.push(node.moduleSpecifier.text)
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
      imports.push(node.arguments[0].text)
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      imports.push(node.argument.literal.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return imports.map((specifier) => {
    if (!specifier.startsWith("@/") && !specifier.startsWith(".")) return { specifier }
    if (specifier.endsWith(".css")) {
      const asset = specifier.startsWith("@/") ? resolve(root, specifier.slice(2)) : resolve(dirname(path), specifier)
      return { specifier, target: existsSync(asset) ? relative(root, asset).replaceAll("\\", "/") : undefined }
    }
    const resolved = ts.resolveModuleName(specifier, path, compiler.options, ts.sys, cache).resolvedModule
    return { specifier, target: resolved ? relative(root, resolved.resolvedFileName).replaceAll("\\", "/") : undefined }
  })
}

const graph = new Map(sourceRoots.flatMap((directory) => sourceFiles(join(root, directory))).map((path) => [relative(root, path).replaceAll("\\", "/"), dependencies(path)]))

test("local static, type and dynamic imports resolve after file moves", () => {
  const failures: string[] = []
  for (const [path, imports] of graph) {
    for (const { specifier, target } of imports) {
      if ((specifier.startsWith("@/") || specifier.startsWith(".")) && !target) failures.push(`${path} → ${specifier}`)
    }
  }
  assert.deepEqual(failures, [])
})

test("shared modules do not depend on tool features or app composition", () => {
  const failures: string[] = []
  for (const [path, imports] of graph) {
    if (!/^(components|hooks|lib|workers)\//.test(path)) continue
    for (const { target } of imports) {
      if (!target) continue
      const forbidden = path.startsWith("workers/")
        ? !target.startsWith("lib/document-runtime/")
        : /^(app|features|workers)\//.test(target)
      if (forbidden) failures.push(`${path} → ${target}`)
    }
  }
  assert.deepEqual(failures, [])
})

test("features own their internals and do not import another feature's implementation", () => {
  const failures: string[] = []
  for (const [path, imports] of graph) {
    if (!path.startsWith("features/")) continue
    const owner = path.split("/")[1]
    for (const { target } of imports) {
      if (!target) continue
      // Workflow Studio chains the other tools, so it may use their engines and models (never their screens).
      const composesTool = owner === "workflows" && /^features\/[^/]+\/(model|lib)\//.test(target)
      const crossesFeature = target.startsWith("features/") && target.split("/")[1] !== owner && !composesTool
      const bypassesRuntime = /^(app|workers)\//.test(target) || /^lib\/document-runtime\/(engines|operations)\//.test(target)
      if (crossesFeature || bypassesRuntime) failures.push(`${path} → ${target}`)
    }
  }
  assert.deepEqual(failures, [])
})

test("domain models, runtime and worker code stay independent of React and screen effects", () => {
  const failures: string[] = []
  for (const [path, imports] of graph) {
    if (!path.startsWith("lib/document-runtime/") && !path.startsWith("workers/") && !/^features\/[^/]+\/model\//.test(path)) continue
    for (const { specifier, target } of imports) {
      const isUiPackage = /^(react|react-dom|react-icons|next|next-themes)(\/|$)/.test(specifier) || specifier === "sonner"
      const isUiModule = target && /^(components|hooks|app)\//.test(target)
      const isFeatureUi = target && /^features\/[^/]+\/(components|hooks)\//.test(target)
      if (isUiPackage || isUiModule || isFeatureUi) failures.push(`${path} → ${specifier}`)
    }
  }
  assert.deepEqual(failures, [])
})

test("the local source import graph contains no dependency cycles", () => {
  const complete = new Set<string>()
  const active = new Set<string>()
  function visit(path: string, trail: string[]) {
    assert.ok(!active.has(path), `Import cycle: ${[...trail, path].join(" → ")}`)
    if (complete.has(path)) return
    active.add(path)
    for (const { target } of graph.get(path) ?? []) if (target && graph.has(target)) visit(target, [...trail, path])
    active.delete(path)
    complete.add(path)
  }
  for (const path of graph.keys()) visit(path, [])
})
