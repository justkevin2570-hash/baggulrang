import type { MetadataRoute } from "next";

/**
 * 홈 화면 앱(PWA) 정보. 휴대폰·PC에서 '홈 화면에 추가'하면 이 이름·아이콘으로 주소창 없이 열린다.
 * (설치 단추·알림 같은 앱 기능은 HTTPS 주소에서만 브라우저가 허락한다)
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "바꿀랑",
    short_name: "바꿀랑",
    description: "바꿀랑 · 학교 시간표와 수업교체 관리",
    lang: "ko",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f2f2ee",
    theme_color: "#FF6F61",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
