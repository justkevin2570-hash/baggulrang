/**
 * 학교 밖 보기 사이트의 아이콘: 앱과 같은 그림을 함께 올려, 브라우저 탭·홈 화면에 'G' 같은 기본 글자 대신 나오게.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { OUTSIDE_ICONS } from "@/lib/outsideView/icons";
import { VIEWER_HTML } from "@/lib/outsideView/viewer";

vi.mock("server-only", () => ({}));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bg-icons-"));
process.env.DB_FILE = path.join(dir, "t.db");

beforeAll(async () => {
  const m = await import("@/db");
  await m.dbReady;
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  await m.client.execute("PRAGMA foreign_keys = OFF");
  await migrate(m.db as never, { migrationsFolder: "./drizzle" });
});

describe("학교 밖 보기 아이콘", () => {
  it("아이콘이 앱의 원본 그림과 같다(원본을 바꾸면 icons.ts 도 다시 만들어야 함)", () => {
    const src: Record<string, string> = {
      "favicon.ico": "src/app/favicon.ico",
      "apple-touch-icon.png": "public/apple-touch-icon.png",
      "icon-192.png": "public/icon-192.png",
      "icon-square-192.png": "public/icon-square-192.png",
      "icon-maskable-512.png": "public/icon-maskable-512.png",
    };
    for (const [name, file] of Object.entries(src)) expect((OUTSIDE_ICONS[name] as { base64: string }).base64).toBe(fs.readFileSync(file).toString("base64"));
    expect(OUTSIDE_ICONS["icon.svg"]).toBe(fs.readFileSync("public/icon.svg", "utf8"));
  });

  it("보기 화면이 아이콘·홈 화면 정보를 가리킨다(상대 주소)", () => {
    expect(VIEWER_HTML).toContain('<link rel="icon" href="favicon.ico"');
    expect(VIEWER_HTML).toContain('<link rel="icon" type="image/png" sizes="192x192" href="icon-square-192.png">');
    expect(VIEWER_HTML).toContain('<link rel="apple-touch-icon" href="apple-touch-icon.png">');
    expect(VIEWER_HTML).toContain('<link rel="manifest" href="manifest.webmanifest">');
  });

  it("올릴 때 그림은 blob(base64)으로, 나머지는 글자로 한 커밋에 넣는다", async () => {
    fs.writeFileSync(path.join(dir, "outside-view.json"), JSON.stringify({ org: "o", repo: "r", branch: "main", token: "github_pat_x", url: "https://o.github.io/r/", createdAt: "2027-01-01" }));
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: { body?: string }) => {
      const body = init.body ? JSON.parse(init.body) : null;
      calls.push({ url, body });
      return new Response(JSON.stringify({ sha: `sha${calls.length}` }), { status: 200 });
    });
    const { uploadIfNeeded } = await import("@/lib/server/outsideView");
    expect(await uploadIfNeeded(true)).toBe(true);
    vi.unstubAllGlobals();
    const blobs = calls.filter((c) => c.url.endsWith("/git/blobs"));
    expect(blobs.length).toBe(5);
    expect(blobs.every((b) => (b.body as { encoding: string }).encoding === "base64")).toBe(true);
    const tree = (calls.find((c) => c.url.endsWith("/git/trees"))!.body as { tree: { path: string; sha?: string; content?: string }[] }).tree;
    const byPath = new Map(tree.map((t) => [t.path, t]));
    for (const p of ["favicon.ico", "apple-touch-icon.png", "icon-192.png", "icon-square-192.png", "icon-maskable-512.png"]) expect(byPath.get(p)?.sha).toMatch(/^sha/);
    expect(byPath.get("icon.svg")?.content).toContain("<svg");
    const manifest = JSON.parse(byPath.get("manifest.webmanifest")!.content!);
    expect(manifest.name).toBe("바꿀랑 시간표");
    expect(manifest.icons[0].src).toBe("icon-192.png");
    expect(byPath.has("index.html") && byPath.has("data.json")).toBe(true);
  });
});
