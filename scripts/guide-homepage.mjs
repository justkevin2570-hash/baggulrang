// 앱 안 설명서(public/guide)로 홈페이지에 올릴 사본을 만든다. 원본은 public/guide 하나뿐이다.
// 실행: node scripts/guide-homepage.mjs <내보낼 폴더>   → 그 폴더를 홈페이지 apps/bakkulang/ 에 그대로 올린다
// 바뀌는 것: 맨 위 '← 바꿀랑으로'(앱 첫 화면) → '← 바꿀랑 소개'(홈페이지), 탭 아이콘을 홈페이지 것으로
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const out = process.argv[2];
if (!out) {
  console.error("내보낼 폴더를 적어 주세요. 예: node scripts/guide-homepage.mjs ../homepage-guide");
  process.exit(1);
}
const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "guide");
fs.mkdirSync(path.join(out, "fonts"), { recursive: true });
for (const f of fs.readdirSync(path.join(src, "fonts"))) fs.copyFileSync(path.join(src, "fonts", f), path.join(out, "fonts", f));

// 설명서가 함께 쓰는 모양·움직임
for (const f of ["guide.css", "guide.js"]) fs.copyFileSync(path.join(src, f), path.join(out, f));

const swap = (html, from, to, file) => {
  if (!html.includes(from)) throw new Error(`${file}: '${from}' 를 찾지 못했습니다(설명서 머리 모양이 바뀌었으면 이 스크립트도 고쳐 주세요)`);
  return html.replace(from, to);
};
for (const f of fs.readdirSync(src).filter((n) => n.endsWith(".html"))) {
  let html = fs.readFileSync(path.join(src, f), "utf8");
  html = swap(html, '<link rel="icon" type="image/svg+xml" href="/icon.svg">', '<link rel="icon" href="../../favicon.ico" sizes="any">\n<link rel="icon" type="image/svg+xml" href="../../favicon.svg">', f);
  if (html.includes('<a class="back" href="/">← 바꿀랑으로</a>')) html = swap(html, '<a class="back" href="/">← 바꿀랑으로</a>', '<a class="back" href="../bakkulang.html">← 바꿀랑 소개</a>', f);
  fs.writeFileSync(path.join(out, f), html);
  console.log("만듦:", path.join(out, f));
}
console.log("guide.css · guide.js · fonts 폴더도 함께 올려 주세요.");
