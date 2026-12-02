import { NextResponse, type NextRequest } from "next/server";

// /board: 학생용 보기(로그인 없이, 관리자가 켠 주소로만 열린다)
// /api/notify: PC 알림 프로그램이 연결 코드로 묻는다(쿠키 없음, 주소 안에서 코드를 따로 확인)
// 앱 정보(manifest)·아이콘은 로그인 전에도 열려야 휴대폰이 홈 화면 앱으로 만들 수 있다
const PUBLIC = ["/login", "/board", "/api/notify", "/icon.svg", "/favicon.ico", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/apple-touch-icon.png"];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`) || pathname.startsWith(`${p}.`))) return NextResponse.next();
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
