"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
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

// scripts/backup.ts
var import_node_path2 = __toESM(require("node:path"));
var import_node_fs2 = __toESM(require("node:fs"));
var import_node_child_process = require("node:child_process");
var import_client = require("@libsql/client");

// src/lib/backupFiles.ts
var NAME = /^(?:baggulrang|timetable)-(\d{4})(\d{2})(\d{2})(?:-(\d{2})(\d{2})(\d{2})?)?\.db$/;
var BACKUP_KEEP = { recentHours: 48, dailyDays: 30, monthlyMonths: 24, minCount: 20 };
function backupTime(name) {
  const m = NAME.exec(name);
  if (!m) return null;
  const [, y, mo, d, h = "0", mi = "0", s = "0"] = m;
  const t = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  return Number.isNaN(t) ? null : t;
}
function backupsToDelete(names, keep = BACKUP_KEEP) {
  const list = names.map((name) => ({ name, t: backupTime(name) })).filter((x) => x.t != null).sort((a, b) => b.t - a.t || b.name.localeCompare(a.name));
  if (list.length <= keep.minCount) return [];
  const ref = list[0].t;
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const month = (t) => new Date(t).toISOString().slice(0, 7);
  const days = [...new Set(list.map((x) => day(x.t)))].slice(0, keep.dailyDays);
  const months = [...new Set(list.map((x) => month(x.t)))].slice(0, keep.monthlyMonths);
  const keepDays = new Set(days);
  const keepMonths = new Set(months);
  const seenDay = /* @__PURE__ */ new Set();
  const seenMonth = /* @__PURE__ */ new Set();
  const out = [];
  for (const { name, t } of list) {
    const d = day(t);
    const m = month(t);
    const keepIt = ref - t <= keep.recentHours * 36e5 || keepDays.has(d) && !seenDay.has(d) || keepMonths.has(m) && !seenMonth.has(m);
    seenDay.add(d);
    seenMonth.add(m);
    if (!keepIt) out.push(name);
  }
  return out;
}
function usbBackupName(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `baggulrang-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.db`;
}
var USB_FOLDER = "\uBC14\uAFC0\uB791 \uBC31\uC5C5";
var USB_STATUS_FILE = "usb-backup.json";

