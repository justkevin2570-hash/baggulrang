/**
 * 학교 밖 보기: 실명·복무를 뺀 시간표 사본을 학교 GitHub 조직의 공개 저장소(GitHub Pages)에 올린다.
 *
 *  - 설정(조직·저장소·열쇠)은 DB 옆 파일 outside-view.json 에만 둔다. DB·백업·화면에는 열쇠가 없다.
 *  - 서버가 켜져 있는 동안 90초마다 사본을 만들어 보고, 바뀌었으면(또는 하루가 지났으면) 올린다.
 *  - 올릴 때마다 이전 기록 없이 새로 덮어쓴다(부모 없는 커밋 + 강제 이동): 저장소에 지난 시간표가 쌓이지 않는다.
 */
import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DB_FILE } from "@/db";
import { getMaster } from "./data";
import { loadDays } from "./views";
import { syncPublicNames } from "./publicNames";
import { addDays, dayPlanOf, schoolDaysOfWeek, todayKST, weekStart } from "@/lib/timetable/dates";
import { buildPublicSnapshot, type PublicSnapshot } from "@/lib/outsideView/snapshot";
import { VIEWER_HTML } from "@/lib/outsideView/viewer";
import { OUTSIDE_ICONS } from "@/lib/outsideView/icons";
import { josa } from "@/lib/josa";

/* ───────── 설정 파일 ───────── */

export type OutsideConfig = {
  org: string;
  repo: string;
  branch: string;
  token: string;
  url: string;
  createdAt: string;
  lastUploadAt?: string;
  lastHash?: string;
  lastError?: string;
  lastErrorAt?: string;
  failures?: number;
  /** 열쇠 만료일(GitHub 가 알려 줌, "2027-03-01") */
  tokenExpiresAt?: string | null;
};

/** 화면에 보여 줄 상태(열쇠는 빼고) */
export type OutsideStatus = Omit<OutsideConfig, "token" | "lastHash"> & { expiresInDays: number | null };

const CONFIG_FILE = () => path.join(path.dirname(DB_FILE), "outside-view.json");

export function readConfig(): OutsideConfig | null {
  try {
    const c = JSON.parse(fs.readFileSync(CONFIG_FILE(), "utf8")) as OutsideConfig;
    return c.org && c.repo && c.token ? c : null;
  } catch {
    return null;
  }
}

function writeConfig(c: OutsideConfig | null) {
  const file = CONFIG_FILE();
  if (!c) {
    fs.rmSync(file, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(c, null, 2), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, file);
}

function patchConfig(p: Partial<OutsideConfig>) {
  const c = readConfig();
  if (c) writeConfig({ ...c, ...p });
}

export function outsideStatus(): OutsideStatus | null {
  const c = readConfig();
  if (!c) return null;
  const { token: _t, lastHash: _h, ...rest } = c;
  void _t;
  void _h;
  const expiresInDays = c.tokenExpiresAt ? Math.floor((Date.parse(`${c.tokenExpiresAt}T00:00:00+09:00`) - Date.now()) / 86_400_000) : null;
  return { ...rest, expiresInDays };
}

/* ───────── 사본 만들기 ───────── */

/** 지난주 + 이번 주 + 앞으로 4주(월~금) */
export function snapshotDates(today = todayKST()): string[] {
  const mon = weekStart(today);
  return [-1, 0, 1, 2, 3, 4].flatMap((w) => schoolDaysOfWeek(addDays(mon, 7 * w)));
}

export async function buildSnapshotNow(now = new Date()): Promise<PublicSnapshot> {
  await syncPublicNames();
  const today = todayKST(now);
  const dates = snapshotDates(today);
  // 복무(absences)는 loadDays 가 함께 읽지만 사본에는 넘기지 않는다
  const w = await loadDays(dates);
  const m = await getMaster();
  return buildPublicSnapshot({
    generatedAt: now.toISOString(),
    today,
    dates,
    periodsPerDay: m.engineSettings.periodsPerDay,
    periods: m.periods.map((p) => ({ number: p.number, startTime: p.startTime })),
    teachers: m.teachers.map((t) => ({ id: t.id, name: t.name, active: t.active, publicName: t.publicName })),
    classes: m.classes.map((c) => ({ id: c.id, grade: c.grade, number: c.number })),
    lessons: m.lessons.map((l) => ({ id: l.id, displayClassId: l.displayClassId, groupName: l.groupName, weekday: l.weekday, period: l.period, subjectId: l.subjectId })),
    subjectName: (id) => m.subjectById.get(id)?.name ?? "",
    subjectLabel: (id) => m.subjectById.get(id)?.shortName?.trim() ?? "",
    roomName: (id) => m.roomById.get(id)?.name,
    occs: w.occs,
    ghosts: w.ghosts,
    events: w.events.map((e) => ({ ...e, note: null, createdBy: null, createdByName: null })),
    dayPlan: dayPlanOf,
  });
}

/** 만든 때만 다른 사본은 같은 것으로 본다 */
/** 올린 것이 같은지 보는 값: 시간표 자료와 보기 화면(index.html)을 함께. 업데이트로 화면만 바뀌어도 다시 올린다 */
const hashOf = (s: PublicSnapshot) => crypto.createHash("sha256").update(JSON.stringify({ ...s, at: "" })).update(VIEWER_HTML).update(SITE_MANIFEST).update(JSON.stringify(OUTSIDE_ICONS)).digest("hex");

/* ───────── GitHub ───────── */

export class GitHubError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}

