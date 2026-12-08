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
<link rel="icon" href="favicon.ico" sizes="16x16 32x32 48x48">
<link rel="icon" type="image/png" sizes="192x192" href="icon-square-192.png">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<link rel="manifest" href="manifest.webmanifest">
<meta name="theme-color" content="#FF6F61">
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
  select { font:inherit; font-size:15px; padding:6px 8px; border:1px solid var(--edge); border-radius:8px; background:#fff; min-width:110px; text-align:center; text-align-last:center; }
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
  td.chg, td.trace { background:#fbf3d5; }
  td.todaycol { box-shadow: inset 2px 0 0 var(--ink), inset -2px 0 0 var(--ink); }
  td.todaycol.last { box-shadow: inset 2px 0 0 var(--ink), inset -2px 0 0 var(--ink), inset 0 -2px 0 var(--ink); }
  .ev { font-size:11px; line-height:1.25; padding:2px 3px; background:#fff4ef; color:#9a3010; text-align:center; border-bottom:1px solid var(--line); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .chip { display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:3px 2px; min-height:54px; line-height:1.2; }
  .chip + .chip { border-top:1px solid var(--line); }
  .chip .s { font-weight:600; font-size:14px; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .chip .t { font-size:11px; font-weight:700; margin-left:3px; }
  .chip .u { font-size:11.5px; opacity:.8; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .tone-cancel { color:#6b6b64; text-decoration:line-through; }
  .pin { border:1px solid var(--edge); background:#fff; border-radius:8px; width:38px; height:34px; padding:0; font-size:20px; line-height:1; color:#9a9a93; cursor:pointer; }
  .pin[aria-pressed="true"] { color:#e2a400; border-color:#e2b100; background:#fffbea; }
  .pin:disabled { visibility:hidden; }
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
    <button type="button" class="pin" id="pin" aria-pressed="false" aria-label="내 시간표로 고정" title="내 시간표로 고정">☆</button>
    <div class="seg" role="group" aria-label="주 이동">
      <button type="button" id="prev">‹ 지난주</button>
      <button type="button" id="now">이번 주</button>
      <button type="button" id="next">다음 주 ›</button>
    </div>
  </div>
  <div id="main"><div class="msg">불러오는 중…</div></div>
</div>
<script>
(function () {
  "use strict";
  var D = null, view = "t", key = "", week = 0, last = { t: "", c: "" };
  var WD = ["일", "월", "화", "수", "목", "금", "토"];
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function wd(d) { return new Date(d + "T00:00:00Z").getUTCDay(); }
  function md(d) { return Number(d.slice(5, 7)) + "/" + Number(d.slice(8, 10)); }
  function weeks() { var out = []; for (var i = 0; i < D.dates.length; i += 5) out.push(D.dates.slice(i, i + 5)); return out; }
  function thisWeek() { var ws = weeks(); for (var i = 0; i < ws.length; i++) if (ws[i].indexOf(D.today) >= 0 || ws[i][0] > D.today) return i; return 0; }
  function list() { return view === "t" ? D.teachers : D.classes; }
  // 고른 것은 이 기기 브라우저에만 적는다("#t=국어1" · "#c=2-3" 모양).
  //   bgpin.t / bgpin.c : 별(★)로 고정한 선생님 · 학급(탭마다 하나)
  // 열 때: 고정한 선생님 → 고정한 학급 → (고정이 없을 때만) 주소 끝(#t=…, 받은 링크) → 아무것도 고르지 않은 선생님 탭.
  // 탭마다 고정이 없으면 "선생님 고르기"·"학급 고르기"로 연다(마지막으로 본 것은 이번에 연 동안만 기억).
  // 주소에는 고른 것을 적지 않는다(브라우저가 탭을 다시 불러와도 고정한 시간표가 먼저 나오게).
  function store(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} }
  function load(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
  function hashOf() {
    var it = list().filter(function (x) { return x.k === key; })[0];
    return it ? "#" + view + "=" + encodeURIComponent(it.label) : "";
  }
  function save() {
    var h = hashOf();
    if (h) last[view] = key;
    pinState();
  }
  /** "#c=2-3" 을 보기로. 그 이름이 지금 없으면(공개 이름 바뀜 등) false */
  function find(h) {
    var m = /^#([tc])=(.+)$/.exec(h || "");
    if (!m) return null;
    var label; try { label = decodeURIComponent(m[2]); } catch (e) { return null; }
    var it = (m[1] === "t" ? D.teachers : D.classes).filter(function (x) { return x.label === label; })[0];
    return it ? { v: m[1], k: it.k } : null;
  }
  function restore() {
    // 예전 방식(고정 하나, bgpin)은 그 탭의 고정으로 옮긴다
    var old = load("bgpin");
    if (old) { var o = find(old); if (o) store("bgpin." + o.v, old); store("bgpin", ""); }
    // 예전에 적던 '마지막으로 본 것'은 지운다
    store("bgv", ""); store("bgv.t", ""); store("bgv.c", "");
    // 탭마다 고정(이름이 없어졌으면 고정은 푼다)
    ["t", "c"].forEach(function (v) {
      var p = find(load("bgpin." + v));
      if (!p && load("bgpin." + v)) store("bgpin." + v, "");
      if (p && p.v === v) last[v] = p.k;
    });
    var link = find(location.hash);
    try { if (location.hash) history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    var pick = find(load("bgpin.t")) || find(load("bgpin.c")) || link;
    if (pick) { view = pick.v; key = pick.k; last[view] = key; }
  }
  function pinState() {
    var b = $("pin"), h = hashOf(), on = !!h && load("bgpin." + view) === h;
    b.disabled = !h;
    b.textContent = on ? "★" : "☆";
    b.setAttribute("aria-pressed", String(on));
    b.title = on ? "고정 풀기" : "내 시간표로 고정";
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
    var tb = el("tbody");
    for (var p = 1; p <= maxP; p++) {
      var row = el("tr"), ph = el("th", "p", String(p));
      if (D.times[p]) ph.appendChild(el("small", null, D.times[p]));
      row.appendChild(ph);
      dates.forEach(function (d) {
        var c = cells[d + "|" + p], td = el("td");
        var n = D.ppd[wd(d) - 1] || 0;
        if (d === D.today) { td.classList.add("todaycol"); if (p === maxP) td.classList.add("last"); }
        if (!c) { if (p > n) td.classList.add("off"); row.appendChild(td); return; }
        if (c.trace && !c.chips.length) { td.classList.add("trace"); td.title = "수업이 다른 시간·선생님으로 옮겨 간 자리"; }
        (c.ev || []).forEach(function (e) { td.appendChild(el("div", "ev", e[0] + (e[1] ? " (수업 없음)" : ""))); });
        c.chips.forEach(function (ch) {
          // 교체·대강·자습·변경은 글자 없이 칸을 아이보리로 칠해 알린다(코티칭 꼬리표만 남김)
          var tone = ch[0], tag = ch[3] === "변경" ? "" : ch[3] || "";
          if (tone !== "normal" || ch[3] === "변경") td.classList.add("chg");
          var box = el("div", "chip tone-" + tone);
          var top = el("div"), name = el("span", "s");
          name.appendChild(document.createTextNode(ch[1]));
          top.appendChild(name);
          if (tag) top.appendChild(el("span", "t", tag));
          box.appendChild(top);
          if (ch[2]) box.appendChild(el("div", "u", ch[2]));
          box.title = [ch[1], ch[2], tag].filter(Boolean).join(" · ");
          td.appendChild(box);
        });
        row.appendChild(td);
      });
      tb.appendChild(row);
    }
    tbl.appendChild(tb); main.appendChild(tbl);
  }
  function asof(iso) {
    var t = new Date(new Date(iso).getTime() + 9 * 3600000);
    var h = t.getUTCHours(), mi = t.getUTCMinutes();
    return (t.getUTCMonth() + 1) + "월 " + t.getUTCDate() + "일 " + (h < 12 ? "오전 " : "오후 ") + ((h % 12) || 12) + "시" + (mi ? " " + mi + "분" : "") + " 기준";
  }
  // 탭을 바꾸면 그 탭의 고정(없으면 이번에 연 동안 그 탭에서 본 것, 그것도 없으면 '고르기')을 보여 준다
  function switchTo(v) {
    if (view === v) return;
    view = v;
    var p = find(load("bgpin." + v));
    key = p ? p.k : last[v] || "";
    fillSelect(); save(); render();
  }
  $("vt").onclick = function () { switchTo("t"); };
  $("vc").onclick = function () { switchTo("c"); };
  // 별: 이 탭의 고정을 켜고 끈다(선생님·학급 따로)
  $("pin").onclick = function () { var h = hashOf(); if (!h) return; store("bgpin." + view, load("bgpin." + view) === h ? "" : h); pinState(); };
  $("who").onchange = function () { key = this.value; save(); render(); };
  $("prev").onclick = function () { if (week > 0) { week--; render(); } };
  $("next").onclick = function () { if (week < weeks().length - 1) { week++; render(); } };
  $("now").onclick = function () { week = thisWeek(); render(); };
  fetch("data.json?t=" + Date.now(), { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) {
      D = d;
      $("asof").textContent = asof(D.at);
      restore(); fillSelect(); save(); week = thisWeek(); render();
    })
    .catch(function () { $("main").textContent = ""; $("main").appendChild(el("div", "msg", "시간표를 불러오지 못했습니다. 잠시 뒤에 다시 열어 주세요.")); });
})();
</script>
</body>
</html>
`;
