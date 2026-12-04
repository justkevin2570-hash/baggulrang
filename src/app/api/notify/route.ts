import { NextResponse, type NextRequest } from "next/server";
import { getUser } from "@/lib/server/auth";
import { pollNotifications, revokeNotifyToken, userFromNotifyToken } from "@/lib/server/notifyApp";
import { isPlainHttp } from "@/lib/httpsOnly";

/**
 * 새 소식 확인: PC 알림 프로그램(Authorization: Bearer 연결 코드)과 화면 안 자동 새로 고침(로그인 쿠키)이 함께 쓴다.
 * ?since=N 이면 N 번 뒤에 온 안 본 소식을 함께 돌려준다(-1 이면 소식 없이 숫자만).
 */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  // HTTPS 를 켠 뒤에도 예전 http 주소로 묻는 알림 프로그램: 연결 코드가 평문으로 오갔으므로 끊고 다시 받게 한다(AE10)
  if (isPlainHttp(req.headers.get("host"))) {
    const old = bearer ? await userFromNotifyToken(bearer) : null;
    if (old) await revokeNotifyToken(old.id);
    return NextResponse.json({ error: "주소가 https 로 바뀌었습니다. 새 주소의 내 계정에서 알림 프로그램을 다시 내려받아 주세요." }, { status: 401, headers: { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" } });
  }
  const user = bearer ? await userFromNotifyToken(bearer) : await getUser();
  if (!user) return NextResponse.json({ error: bearer ? "연결이 끊겼습니다. 시간표 › 내 계정에서 알림 프로그램을 다시 내려받아 주세요." : "로그인이 필요합니다." }, { status: 401, headers: { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" } });
  const raw = Number(req.nextUrl.searchParams.get("since") ?? "-1");
  const since = Number.isFinite(raw) ? Math.max(-1, Math.floor(raw)) : -1;
  const body = await pollNotifications(user, since);
  // 윈도우 PowerShell 5.1 은 charset 이 없으면 한글이 깨진다
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" } });
}