// src/lib/usbBackup.ts
var import_node_fs = __toESM(require("node:fs"));
var import_node_path = __toESM(require("node:path"));
function candidateRoots(dataFile) {
  const override = process.env.BAGGULRANG_USB_ROOTS;
  if (override != null) return override.split(";").map((x) => x.trim()).filter(Boolean);
  if (process.platform !== "win32") return [];
  const skip = /* @__PURE__ */ new Set([import_node_path.default.parse(import_node_path.default.resolve(dataFile)).root.slice(0, 1).toUpperCase(), (process.env.SystemDrive ?? "C:").slice(0, 1).toUpperCase(), "A", "B"]);
  const out = [];
  for (let c = 68; c <= 90; c++) {
    const L = String.fromCharCode(c);
    if (skip.has(L)) continue;
    const root = `${L}:\\`;
    try {
      if (import_node_fs.default.existsSync(root)) out.push(root);
    } catch {
    }
  }
  return out;
}
function space(root) {
  try {
    const s = import_node_fs.default.statfsSync(root);
    return { freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize };
  } catch {
    return { freeBytes: null, totalBytes: null };
  }
}
function listUsbDrives(dataFile) {
  return candidateRoots(dataFile).map((root) => ({ root, ready: isDir(import_node_path.default.join(root, USB_FOLDER)), ...space(root) }));
}
function isDir(p) {
  try {
    return import_node_fs.default.statSync(p).isDirectory();
  } catch {
    return false;
  }
}
function copyBackupTo(root, src, now = /* @__PURE__ */ new Date()) {
  const dir = import_node_path.default.join(root, USB_FOLDER);
  import_node_fs.default.mkdirSync(dir, { recursive: true });
  const target = import_node_path.default.join(dir, usbBackupName(now));
  const tmp = `${target}.tmp`;
  import_node_fs.default.copyFileSync(src, tmp);
  if (import_node_fs.default.statSync(tmp).size !== import_node_fs.default.statSync(src).size) {
    import_node_fs.default.rmSync(tmp, { force: true });
    throw new Error(`${root} \uC5D0 \uB2E4 \uC4F0\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4(\uB0A8\uC740 \uACF5\uAC04\uC744 \uD655\uC778\uD558\uC138\uC694).`);
  }
  import_node_fs.default.renameSync(tmp, target);
  for (const name of backupsToDelete(import_node_fs.default.readdirSync(dir))) import_node_fs.default.rmSync(import_node_path.default.join(dir, name), { force: true });
  return target;
}
function copyToReadyUsb(src, dataFile, now = /* @__PURE__ */ new Date()) {
  const written = [];
  const errors = [];
  for (const d of listUsbDrives(dataFile).filter((x) => x.ready)) {
    try {
      written.push(copyBackupTo(d.root, src, now));
    } catch (e) {
      errors.push(`${d.root}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (written.length) writeUsbStatus(dataFile, { at: now.toISOString(), file: written[written.length - 1] });
  return { written, errors };
}
var statusPath = (dataFile) => import_node_path.default.join(import_node_path.default.dirname(import_node_path.default.resolve(dataFile)), USB_STATUS_FILE);
function writeUsbStatus(dataFile, s) {
  const p = statusPath(dataFile);
  import_node_fs.default.writeFileSync(`${p}.tmp`, JSON.stringify(s));
  import_node_fs.default.renameSync(`${p}.tmp`, p);
}

// scripts/backup.ts
var PARTIAL_KEEP_MS = 10 * 6e4;
async function checkFile(f) {
  const check = (0, import_client.createClient)({ url: "file:" + f.split("\\").join("/") });
  try {
    const r = await check.execute("PRAGMA quick_check");
    if (String(Object.values(r.rows[0])[0]) !== "ok") throw new Error("\uBC31\uC5C5 \uD30C\uC77C \uAC80\uC0AC\uC5D0 \uC2E4\uD328\uD588\uC2B5\uB2C8\uB2E4.");
    await check.execute("select count(*) from settings");
  } finally {
    check.close();
  }
}
function checkInChild(f) {
  const r = (0, import_node_child_process.spawnSync)(process.execPath, [...process.execArgv, process.argv[1], "--check", f], { encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || "").trim() || "\uBC31\uC5C5 \uD30C\uC77C \uAC80\uC0AC\uC5D0 \uC2E4\uD328\uD588\uC2B5\uB2C8\uB2E4.");
}
function moveInto(from, to) {
  for (let i = 0; i < 10; i++) {
    try {
      import_node_fs2.default.renameSync(from, to);
      return;
    } catch (e) {
      const code = e.code;
      if (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES") throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
  }
  import_node_fs2.default.copyFileSync(from, to);
}
function removeQuietly(f) {
  try {
    import_node_fs2.default.rmSync(f, { force: true });
  } catch {
  }
}
async function main() {
  if (process.argv[2] === "--check") {
    await checkFile(process.argv[3]);
    return;
  }
  const file = import_node_path2.default.resolve(process.env.DB_FILE || import_node_path2.default.join(process.cwd(), "data", "timetable.db"));
  const out = process.argv[2];
  if (!out) throw new Error("\uC0AC\uC6A9\uBC95: node scripts/backup.cjs <\uBC31\uC5C5 \uD30C\uC77C \uACBD\uB85C>");
  if (!import_node_fs2.default.existsSync(file)) throw new Error(`DB \uD30C\uC77C\uC774 \uC5C6\uC2B5\uB2C8\uB2E4: ${file}`);
  const target = import_node_path2.default.resolve(out);
  const dir = import_node_path2.default.dirname(target);
  import_node_fs2.default.mkdirSync(dir, { recursive: true });
  for (const n of import_node_fs2.default.readdirSync(dir)) {
    if (!n.endsWith(".partial")) continue;
    try {
      if (Date.now() - import_node_fs2.default.statSync(import_node_path2.default.join(dir, n)).mtimeMs > PARTIAL_KEEP_MS) removeQuietly(import_node_path2.default.join(dir, n));
    } catch {
    }
  }
  const partial = `${target}.partial`;
  const client = (0, import_client.createClient)({ url: "file:" + file.split("\\").join("/") });
  try {
    await client.execute("PRAGMA busy_timeout = 30000");
    await client.execute({ sql: "VACUUM INTO ?", args: [partial] });
    checkInChild(partial);
    moveInto(partial, target);
    try {
      await client.execute({ sql: "update settings set last_backup_at = ? where id = 1", args: [Date.now()] });
    } catch {
    }
  } finally {
    client.close();
    removeQuietly(partial);
  }
  console.log(`\uBC31\uC5C5\uD588\uC2B5\uB2C8\uB2E4: ${target} (${Math.round(import_node_fs2.default.statSync(target).size / 1024)}KB)`);
  if (process.argv.includes("--prune")) {
    const gone = backupsToDelete(import_node_fs2.default.readdirSync(dir)).filter((n) => import_node_path2.default.join(dir, n) !== target);
    for (const n of gone) import_node_fs2.default.rmSync(import_node_path2.default.join(dir, n), { force: true });
    if (gone.length) console.log(`\uC624\uB798\uB41C \uBC31\uC5C5 ${gone.length}\uAC1C\uB97C \uC815\uB9AC\uD588\uC2B5\uB2C8\uB2E4(\uCD5C\uADFC 2\uC77C \uBAA8\uB450 \xB7 30\uC77C\uC740 \uD558\uB8E8 \uD558\uB098 \xB7 \uADF8 \uC804\uC740 \uB2EC\uB9C8\uB2E4 \uD558\uB098 \uB0A8\uAE40).`);
  }
  if (process.argv.includes("--usb")) {
    try {
      const { written, errors } = copyToReadyUsb(target, file);
      for (const w of written) console.log(`USB \uC5D0\uB3C4 \uBCF5\uC0AC\uD588\uC2B5\uB2C8\uB2E4: ${w}`);
      for (const e of errors) console.warn(`USB \uC5D0 \uBCF5\uC0AC\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4: ${e}`);
    } catch (e) {
      console.warn("USB \uBCF5\uC0AC \uC911 \uBB38\uC81C:", e instanceof Error ? e.message : e);
    }
  }
}
main().catch((e) => {
  console.error("\uBC31\uC5C5\uC5D0 \uC2E4\uD328\uD588\uC2B5\uB2C8\uB2E4:", e instanceof Error ? e.message : e);
  process.exit(1);
});
