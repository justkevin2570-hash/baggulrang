/**
 * `next build` 결과로 실행 폴더를 만든다(Docker 없이 node 로 실행하는 데 필요한 것만).
 * 실행: node scripts/assemble-runtime.mjs [만들 폴더]   (기본: runtime.new)
 *   npm run build:runtime 이 next build 뒤에 부른다. 서버를 멈추고 runtime 과 바꾸는 일은 scripts/update.ps1 이 한다.
 *
 * 만들어지는 것
 *   server.js, node_modules(필요한 것만), .next      ← .next/standalone
 *   .next/static, public                             ← 화면 파일
 *   drizzle/                                         ← DB 마이그레이션
 *   scripts/migrate.cjs · setup.cjs · backup.cjs · checkdb.cjs     ← DB 스크립트(파일 하나씩으로 묶음)
 *   node_modules/@libsql/<이 PC 종류>                 ← SQLite 프로그램(Next 가 자동으로 챙기지 못함)
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";

const root = process.cwd();
const out = path.resolve(process.argv[2] ?? "runtime.new");
const standalone = path.join(root, ".next", "standalone");
if (!fs.existsSync(path.join(standalone, "server.js"))) {
  console.error("먼저 next build 를 하세요(.next/standalone/server.js 가 없습니다).");
  process.exit(1);
}

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(standalone, out, { recursive: true });
fs.cpSync(path.join(root, ".next", "static"), path.join(out, ".next", "static"), { recursive: true });
fs.cpSync(path.join(root, "public"), path.join(out, "public"), { recursive: true });
fs.cpSync(path.join(root, "drizzle"), path.join(out, "drizzle"), { recursive: true });
// 비밀 값은 프로젝트 폴더의 .env 한 곳에만 둔다(run-server.ps1 이 읽어 넘긴다)
for (const f of fs.readdirSync(out)) if (f.startsWith(".env")) fs.rmSync(path.join(out, f));
// 개발용 DB 가 딸려 들어왔으면 뺀다(학교 PC 의 DB 는 C:\BaggulrangData)
fs.rmSync(path.join(out, "data"), { recursive: true, force: true });

const libsqlDir = path.join(root, "node_modules", "@libsql");
const natives = fs.readdirSync(libsqlDir).filter((d) => /^(win32|linux|darwin)-/.test(d));
if (!natives.length) {
  console.error("SQLite 프로그램(@libsql/win32-x64-msvc 등)이 node_modules 에 없습니다. npm ci 를 다시 하세요.");
  process.exit(1);
}
for (const d of natives) fs.cpSync(path.join(libsqlDir, d), path.join(out, "node_modules", "@libsql", d), { recursive: true });

await build({
  entryPoints: ["scripts/migrate.ts", "scripts/setup.ts", "scripts/backup.ts", "scripts/checkdb.ts"].map((f) => path.join(root, f)),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  conditions: ["react-server"],
  external: ["@libsql/client", "libsql"],
  outdir: path.join(out, "scripts"),
  outExtension: { ".js": ".cjs" },
  logLevel: "warning",
});

// 이름표: 어느 커밋으로 만들었는지(업데이트가 '이미 최신인지', 'GitHub 이 만든 것이 이 코드와 맞는지' 볼 때 쓴다)
function commitOf() {
  if (/^[0-9a-f]{40}$/.test(process.env.GITHUB_SHA ?? "")) return process.env.GITHUB_SHA;
  try {
    const c = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    if (/^[0-9a-f]{40}$/.test(c)) return c;
  } catch {}
  // GitHub 내려받기 ZIP(git archive)에는 scripts/COMMIT.txt 에 커밋이 적혀 있다
  try {
    const c = fs.readFileSync(path.join(root, "scripts", "COMMIT.txt"), "utf8").trim();
    if (/^[0-9a-f]{40}$/.test(c)) return c;
  } catch {}
  return "";
}
fs.writeFileSync(path.join(out, "BUILD.txt"), `만든 때: ${new Date().toISOString()}\ncommit: ${commitOf()}\n`);
console.log(`실행 폴더를 만들었습니다: ${out}`);