type Gh = { json: any; headers: Headers }; // eslint-disable-line @typescript-eslint/no-explicit-any

async function gh(token: string, method: string, url: string, body?: unknown): Promise<Gh> {
  let res: Response;
  try {
    res = await fetch(`https://api.github.com${url}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "baggulrang",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new GitHubError("GitHub에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.");
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const msg = (json as { message?: string } | null)?.message ?? res.statusText;
    throw new GitHubError(explain(res.status, msg, url), res.status);
  }
  return { json, headers: res.headers };
}

/** GitHub 오류를 쉬운 말로 */
function explain(status: number, msg: string, url: string): string {
  if (status === 401) return "열쇠가 맞지 않거나 만료되었습니다. 새 열쇠를 만들어 넣어 주세요.";
  if (status === 403 && /approv|pending/i.test(msg)) return "조직이 아직 이 열쇠를 승인하지 않았습니다. 조직 설정에서 승인해 주세요.";
  if (status === 403 || (status === 404 && url.startsWith("/orgs/")))
    return `열쇠에 필요한 권한이 없습니다(조직 선택, Administration·Contents·Pages 읽기·쓰기를 확인해 주세요). [${status} ${msg}]`;
  if (status === 404) return `GitHub에서 찾지 못했습니다(조직·저장소 이름과 열쇠 권한을 확인해 주세요). [${msg}]`;
  if (status === 422) return `GitHub가 요청을 받지 않았습니다. [${msg}]`;
  return `GitHub 오류 ${status}: ${msg}`;
}

/** "2027-03-01 00:00:00 +0900" → "2027-03-01"(한국 날짜) */
function expiryOf(h: Headers): string | null | undefined {
  const v = h.get("github-authentication-token-expiration");
  if (!v) return null;
  const t = Date.parse(v.replace(" ", "T").replace(/ ([+-]\d\d)(\d\d)$/, "$1:$2"));
  return Number.isNaN(t) ? undefined : todayKST(new Date(t));
}

const enc = encodeURIComponent;

/** 파일들을 이전 기록 없이 올린다(부모 없는 커밋으로 가지를 덮어씀) */
async function pushFiles(c: Pick<OutsideConfig, "org" | "repo" | "branch" | "token">, files: Record<string, SiteFile>, message: string) {
  const base = `/repos/${enc(c.org)}/${enc(c.repo)}`;
  const entries = [];
  for (const [p, f] of Object.entries(files)) {
    if (typeof f === "string") entries.push({ path: p, mode: "100644", type: "blob", content: f });
    else {
      // 그림 파일은 글자로 넣을 수 없어 먼저 blob 으로 올린다
      const blob = await gh(c.token, "POST", `${base}/git/blobs`, { content: f.base64, encoding: "base64" });
      entries.push({ path: p, mode: "100644", type: "blob", sha: blob.json.sha });
    }
  }
  const tree = await gh(c.token, "POST", `${base}/git/trees`, { tree: entries });
  const commit = await gh(c.token, "POST", `${base}/git/commits`, { message, tree: tree.json.sha, parents: [] });
  await gh(c.token, "PATCH", `${base}/git/refs/heads/${enc(c.branch)}`, { sha: commit.json.sha, force: true });
  return commit;
}

/** 올릴 파일: 글자, 또는 그림(base64) */
type SiteFile = string | { base64: string };

/** 홈 화면에 추가할 때 쓰는 이름·아이콘(사이트 주소 아래 어디서든 열리게 모두 상대 주소) */
const SITE_MANIFEST = JSON.stringify({
  name: "바꿀랑 시간표",
  short_name: "바꿀랑",
  lang: "ko",
  start_url: "./",
  scope: "./",
  display: "standalone",
  background_color: "#f5f5f1",
  theme_color: "#FF6F61",
  icons: [
    { src: "icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "icon.svg", sizes: "any", type: "image/svg+xml" },
    { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
});

function siteFiles(s: PublicSnapshot): Record<string, SiteFile> {
  return {
    ...OUTSIDE_ICONS,
    "manifest.webmanifest": SITE_MANIFEST,
    "index.html": VIEWER_HTML,
    "data.json": JSON.stringify(s),
    ".nojekyll": "\n",
    "robots.txt": "User-agent: *\nDisallow: /\n",
  };
}

/* ───────── 켜기·끄기·올리기 ───────── */

const ORG_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;

/**
 * 켜기: 열쇠 확인 → 저장소 만들기 → 올리기 → Pages 켜기.
 * @returns 볼 주소
 */
export async function enableOutsideView(orgRaw: string, tokenRaw: string): Promise<string> {
  const org = orgRaw.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\/.*$/, "");
  const token = tokenRaw.trim();
  if (!ORG_RE.test(org)) throw new GitHubError("조직 이름이 올바르지 않습니다(영문·숫자·- 만).");
  if (!/^(github_pat_|ghp_)[A-Za-z0-9_]+$/.test(token)) throw new GitHubError("열쇠 형식이 올바르지 않습니다. github_pat_로 시작하는 글자 전체를 붙여 넣어 주세요.");
  if (readConfig()) throw new GitHubError("이미 켜져 있습니다. 먼저 끄거나 열쇠만 바꿔 주세요.");

  // 어느 단계에서 막혔는지 알려 준다(조직을 못 찾음 / 저장소를 못 만듦). 승인 대기는 그 문구 그대로
  const step = <T,>(p: Promise<T>, message: string) =>
    p.catch((e) => {
      if (e instanceof GitHubError && (e.status === 403 || e.status === 404) && !/승인/.test(e.message)) throw new GitHubError(`${message} [${e.status}]`, e.status);
      throw e;
    });
  const orgRes = await step(
    gh(token, "GET", `/orgs/${enc(org)}`),
    `조직 ${josa(`'${org}'`, "을/를")} 찾지 못했습니다. 조직 이름 칸에는 조직 주소 github.com/○○○의 ○○○를 적어 주세요(열쇠 이름이 아님). 열쇠의 Resource owner가 그 조직인지도 확인해 주세요.`,
  );
  const login: string = orgRes.json.login ?? org;
  const tokenExpiresAt = expiryOf(orgRes.headers) ?? null;

  const repo = `baggulrang-view-${crypto.randomBytes(3).toString("hex")}`;
  const created = await step(gh(token, "POST", `/orgs/${enc(login)}/repos`, {
    name: repo,
    description: "바꿀랑 시간표(학교 밖 보기). 바꿀랑이 자동으로 올립니다.",
    private: false,
    auto_init: true,
    has_issues: false,
    has_projects: false,
    has_wiki: false,
  }), `이 열쇠로 조직 '${login}'에 저장소를 만들 수 없습니다. 열쇠의 Resource owner가 '${login}'인지, Administration·Contents·Pages가 모두 Read and write인지 확인해 주세요.`);
  const branch: string = created.json.default_branch ?? "main";
  const base = { org: login, repo, branch, token };
  const snap = await buildSnapshotNow();
  // 저장소를 막 만든 직후에는 git 자료가 늦게 준비될 수 있어 몇 번 다시 해 본다
  for (let i = 0; ; i++) {
    try {
      await pushFiles(base, siteFiles(snap), "바꿀랑 시간표");
      break;
    } catch (e) {
      if (i >= 4 || !(e instanceof GitHubError) || (e.status !== 404 && e.status !== 409 && e.status !== 422)) throw e;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  let url = `https://${login.toLowerCase()}.github.io/${repo}/`;
  try {
    const pages = await gh(token, "POST", `/repos/${enc(login)}/${enc(repo)}/pages`, { build_type: "legacy", source: { branch, path: "/" } });
    if (typeof pages.json?.html_url === "string") url = pages.json.html_url.endsWith("/") ? pages.json.html_url : `${pages.json.html_url}/`;
  } catch (e) {
    if (!(e instanceof GitHubError && e.status === 409)) throw e; // 409: 이미 켜져 있음
  }
  writeConfig({ ...base, url, createdAt: new Date().toISOString(), lastUploadAt: new Date().toISOString(), lastHash: hashOf(snap), tokenExpiresAt, failures: 0 });
  return url;
}

/** 열쇠만 바꾸기(만료 등) */
export async function replaceToken(tokenRaw: string) {
  const c = readConfig();
  if (!c) throw new GitHubError("학교 밖 보기가 꺼져 있습니다.");
  const token = tokenRaw.trim();
  if (!/^(github_pat_|ghp_)[A-Za-z0-9_]+$/.test(token)) throw new GitHubError("열쇠 형식이 올바르지 않습니다. github_pat_로 시작하는 글자 전체를 붙여 넣어 주세요.");
  const r = await gh(token, "GET", `/repos/${enc(c.org)}/${enc(c.repo)}`);
  if (r.json?.permissions && !r.json.permissions.push) throw new GitHubError("이 열쇠로는 저장소에 올릴 수 없습니다(Contents 쓰기 권한).");
  writeConfig({ ...c, token, tokenExpiresAt: expiryOf(r.headers) ?? null, lastError: undefined, lastErrorAt: undefined, failures: 0, lastHash: undefined });
}

/**
 * 끄기. deleteRepo 면 GitHub 저장소도 지운다(주소가 더는 열리지 않음).
 * 저장소를 지우지 못해도 이 PC 의 설정은 지운다(올리기는 멈춘다).
 * @returns 저장소를 지우려다 실패했으면 그 까닭
 */
export async function disableOutsideView(deleteRepo: boolean): Promise<string | null> {
  const c = readConfig();
  if (!c) return null;
  let err: string | null = null;
  if (deleteRepo) {
    try {
      await gh(c.token, "DELETE", `/repos/${enc(c.org)}/${enc(c.repo)}`);
    } catch (e) {
      if (!(e instanceof GitHubError && e.status === 404)) err = e instanceof Error ? e.message : String(e);
    }
  }
  writeConfig(null);
  return err;
}

const DAY = 24 * 3600_000;
const g = globalThis as unknown as { outsideBusy?: boolean; outsideTimer?: ReturnType<typeof setInterval> };

/**
 * 필요하면 올린다. force 면 바뀌지 않았어도 올린다(지금 올리기).
 * @returns 올렸으면 true
 */
export async function uploadIfNeeded(force = false): Promise<boolean> {
  if (g.outsideBusy) {
    if (force) throw new GitHubError("지금 올리는 중입니다. 잠시 뒤에 다시 시도해 주세요.");
    return false;
  }
  const c = readConfig();
  if (!c) return false;
  // 실패가 이어지면 조금씩 늦춰 다시 해 본다(최대 30분)
  if (!force && c.failures && c.lastErrorAt) {
    const wait = Math.min(30 * 60_000, 90_000 * 2 ** Math.min(c.failures - 1, 5));
    if (Date.now() - Date.parse(c.lastErrorAt) < wait) return false;
  }
  g.outsideBusy = true;
  try {
    const snap = await buildSnapshotNow();
    const hash = hashOf(snap);
    const stale = !c.lastUploadAt || Date.now() - Date.parse(c.lastUploadAt) > DAY;
    if (!force && hash === c.lastHash && !stale) return false;
    const commit = await pushFiles(c, siteFiles(snap), "바꿀랑 시간표");
    patchConfig({ lastUploadAt: new Date().toISOString(), lastHash: hash, lastError: undefined, lastErrorAt: undefined, failures: 0, ...(expiryOf(commit.headers) !== undefined ? { tokenExpiresAt: expiryOf(commit.headers) } : {}) });
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    patchConfig({ lastError: msg, lastErrorAt: new Date().toISOString(), failures: (readConfig()?.failures ?? 0) + 1 });
    if (force) throw e;
    console.warn("[학교 밖 보기] 올리지 못했습니다:", msg);
    return false;
  } finally {
    g.outsideBusy = false;
  }
}

/** 서버가 켜질 때 한 번: 90초마다 살핀다 */
export function startOutsideViewLoop() {
  if (g.outsideTimer) return;
  g.outsideTimer = setInterval(() => {
    if (readConfig()) void uploadIfNeeded().catch(() => {});
  }, 90_000);
  g.outsideTimer.unref?.();
}
