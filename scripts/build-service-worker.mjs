import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = join(projectRoot, "src", "infrastructure", "pwa", "service-worker.ts");
const outputPath = join(projectRoot, "public", "sw.js");
const source = await readFile(sourcePath, "utf8");
const result = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2020,
    removeComments: false,
  },
  fileName: sourcePath,
  reportDiagnostics: true,
});
const failures = result.diagnostics?.filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error) ?? [];
if (failures.length) {
  throw new Error(ts.formatDiagnostics(failures, {
    getCanonicalFileName: (fileName) => fileName,
    getCurrentDirectory: () => projectRoot,
    getNewLine: () => "\n",
  }));
}
await writeFile(outputPath, `/* Generated from src/infrastructure/pwa/service-worker.ts. */\n${result.outputText}`, "utf8");
console.log("Service worker generated from typed source");
