import { NextResponse, type NextRequest } from "next/server";
import { httpsOrigin, isPlainHttp, movedPage } from "@/lib/httpsOnly";
import { isMobileUA, MOBILE_COOKIE, PC_ONLY_PATH } from "@/lib/device";

// /api/notify: PC 알림 프로그램이 연결 코드로 묻는다(쿠키 없음, 주소 안에서 코드를 따로 확인)
// 앱 정보(manifest)·아이콘은 로그인 전에도 열려야 휴대폰이 홈 화면 앱으로 만들 수 있다
// /guide: 사용 설명서(수첩). 로그인이 안 될 때도 볼 수 있어야 한다(학교 자료는 없음)
const PUBLIC = ["/login", "/guide", "/api/notify", "/icon.svg", "/favicon.ico", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/icon-square-192.png", "/icon-square-512.png", "/apple-touch-icon.png"];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // HTTPS 를 켠 학교: 예전 http 주소로는 비밀번호를 받지 않고 새 주소를 안내한다(알림 프로그램은 /api/notify 가 따로 처리, AE10)
  if (pathname !== "/api/notify" && isPlainHttp(req.headers.get("host"))) {
    const target = httpsOrigin()! + (req.method === "GET" ? pathname + req.nextUrl.search : "/");
    return new NextResponse(movedPage(target), { status: req.method === "GET" || req.method === "HEAD" ? 200 : 403, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
  const open = PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`) || pathname.startsWith(`${p}.`));
  // 휴대폰·태블릿: 로그인 화면을 포함해 어느 화면도 열지 않고 'PC에서만' 안내만 보여 준다(설명서·아이콘·알림 프로그램 주소는 그대로).
  // 화면을 여는 요청이 아니면(로그인·교체 같은 서버 동작) 받지 않는다
  if ((!open || pathname === "/login") && (isMobileUA(req.headers.get("user-agent")) || req.cookies.get(MOBILE_COOKIE))) {
    if (pathname === PC_ONLY_PATH) return NextResponse.next();
    if (req.method !== "GET" && req.method !== "HEAD") return new NextResponse("바꿀랑은 학교 PC에서만 쓸 수 있습니다.", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    const url = req.nextUrl.clone();
    url.pathname = PC_ONLY_PATH;
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (open || pathname === PC_ONLY_PATH) return NextResponse.next();
  if (!req.cookies.get("tt_session")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + req.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  // 로그인이 끝나 서버에서 로그인 화면으로 보낼 때 돌아올 주소로 쓴다
  const headers = new Headers(req.headers);
  headers.set("x-tt-path", pathname + req.nextUrl.search);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
