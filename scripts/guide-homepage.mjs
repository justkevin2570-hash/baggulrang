// 앱 안 설명서(public/guide)로 홈페이지에 올릴 사본을 만든다. 원본은 public/guide 하나뿐이다.
// 실행: node scripts/guide-homepage.mjs <내보낼 폴더>   → 그 폴더를 홈페이지 apps/bakkulang/ 에 그대로 올린다
// 바뀌는 것(1): 맨 위 '← 바꿀랑으로'(앱 첫 화면) → '← 바꿀랑 소개'(홈페이지), 탭 아이콘을 홈페이지 것으로
// 바뀌는 것(2): 홈페이지에만 있는 것을 넣는다. 관리자용 설명서의 필요 용량 안내 · 8번(선택) '학교 밖 보기' 단계,
//   학교 밖 보기 설명서의 돌아가기 링크(→ 관리자용 8번)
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
  return html.replace(from, () => to);
};
// 관리자용 8번(선택): 홈페이지에서 둘러보는 분께 학교 밖 보기를 알리는 단계. 진행 '○ / 7' 에는 넣지 않는다
const STEP8 = `
  <!-- 8 학교 밖 보기(선택): 홈페이지에만 있는 단계(scripts/guide-homepage.mjs 가 넣음) -->
  <article class="stop optional" id="s8" data-k="학교 밖 보기" data-s="(선택) 휴대폰으로 보기">
   <header><div class="num">8</div><div><span class="kick">켠 뒤 · 원하는 학교만</span><h2>학교 밖 보기 <span class="opt">선택</span></h2></div><span class="time">약 20분</span></header>
   <div class="body">
    <div>
     <p>학교 PC가 꺼져 있어도 선생님들이 <b>휴대폰으로 시간표를 보는 주소</b>를 만듭니다. 꼭 하지 않아도 바꿀랑은 그대로 씁니다.</p>
     <ul class="todo">
      <li><span>실명·복무는 빼고 <b>공개 이름</b>(국어1 …)으로만 보입니다</span></li>
      <li><span>무료 GitHub 계정 하나와 학교 조직, 열쇠(1년마다 바꾸기)가 필요합니다</span></li>
      <li><span>자세한 순서는 <b>학교 밖 보기 설명서</b>를 따라 하세요</span></li>
     </ul>
     <div class="note">켜는 곳: <b>관리 › 학교 설정 › 학교 밖 보기</b>. 하지 않을 학교는 건너뛰어도 됩니다.</div>
    </div>
    <div class="pics">
     <details class="peek">
      <summary>7단계 한눈에 보기</summary>
      <ol>
       <li><b>알아보기</b> · 무엇이 보이고 안 보이나</li>
       <li><b>GitHub 가입</b> · 본인 이메일로</li>
       <li><b>학교 조직 만들기</b> · 조직 이름이 주소가 됨</li>
       <li><b>열쇠 만들기</b> · 가장 꼼꼼히</li>
       <li><b>바꿀랑에 붙여 넣고 켜기</b> · 주소와 QR</li>
       <li><b>선생님께 알리기</b> · ☆로 내 시간표 고정</li>
       <li><b>그다음은 저절로</b> · 열쇠만 1년마다</li>
      </ol>
     </details>
     <a class="golink" href="outside-view.html">학교 밖 보기 설명서 열기 →</a>
    </div>
   </div>
   <footer><button class="done" type="button">끝냈어요</button><a class="next" href="#care">부록: 업데이트 · 백업 →</a></footer>
  </article>
`;
const S7_NEXT = '<a class="next" href="#care">부록: 업데이트 · 백업 →</a></footer>\n  </article>\n';
const only = {
  "admin.html": (h, f) => {
    h = swap(h, "아무 곳에나 풀고(다운로드 폴더도 됨)", "아무 곳에나 풀고(필요 용량 1GB, 권장 용량 3GB)", f);
    h = swap(h, S7_NEXT, '<a class="next" href="#s8">다음: 학교 밖 보기(선택) →</a></footer>\n  </article>\n' + STEP8, f);
    return swap(h, '설정은 <a href="outside-view.html"><b>학교 밖 보기 설명서</b></a>.', '설정은 <a href="#s8"><b>8번(선택)</b></a>.', f);
  },
  "outside-view.html": (h, f) => swap(h, '<a class="back" href="admin.html">← 관리자용 설명서</a>', '<a class="back" href="admin.html#s8">← 관리자용 설명서 8번으로</a>', f),
};
fs.appendFileSync(path.join(out, "guide.css"), `
/* 홈페이지에만: 관리자용 8번(선택) 단계 */
.opt{display:inline-block;font:700 13px/1.7 "Guide Sans",sans-serif;border-radius:7px;padding:0 9px;margin-left:6px;vertical-align:middle;background:var(--yellow);color:#4a3200}
.line li.opt8:not(.ok):not(.now) a{background:none;box-shadow:none;outline:2px dashed var(--board2);outline-offset:-2px}
.stop.optional:not(.ok) .num{background:var(--card);color:var(--ink);border:2px dashed var(--board2);box-shadow:none;padding-bottom:0}
.peek{border-radius:14px;background:#fff;box-shadow:0 0 0 1px var(--line),0 5px 0 var(--edge)}
.peek summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:10px;min-height:48px;padding:8px 16px;font:400 18px/1.4 var(--disp)}
.peek summary::-webkit-details-marker{display:none}
.peek summary::after{content:"펼치기 +";font:500 13px/1 "Guide Sans",sans-serif;color:var(--muted)}
.peek[open] summary::after{content:"접기 −"}
.peek ol{margin:0;padding:8px 16px 14px 36px;border-top:1px solid var(--line);font-size:14.5px;display:grid;gap:4px}
.golink{display:grid;place-items:center;min-height:50px;border-radius:12px;background:var(--sig);color:var(--sigink);font-weight:700;text-decoration:none;box-shadow:0 4px 0 var(--sig2)}
.golink:hover{filter:brightness(1.05)}
@media(max-width:900px){.line:has(.opt8){grid-template-columns:repeat(8,minmax(0,1fr))}}
`);
{
  // 진행은 꼭 할 7단계만 센다
  const p = path.join(out, "guide.js");
  const count = 'document.getElementById("pc").textContent=`${done.size} / ${stops.length}`;';
  let js = swap(fs.readFileSync(p, "utf8"), count, 'const need=stops.filter(s=>!s.classList.contains("optional"));document.getElementById("pc").textContent=`${need.filter(s=>done.has(s.id)).length} / ${need.length}`;', "guide.js");
  js = swap(js, "const lis=[...L.children];", 'const lis=[...L.children];\nstops.forEach((s,i)=>lis[i].classList.toggle("opt8",s.classList.contains("optional")));', "guide.js");
  fs.writeFileSync(p, js);
}

for (const f of fs.readdirSync(src).filter((n) => n.endsWith(".html"))) {
  let html = fs.readFileSync(path.join(src, f), "utf8");
  html = swap(html, '<link rel="icon" type="image/svg+xml" href="/icon.svg">', '<link rel="icon" href="../../favicon.ico" sizes="any">\n<link rel="icon" type="image/svg+xml" href="../../favicon.svg">', f);
  if (html.includes('<a class="back" href="/">← 바꿀랑으로</a>')) html = swap(html, '<a class="back" href="/">← 바꿀랑으로</a>', '<a class="back" href="../bakkulang.html">← 바꿀랑 소개</a>', f);
  if (only[f]) html = only[f](html, f);
  fs.writeFileSync(path.join(out, f), html);
  console.log("만듦:", path.join(out, f));
}
console.log("guide.css · guide.js · fonts 폴더도 함께 올려 주세요.");
