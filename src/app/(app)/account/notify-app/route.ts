import { readFileSync } from "node:fs";
import path from "node:path";
import { requireUser } from "@/lib/server/auth";
import { issueNotifyToken, NOTIFY_API_VERSION } from "@/lib/server/notifyApp";
import { zip } from "@/lib/import/xlsxWrite";

/**
 * PC 알림 프로그램 내려받기(zip): 설치 파일 + 이 선생님 전용 연결 코드(config.json).
 * 내려받을 때마다 새 코드를 만든다(이전에 내려받은 프로그램은 끊김).
 * 내 계정 화면의 단추(POST)로만 만든다: 주소를 열기만 하거나 다른 사이트의 링크를 눌러서는 코드가 바뀌지 않는다(10차 점검 AE12).
 */
export const dynamic = "force-dynamic";

const DIR = path.join(process.cwd(), "src", "lib", "notifyApp");
const BOM = new Uint8Array([0xef, 0xbb, 0xbf]);
const enc = new TextEncoder();

/** 윈도우 PowerShell 5.1 이 한글을 읽으려면 UTF-8 BOM 이 있어야 한다 */
function withBom(text: string): Uint8Array {
  const body = enc.encode(text.replace(/^﻿/, "").replace(/\r?\n/g, "\r\n"));
  const out = new Uint8Array(BOM.length + body.length);
  out.set(BOM);
  out.set(body, BOM.length);
  return out;
}

/** 주소를 그냥 열면 내 계정 화면으로(코드는 만들지 않는다) */
export async function GET(req: Request) {
  await requireUser();
  return Response.redirect(new URL("/account#notify", req.url), 303);
}

export async function POST(req: Request) {
  const user = await requireUser();
  // 다른 사이트에서 보낸 요청은 받지 않는다(로그인 쿠키는 SameSite=Lax 라 원래 실리지 않지만 한 번 더)
  const origin = req.headers.get("origin");
  if (origin && origin !== "null" && new URL(origin).host !== req.headers.get("host")) return new Response("다른 사이트에서 온 요청입니다.", { status: 403 });
  // 이 화면을 연 주소 그대로(학교 안에서 교무실 PC에 접속한 주소)
  const host = req.headers.get("host") ?? "localhost:3000";
  const proto = req.headers.get("x-forwarded-proto") === "https" ? "https" : "http";
  const token = await issueNotifyToken(user.id);
  const config = {
    server: `${proto}://${host}`,
    token,
    name: user.name,
    home: user.role === "admin" ? "/admin" : "/requests",
    version: NOTIFY_API_VERSION,
  };
  const read = (f: string) => readFileSync(path.join(DIR, f), "utf8");
  const readme = [
    "바꿀랑 PC 알림",
    "",
    "1. 이 압축 파일을 풉니다(오른쪽 클릭 > 압축 풀기).",
    "2. 푼 폴더에서 install.cmd 를 더블클릭합니다.",
    "   'Windows의 PC 보호' 창이 뜨면 '추가 정보' > '실행'을 누릅니다.",
    "3. 작업 표시줄 오른쪽(시계 옆)에 코랄색 바꿀랑 아이콘(화살표 세 개가 도는 모양)이 생기면 끝입니다.",
    "",
    "- 새 교체 신청·승인 소식이 오면 화면 오른쪽 아래에 알림 상자가 뜹니다. '열기'를 누르면 그 화면이 열리고, 누르기 전까지는 사라지지 않습니다.",
    "- 프로그램은 C:\\Baggulrang\\알림\\(Windows 계정 이름) 에 들어갑니다(그 폴더를 쓸 수 없는 PC 는 내 계정의 숨은 폴더).",
    "- 다음부터는 컴퓨터를 켜면 저절로 실행됩니다.",
    "- 아이콘을 오른쪽 클릭하면 끄기·알림 잠시 끄기·지우기를 할 수 있습니다.",
    `- 이 파일에는 ${user.name} 선생님 전용 연결 코드가 들어 있습니다. 다른 사람에게 주지 마세요.`,
    "  (이 코드로는 알림 읽기만 할 수 있습니다. 바꿀랑 > 내 계정에서 언제든 끊을 수 있습니다.)",
    "- 설치가 끝나면 내려받은 파일은 지워도 됩니다.",
  ].join("\r\n");
  const files: [string, Uint8Array][] = [
    ["install.cmd", enc.encode(read("install.cmd").replace(/\r?\n/g, "\r\n"))],
    ["install.ps1", withBom(read("install.ps1"))],
    ["notify.ps1", withBom(read("notify.ps1"))],
    ["config.json", enc.encode(JSON.stringify(config, null, 2))],
    ["tray-on.ico", new Uint8Array(readFileSync(path.join(DIR, "tray-on.ico")))],
    ["tray-off.ico", new Uint8Array(readFileSync(path.join(DIR, "tray-off.ico")))],
    ["읽어 보기.txt", withBom(readme)],
  ];
  const body = zip(files);
  const name = "바꿀랑 알림.zip";
  return new Response(new Blob([body as BlobPart], { type: "application/zip" }), {
    headers: {
      "Content-Disposition": `attachment; filename="baggulrang-notify.zip"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "no-store",
    },
  });
}
