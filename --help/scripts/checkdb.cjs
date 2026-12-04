"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// scripts/checkdb.ts
var checkdb_exports = {};
__export(checkdb_exports, {
  checkDb: () => checkDb
});
module.exports = __toCommonJS(checkdb_exports);
var import_node_fs = __toESM(require("node:fs"));
var import_node_path = __toESM(require("node:path"));
var import_client = require("@libsql/client");
async function checkDb(file) {
  try {
    const fd = import_node_fs.default.openSync(file, "r");
    const head = Buffer.alloc(16);
    try {
      import_node_fs.default.readSync(fd, head, 0, 16, 0);
    } finally {
      import_node_fs.default.closeSync(fd);
    }
    if (head.toString("latin1", 0, 15) !== "SQLite format 3") return "SQLite \uD30C\uC77C\uC774 \uC544\uB2D9\uB2C8\uB2E4";
    const c = (0, import_client.createClient)({ url: "file:" + import_node_path.default.resolve(file).split("\\").join("/") });
    try {
      const r = await c.execute("PRAGMA integrity_check");
      const v = String(Object.values(r.rows[0] ?? {})[0] ?? "");
      if (v !== "ok") return `\uAC80\uC0AC \uC2E4\uD328(${v.slice(0, 80)})`;
      await c.execute("select count(*) from settings");
      return null;
    } finally {
      c.close();
    }
  } catch (e) {
    return e instanceof Error ? e.message.split("\n")[0] : String(e);
  }
}
async function main() {
  const files = process.argv.slice(2);
  for (const [i, f] of files.entries()) {
    const bad = await checkDb(f);
    if (!bad) {
      console.log(`good ${i}`);
      return;
    }
    console.log(`bad ${i}`);
  }
  process.exitCode = 1;
}
if (process.argv[1] && /checkdb\.(c?js|ts)$/.test(process.argv[1])) void main();
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  checkDb
});
