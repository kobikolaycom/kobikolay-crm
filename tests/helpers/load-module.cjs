const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

// Isolate server actions from Next's request state and external services.
module.exports = function loadModule(file, deps) {
  const source = fs.readFileSync(path.join(__dirname, "../../src", file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const mod = { exports: {} };
  new Function("module", "exports", "require", outputText)(mod, mod.exports, id => {
    if (Object.hasOwn(deps, id)) return deps[id];
    if (id.startsWith("@/")) throw Error("Eksik test bağımlılığı: " + id);
    return require(id);
  });
  return mod.exports;
};
