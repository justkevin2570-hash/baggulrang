"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** 이 앱 안의 주소(path)를 전체 주소로 보여 주고, 누르면 복사한다(https:// 로 시작하면 그 주소 그대로). qr 이면 휴대폰으로 찍을 QR 코드도 보여 준다 */
export default function CopyLink({ path, qr, label = "학생용 보기" }: { path: string; qr?: boolean; /** QR 그림 설명·내려받는 파일 이름 */ label?: string }) {
  const external = /^https?:\/\//.test(path);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const url = external ? path : `${origin}${path}`;
  useEffect(() => {
    if (!qr || !url.startsWith("http")) return;
    let on = true;
    // QR 코드는 이 기기 안에서 만든다(주소를 밖으로 보내지 않는다)
    QRCode.toDataURL(url, { margin: 2, width: 320, errorCorrectionLevel: "M" }).then((d) => on && setCode(d), () => on && setCode(""));
    return () => {
      on = false;
    };
  }, [qr, origin, url]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // http(내부망)에서는 clipboard API 가 막혀 있을 수 있다: 옛 방식으로
      const t = document.createElement("textarea");
      t.value = url;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-3">
      {qr && code && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={code} alt={`${label} 주소 QR 코드`} width={128} height={128} className="border border-line bg-white" />
      )}
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        <a href={path} target="_blank" rel="noreferrer" className="mono min-w-0 rounded-md border border-edge bg-paper px-3 py-2 text-sm break-all underline underline-offset-4">
          {url}
        </a>
        <button type="button" className="btn" onClick={copy}>
          {copied ? "복사했습니다" : "주소 복사"}
        </button>
        {/* 서버 PC에서 localhost 로 열었으면 이 주소·QR 은 다른 기기에서 열리지 않는다 */}
        {!external && /localhost|127\.0\.0\.1/.test(origin) && <span className="w-full text-xs text-[#b42318]">지금은 이 PC에서만 열리는 주소(localhost)입니다. 다른 기기에 알려 줄 주소는 이 PC의 IP 주소로 접속한 화면에서 복사하세요.</span>}
        {qr && code && (
          <a href={code} download={`${label.replace(/\s+/g, "-")}-QR.png`} className="btn">
            QR 코드 내려받기
          </a>
        )}
      </span>
    </span>
  );
}
