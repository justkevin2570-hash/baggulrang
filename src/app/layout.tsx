import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans_KR } from "next/font/google";
import "./globals.css";
import MobileGate from "@/components/MobileGate";

// 글꼴은 앱을 만들 때(빌드) 한 번 내려받아 교무실 PC가 직접 준다. 학교망이 Google Fonts 를 막거나 느려도 같은 모양
const plexSans = IBM_Plex_Sans_KR({ weight: ["400", "500", "600", "700"], subsets: ["latin"], display: "swap", variable: "--font-plex-sans" });
const plexMono = IBM_Plex_Mono({ weight: ["400", "500", "600"], subsets: ["latin"], display: "swap", variable: "--font-plex-mono" });

export const metadata: Metadata = {
  title: { default: "바꿀랑", template: "%s | 바꿀랑" },
  description: "바꿀랑 · 학교 시간표와 수업교체 관리",
  // 탭 아이콘은 src/app/favicon.ico(16px 전용판이 든 것). icon.svg 는 작은 탭에도 큰 그림을 써서 뭉개지므로 넣지 않는다.
  // 크기를 적은 큰 PNG(모서리까지 꽉 찬 그림)는 안드로이드 크롬 시작 화면 바로가기가 쓴다: 없으면 탭 아이콘을 흰 동그라미 안에 작게 그린다
  icons: {
    icon: [
      { url: "/icon-square-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-square-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  // 아이폰 '홈 화면에 추가': 앱 이름, 주소창 없이 열기
  appleWebApp: { capable: true, title: "바꿀랑", statusBarStyle: "black" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = { themeColor: "#FF6F61", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={`${plexSans.variable} ${plexMono.variable}`}>
      <body className="min-h-screen antialiased">
        <MobileGate />
        {children}
      </body>
    </html>
  );
}
