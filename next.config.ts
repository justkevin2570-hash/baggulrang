import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 서버 실행에 필요한 파일만 따로 모은다(.next/standalone → scripts/assemble-runtime.mjs 가 runtime 폴더로)
  output: "standalone",
  // 응답에 X-Powered-By: Next.js 를 붙이지 않는다(10차 점검 AE14)
  poweredByHeader: false,
  // PC 알림 프로그램 설치 파일(내 계정 › PC 알림 받기에서 내려받는 zip 에 넣는다)
  outputFileTracingIncludes: { "/account/notify-app": ["./src/lib/notifyApp/**"] },
  experimental: {
    // 시간표 엑셀 업로드(관리 > 시간표 가져오기). 양식은 보통 수십~수백 KB(10차 점검 AE9: 10MB → 3MB)
    serverActions: { bodySizeLimit: "3mb" },
  },
  // 다른 사이트가 이 앱을 틀(iframe) 안에 넣지 못하게, 주소가 다른 사이트로 새어 나가지 않게
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
