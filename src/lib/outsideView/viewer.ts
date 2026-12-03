/**
 * 학교 밖 보기 화면(index.html 하나). 같은 폴더의 data.json 을 읽어 그린다.
 * 서버 없이 GitHub Pages 에서 열리므로 바깥 파일·글꼴·추적 없이 이 파일 하나로 끝낸다.
 * 글자는 모두 textContent 로 넣는다(HTML 로 해석하지 않음).
 */
export const VIEWER_HTML = String.raw`<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>바꿀랑 시간표</title>
<style>
  :root { --ink:#111; --paper:#f5f5f1; --line:#e2e2dc; --edge:#cfcfc7; --muted:#55554f; --quiet:#d9d9d2; --signal:#ff6a3d; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font-family: system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif; -webkit-text-size-adjust:100%; }
  .wrap { max-width: 900px; margin: 0 auto; padding: 14px 10px 40px; }
  header { display:flex; flex-wrap:wrap; align-items:flex-end; justify-content:space-between; gap:6px 12px; border-bottom:1px solid var(--line); padding-bottom:10px; }
  h1 { margin:0; font-size:22px; letter-spacing:-0.02em; }
  .asof { font-size:12px; color:var(--muted); }
  .bar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin:12px 0 10px; }
  .seg { display:inline-flex; border:1px solid var(--edge); border-radius:8px; overflow:hidden; background:#fff; }
  .seg button { border:0; background:#fff; padding:7px 12px; font:inherit; font-size:14px; cursor:pointer; color:var(--ink); }
  .seg button + button { border-left:1px solid var(--edge); }
  .seg button[aria-pressed="true"] { background:var(--ink); color:#fff; font-weight:600; }
  .seg button:disabled { color:#aaa; cursor:default; }
  select { font:inherit; font-size:15px; padding:6px 8px; border:1px solid var(--edge); border-radius:8px; background:#fff; min-width:110px; }
  .title { font-size:18px; font-weight:700; margin:4px 0 8px; }
  .range { font-size:13px; color:var(--muted); font-weight:400; margin-left:6px; }
  table { width:100%; border-collapse:collapse; table-layout:fixed; background:#fff; }
  th, td { border:1px solid var(--line); padding:0; vertical-align:middle; }
  thead th { font-size:13px; font-weight:600; padding:6px 2px; background:#fafaf7; }
  thead th.today { background:var(--ink); color:#fff; }
  thead .plan { display:block; font-size:10px; font-weight:500; color:var(--signal); }
  thead th.today .plan { color:#ffc2ad; }
  th.p { width:42px; font-size:13px; background:#fafaf7; }
  th.p small { display:block; font-weight:400; font-size:10px; color:var(--muted); }
  td { height:58px; }
  td.off { background: repeating-linear-gradient(135deg, #f3f3ef, #f3f3ef 4px, #fff 4px, #fff 8px); }
  td.trace { background:#f4f4f1; outline:1.5px dashed #9a9a93; outline-offset:-3px; }
  td.todaycol { box-shadow: inset 2px 0 0 var(--ink), inset -2px 0 0 var(--ink); }
  .ev { font-size:11px; line-height:1.25; padding:2px 3px; background:#fff4ef; color:#9a3010; text-align:center; border-bottom:1px solid var(--line); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .chip { display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:3px 2px; min-height:54px; line-height:1.2; }
  .chip + .chip { border-top:1px solid var(--line); }
  .chip .s { font-weight:600; font-size:14px; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .chip .t { font-size:11px; font-weight:700; margin-left:3px; }
  .chip .u { font-size:11.5px; opacity:.8; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .tone-swap { box-shadow: inset 0 0 0 2px var(--ink); }
  .tone-substitute { background:var(--ink); color:#fff; }
  .tone-self_study { background:var(--quiet); }
  .tone-cancel { color:#6b6b64; text-decoration:line-through; }
  .legend { display:flex; flex-wrap:wrap; gap:6px 16px; font-size:12.5px; color:var(--muted); margin-top:10px; }
  .legend span.k { display:inline-block; padding:1px 6px; margin-right:5px; border-radius:4px; font-weight:700; font-size:11.5px; color:var(--ink); background:#fff; border:1px solid var(--edge); }
  .legend span.k.tone-substitute { background:var(--ink); color:#fff; border-color:var(--ink); }
  .legend span.k.tone-self_study { background:var(--quiet); }
  .legend span.k.trace { background:#f4f4f1; border:1.5px dashed #9a9a93; }
  .msg { padding:30px 10px; text-align:center; color:var(--muted); }
  footer { margin-top:18px; font-size:11.5px; color:#8a8a84; line-height:1.6; }
  @media (max-width: 520px) {
    .wrap { padding: 10px 4px 30px; }
    h1 { font-size:19px; }
    th.p { width:30px; font-size:12px; }
    th.p small { display:none; }
    thead th { font-size:11.5px; padding:4px 0; }
    .chip .s { font-size:12.5px; }
    .chip .u { font-size:10.5px; white-space:normal; word-break:keep-all; }
    .chip .t { display:block; margin:0; font-size:10px; }
    td { height:54px; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>바꿀랑 시간표</h1>
    <div class="asof" id="asof"></div>
  </header>
  <div class="bar">
    <div class="seg" role="group" aria-label="보기">
      <button type="button" id="vt" aria-pressed="false">선생님</button>
      <button type="button" id="vc" aria-pressed="false">학급</button>
    </div>
    <select id="who" aria-label="고르기"></select>
    <div class="seg" role="group" aria-label="주 이동">
      <button type="button" id="prev">‹ 지난주</button>
      <button type="button" id="now">이번 주</button>
      <button type="button" id="next">다음 주 ›</button>
    </div>
  </div>
  <div id="main"><div class="msg">불러오는 중…</div></div>
  <div class="legend" id="legend"></div>
  <footer>교체·대강·자습·행사가 반영된 시간표입니다. 학교 PC 가 켜져 있을 때 몇 분 안에 새로 올라옵니다.<br>선생님은 공개 이름(교과명 등)으로만 적습니다.</footer>
</div>
<script>
(function () {
  "use strict";
  var D = null, view = "t", key = "", week = 0;
  var WD = ["일", "월", "화", "수", "목", "금", "토"];
  var TAGS = { swap: "교체", substitute: "대강", self_study: "자습", cancel: "결강" };
  var LEGEND = [["swap", "교체", "다른 시간에서 옮겨 온 수업"], ["substitute", "대강", "다른 선생님이 대신 들어감"], ["self_study", "자습", "수업 대신 자습"], ["cancel", "결강", "수업 없음"]];
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function wd(d) { return new Date(d + "T00:00:00Z").getUTCDay(); }
  function md(d) { return Number(d.slice(5, 7)) + "/" + Number(d.slice(8, 10)); }
  function weeks() { var out = []; for (var i = 0; i < D.dates.length; i += 5) out.push(D.dates.slice(i, i + 5)); return out; }
  function thisWeek() { var ws = weeks(); for (var i = 0; i < ws.length; i++) if (ws[i].indexOf(D.today) >= 0 || ws[i][0] > D.today) return i; return 0; }
  function list() { return view === "t" ? D.teachers : D.classes; }
  function save() {
    var it = list().filter(function (x) { return x.k === key; })[0];
    var h = it ? "#" + view + "=" + encodeURIComponent(it.label) : "";
    try { history.replaceState(null, "", h || location.pathname); localStorage.setItem("bgv", h); } catch (e) {}
  }
  function restore() {
    var h = location.hash || (function () { try { return localStorage.getItem("bgv") || ""; } catch (e) { return ""; } })();
    var m = /^#([tc])=(.+)$/.exec(h);
    if (!m) return;
    view = m[1];
    var label = decodeURIComponent(m[2]);
    var it = list().filter(function (x) { return x.label === label; })[0];
    key = it ? it.k : "";
  }
  function fillSelect() {
    var s = $("who"); s.textContent = "";
    $("vt").setAttribute("aria-pressed", String(view === "t"));
    $("vc").setAttribute("aria-pressed", String(view === "c"));
    var first = el("option", null, view === "t" ? "선생님 고르기" : "학급 고르기"); first.value = ""; s.appendChild(first);
    if (view === "t") {
      D.teachers.forEach(function (t) { var o = el("option", null, t.label); o.value = t.k; s.appendChild(o); });
    } else {
      var grades = [];
      D.classes.forEach(function (c) { if (grades.indexOf(c.grade) < 0) grades.push(c.grade); });
      grades.forEach(function (g) {
        var og = document.createElement("optgroup"); og.label = g + "학년";
        D.classes.forEach(function (c) { if (c.grade === g) { var o = el("option", null, c.label); o.value = c.k; og.appendChild(o); } });
        s.appendChild(og);
      });
    }
    s.value = key;
  }
  function render() {
    var ws = weeks(), dates = ws[week] || [];
    $("prev").disabled = week <= 0;
    $("next").disabled = week >= ws.length - 1;
    $("now").disabled = week === thisWeek();
    var main = $("main"); main.textContent = "";
    var lg = $("legend"); lg.textContent = "";
    var it = list().filter(function (x) { return x.k === key; })[0];
    if (!it) { main.appendChild(el("div", "msg", view === "t" ? "위에서 선생님을 골라 주세요." : "위에서 학급을 골라 주세요.")); return; }
    var title = el("div", "title", view === "t" ? it.label : it.label + " 학급");
    title.appendChild(el("span", "range", md(dates[0]) + " – " + md(dates[dates.length - 1])));
    main.appendChild(title);
    var cells = D.cells[key] || {};
    var maxP = 0; D.ppd.forEach(function (n) { if (n > maxP) maxP = n; });
    Object.keys(cells).forEach(function (k) { var p = Number(k.split("|")[1]); if (p > maxP) maxP = p; });
    var tbl = el("table"), thead = el("thead"), tr = el("tr");
    tr.appendChild(el("th", "p", ""));
    dates.forEach(function (d) {
      var th = el("th", d === D.today ? "today" : "", WD[wd(d)] + " " + md(d));
      if (D.plans[d]) th.appendChild(el("span", "plan", D.plans[d]));
      tr.appendChild(th);
    });
    thead.appendChild(tr); tbl.appendChild(thead);
    var tb = el("tbody"), used = {}, traced = false;
    for (var p = 1; p <= maxP; p++) {
      var row = el("tr"), ph = el("th", "p", String(p));
      if (D.times[p]) ph.appendChild(el("small", null, D.times[p]));
      row.appendChild(ph);
      dates.forEach(function (d) {
        var c = cells[d + "|" + p], td = el("td");
        var n = D.ppd[wd(d) - 1] || 0;
        if (d === D.today) td.classList.add("todaycol");
        if (!c) { if (p > n) td.classList.add("off"); row.appendChild(td); return; }
        if (c.trace && !c.chips.length) { td.classList.add("trace"); td.title = "수업이 다른 시간·선생님으로 옮겨 간 자리"; traced = true; }
        (c.ev || []).forEach(function (e) { td.appendChild(el("div", "ev", e[0] + (e[1] ? " (수업 없음)" : ""))); });
        c.chips.forEach(function (ch) {
          var tone = ch[0], tag = ch[3] || TAGS[tone] || "";
          if (tone === "self_study" && ch[1] === "자습") tag = "";
          var box = el("div", "chip tone-" + tone);
          var top = el("div"); top.appendChild(el("span", "s", ch[1]));
          if (tag) top.appendChild(el("span", "t", tag));
          box.appendChild(top);
          if (ch[2]) box.appendChild(el("div", "u", ch[2]));
          box.title = [ch[1], ch[2], tag].filter(Boolean).join(" · ");
          td.appendChild(box);
          used[tone] = true;
        });
        row.appendChild(td);
      });
      tb.appendChild(row);
    }
    tbl.appendChild(tb); main.appendChild(tbl);
    LEGEND.forEach(function (x) {
      if (!used[x[0]]) return;
      var s = el("span"); s.appendChild(el("span", "k tone-" + x[0], x[1])); s.appendChild(document.createTextNode(x[2])); lg.appendChild(s);
    });
    if (traced) { var s = el("span"); s.appendChild(el("span", "k trace", "흔적")); s.appendChild(document.createTextNode("수업이 옮겨 가거나 넘어간 원래 자리")); lg.appendChild(s); }
  }
  function asof(iso) {
    var t = new Date(new Date(iso).getTime() + 9 * 3600000);
    var h = t.getUTCHours(), mi = t.getUTCMinutes();
    return (t.getUTCMonth() + 1) + "월 " + t.getUTCDate() + "일 " + (h < 12 ? "오전 " : "오후 ") + ((h % 12) || 12) + "시" + (mi ? " " + mi + "분" : "") + " 기준";
  }
  $("vt").onclick = function () { if (view !== "t") { view = "t"; key = ""; fillSelect(); save(); render(); } };
  $("vc").onclick = function () { if (view !== "c") { view = "c"; key = ""; fillSelect(); save(); render(); } };
  $("who").onchange = function () { key = this.value; save(); render(); };
  $("prev").onclick = function () { if (week > 0) { week--; render(); } };
  $("next").onclick = function () { if (week < weeks().length - 1) { week++; render(); } };
  $("now").onclick = function () { week = thisWeek(); render(); };
  fetch("data.json?t=" + Date.now(), { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) {
      D = d;
      $("asof").textContent = asof(D.at);
      restore(); fillSelect(); week = thisWeek(); render();
    })
    .catch(function () { $("main").textContent = ""; $("main").appendChild(el("div", "msg", "시간표를 불러오지 못했습니다. 잠시 뒤에 다시 열어 주세요.")); });
})();
</script>
</body>
</html>
`;
