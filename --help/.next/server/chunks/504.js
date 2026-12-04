"use strict";exports.id=504,exports.ids=[504],exports.modules={46939:(a,b,c)=>{c.d(b,{$:()=>d});let d=String.raw`<!doctype html>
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
        if (d === D.today) td.classList.add("todaycol");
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
`},75801:(a,b,c)=>{c.d(b,{qr:()=>i});var d=c(63879),e=c(75611),f=c(15823),g=c(89974);let h=["","월","화","수","목","금","토","일"];function i(a){let b=new Map(a.classes.map(a=>[a.id,a])),c=a=>a.map(a=>b.get(a)).filter(a=>!!a).map(a=>`${a.grade}-${a.number}`).join(", "),i=a=>b.get(a)?.grade,j=new Map(a.teachers.map(a=>[a.id,(a.publicName??"").trim()])),k=a=>null==a?"":j.get(a)??"",l=new Map(a.lessons.map(a=>[a.id,a])),m=a=>(0,f.zI)(a,l.get(a.lessonId)?.displayClassId,c),n=b=>a.subjectLabel?.(b)||a.subjectName(b),o=b=>{if("self_study"===b.status)return"자습";if("코티칭"!==a.subjectName(b.subjectId)||!b.groupName)return n(b.subjectId);let c=l.get(b.lessonId),d=c&&a.lessons.find(d=>d.groupName===b.groupName&&d.weekday===c.weekday&&d.period===c.period&&"코티칭"!==a.subjectName(d.subjectId));return n(d?d.subjectId:b.subjectId)},p=a=>"normal"!==a.status||!a.edited||a.moved||a.substituted?"":"변경",q=(b,c,e)=>{let f=(0,d.hT)(a.events,b,c,e,i);return f.length?f.map(a=>[a.name,!!a.cancelsLessons]):void 0},r=a=>(0,g.Y)(a,new Set,!0),s={},t=Math.max(0,...a.periodsPerDay,...a.occs.map(a=>a.period)),u=a.dates.flatMap(a=>Array.from({length:t},(b,c)=>[a,c+1])),v=a.teachers.filter(a=>a.active&&(a.publicName??"").trim()).sort((a,b)=>a.publicName.localeCompare(b.publicName,"ko",{numeric:!0})).map((a,b)=>({k:`t${b}`,label:a.publicName.trim(),id:a.id}));for(let b of v){let c=a.occs.filter(a=>a.teacherId===b.id&&!a.eventOff),d=[...a.ghosts.filter(a=>a.origTeacherId===b.id),...a.occs.filter(a=>a.origTeacherId===b.id&&a.teacherId!==b.id&&!a.moved)],e={};for(let[a,b]of u){let f=c.filter(c=>c.date===a&&c.period===b),g=q(a,b,[...new Set(f.flatMap(a=>a.classIds))]),h=!f.length&&d.some(c=>c.date===a&&c.period===b);if(!f.length&&!g&&!h)continue;let i=f.map(a=>[r(a),o(a),m(a),p(a)]);e[`${a}|${b}`]={...g?{ev:g}:{},chips:i,...h?{trace:h}:{}}}s[b.k]=e}let w=[...a.classes].sort((a,b)=>a.grade-b.grade||a.number-b.number).map((a,b)=>({k:`c${b}`,label:`${a.grade}-${a.number}`,grade:a.grade,id:a.id}));for(let b of w){let c=a.occs.filter(a=>a.classIds.includes(b.id)&&!a.eventOff),d={};for(let[a,e]of u){let g=c.filter(b=>b.date===a&&b.period===e),h=q(a,e,[b.id]);if(!g.length&&!h)continue;let i=[];for(let a of(0,f.d3)(g)){let b=a.items[0];if(a.set&&(0,f.Hk)(b))i.push([a.items.map(r).find(a=>"normal"!==a)??r(b),(0,f.aK)(a.set),[...new Set(a.items.map(a=>o(a)))].join("\xb7"),""]);else if(a.set)i.push([r(b),[...new Set(a.items.map(a=>o(a)))].join("\xb7"),a.items.map(a=>k(a.teacherId)).filter(Boolean).join("\xb7"),"코티칭"]);else for(let b of a.items){let a=k(b.teacherId);i.push([r(b),o(b),a,p(b)])}}d[`${a}|${e}`]={...h?{ev:h}:{},chips:i}}s[b.k]=d}let x={};for(let b of a.dates){let c=a.dayPlan(b);c&&(x[b]=`${h[c]}요일 시간표`)}return function(a,b){let c=a=>a.normalize("NFC").replace(e.kH,""),d=[...new Set(b.map(a=>c(a).replace(/\s+/g,"")).filter(a=>[...a].length>=2))].sort((a,b)=>b.length-a.length),f=a=>a.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),g=d.length?RegExp(d.map(a=>[...a].map(f).join([...a].length>=3?"\\s*":"")).join("|"),"gi"):null,h=a=>"string"==typeof a?g?c(a).replace(g,"○○"):c(a):Array.isArray(a)?a.map(h):a&&"object"==typeof a?Object.fromEntries(Object.entries(a).map(([a,b])=>[a,h(b)])):a;return h(a)}({v:1,title:"바꿀랑 시간표",at:a.generatedAt,today:a.today,dates:a.dates,ppd:a.periodsPerDay,times:Object.fromEntries(a.periods.map(a=>[String(a.number),a.startTime])),plans:x,teachers:v.map(({k:a,label:b})=>({k:a,label:b})),classes:w.map(({k:a,label:b,grade:c})=>({k:a,label:b,grade:c})),cells:s},a.teachers.map(a=>a.name))}},80504:(a,b,c)=>{c.a(a,async(a,d)=>{try{c.d(b,{ER:()=>C,Jp:()=>D,QO:()=>E,mK:()=>B,uj:()=>v,y_:()=>H});var e=c(77598),f=c.n(e),g=c(73024),h=c.n(g),i=c(76760),j=c.n(i),k=c(77319),l=c(20280),m=c(20460),n=c(40285),o=c(38489),p=c(75801),q=c(46939),r=a([k,l,m,n]);[k,l,m,n]=r.then?(await r)():r;let F=()=>j().join(j().dirname(k.c_),"outside-view.json");function s(){try{let a=JSON.parse(h().readFileSync(F(),"utf8"));return a.org&&a.repo&&a.token?a:null}catch{return null}}function t(a){let b=F();if(!a)return void h().rmSync(b,{force:!0});h().mkdirSync(j().dirname(b),{recursive:!0});let c=`${b}.tmp`;h().writeFileSync(c,JSON.stringify(a,null,2),{encoding:"utf8",mode:384}),h().renameSync(c,b)}function u(a){let b=s();b&&t({...b,...a})}function v(){let a=s();if(!a)return null;let{token:b,lastHash:c,...d}=a,e=a.tokenExpiresAt?Math.floor((Date.parse(`${a.tokenExpiresAt}T00:00:00+09:00`)-Date.now())/864e5):null;return{...d,expiresInDays:e}}async function w(a=new Date){await (0,n.t)();let b=(0,o.MF)(a),c=function(a=(0,o.MF)()){let b=(0,o.vW)(a);return[-1,0,1,2,3,4].flatMap(a=>(0,o.lJ)((0,o.fi)(b,7*a)))}(b),d=await (0,m.loadDays)(c),e=await (0,l.rr)();return(0,p.qr)({generatedAt:a.toISOString(),today:b,dates:c,periodsPerDay:e.engineSettings.periodsPerDay,periods:e.periods.map(a=>({number:a.number,startTime:a.startTime})),teachers:e.teachers.map(a=>({id:a.id,name:a.name,active:a.active,publicName:a.publicName})),classes:e.classes.map(a=>({id:a.id,grade:a.grade,number:a.number})),lessons:e.lessons.map(a=>({id:a.id,displayClassId:a.displayClassId,groupName:a.groupName,weekday:a.weekday,period:a.period,subjectId:a.subjectId})),subjectName:a=>e.subjectById.get(a)?.name??"",subjectLabel:a=>e.subjectById.get(a)?.shortName?.trim()??"",roomName:a=>e.roomById.get(a)?.name,occs:d.occs,ghosts:d.ghosts,events:d.events.map(a=>({...a,note:null,createdBy:null,createdByName:null})),dayPlan:o.Zn})}let G=a=>f().createHash("sha256").update(JSON.stringify({...a,at:""})).update(q.$).digest("hex");class H extends Error{constructor(a,b=0){super(a),this.status=b}}async function x(a,b,c,d){let e;try{e=await fetch(`https://api.github.com${c}`,{method:b,headers:{Authorization:`Bearer ${a}`,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"baggulrang",...d?{"Content-Type":"application/json"}:{}},body:d?JSON.stringify(d):void 0,signal:AbortSignal.timeout(6e4)})}catch{throw new H("GitHub 에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.")}let f=await e.text(),g=null;try{g=f?JSON.parse(f):null}catch{g=null}if(!e.ok){var h,i,j;let a=g?.message??e.statusText;throw new H((h=e.status,i=a,j=c,401===h?"열쇠가 맞지 않거나 만료되었습니다. 새 열쇠를 만들어 넣어 주세요.":403===h&&/approv|pending/i.test(i)?"조직이 아직 이 열쇠를 승인하지 않았습니다. 조직 설정에서 승인해 주세요.":403===h||404===h&&j.startsWith("/orgs/")?`열쇠에 필요한 권한이 없습니다(조직 선택, Administration\xb7Contents\xb7Pages 읽기\xb7쓰기를 확인해 주세요). [${h} ${i}]`:404===h?`GitHub 에서 찾지 못했습니다(조직\xb7저장소 이름과 열쇠 권한을 확인해 주세요). [${i}]`:422===h?`GitHub 가 요청을 받지 않았습니다. [${i}]`:`GitHub 오류 ${h}: ${i}`),e.status)}return{json:g,headers:e.headers}}function y(a){let b=a.get("github-authentication-token-expiration");if(!b)return null;let c=Date.parse(b.replace(" ","T").replace(/ ([+-]\d\d)(\d\d)$/,"$1:$2"));return Number.isNaN(c)?void 0:(0,o.MF)(new Date(c))}let I=encodeURIComponent;async function z(a,b,c){let d=`/repos/${I(a.org)}/${I(a.repo)}`,e=await x(a.token,"POST",`${d}/git/trees`,{tree:Object.entries(b).map(([a,b])=>({path:a,mode:"100644",type:"blob",content:b}))}),f=await x(a.token,"POST",`${d}/git/commits`,{message:c,tree:e.json.sha,parents:[]});return await x(a.token,"PATCH",`${d}/git/refs/heads/${I(a.branch)}`,{sha:f.json.sha,force:!0}),f}function A(a){return{"index.html":q.$,"data.json":JSON.stringify(a),".nojekyll":"\n","robots.txt":"User-agent: *\nDisallow: /\n"}}let J=/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;async function B(a,b){let c=a.trim().replace(/^https?:\/\/github\.com\//i,"").replace(/\/.*$/,""),d=b.trim();if(!J.test(c))throw new H("조직 이름이 올바르지 않습니다(영문\xb7숫자\xb7- 만).");if(!/^(github_pat_|ghp_)[A-Za-z0-9_]+$/.test(d))throw new H("열쇠 모양이 아닙니다. github_pat_ 로 시작하는 글자 전체를 붙여 넣어 주세요.");if(s())throw new H("이미 켜져 있습니다. 먼저 끄거나 열쇠만 바꿔 주세요.");let e=(a,b)=>a.catch(a=>{if(a instanceof H&&(403===a.status||404===a.status)&&!/승인/.test(a.message))throw new H(`${b} [${a.status}]`,a.status);throw a}),g=await e(x(d,"GET",`/orgs/${I(c)}`),`조직 '${c}'을(를) 찾지 못했습니다. 조직 이름 칸에는 조직 주소 github.com/○○○ 의 ○○○를 적어 주세요(열쇠 이름이 아님). 열쇠의 Resource owner 가 그 조직인지도 확인해 주세요.`),h=g.json.login??c,i=y(g.headers)??null,j=`baggulrang-view-${f().randomBytes(3).toString("hex")}`,k=(await e(x(d,"POST",`/orgs/${I(h)}/repos`,{name:j,description:"바꿀랑 시간표(학교 밖 보기). 바꿀랑이 자동으로 올립니다.",private:!1,auto_init:!0,has_issues:!1,has_projects:!1,has_wiki:!1}),`이 열쇠로 조직 '${h}'에 저장소를 만들 수 없습니다. 열쇠의 Resource owner 가 '${h}'인지, Administration\xb7Contents\xb7Pages 가 모두 Read and write 인지 확인해 주세요.`)).json.default_branch??"main",l={org:h,repo:j,branch:k,token:d},m=await w();for(let a=0;;a++)try{await z(l,A(m),"바꿀랑 시간표");break}catch(b){if(a>=4||!(b instanceof H)||404!==b.status&&409!==b.status&&422!==b.status)throw b;await new Promise(b=>setTimeout(b,2e3*(a+1)))}let n=`https://${h.toLowerCase()}.github.io/${j}/`;try{let a=await x(d,"POST",`/repos/${I(h)}/${I(j)}/pages`,{build_type:"legacy",source:{branch:k,path:"/"}});"string"==typeof a.json?.html_url&&(n=a.json.html_url.endsWith("/")?a.json.html_url:`${a.json.html_url}/`)}catch(a){if(!(a instanceof H&&409===a.status))throw a}return t({...l,url:n,createdAt:new Date().toISOString(),lastUploadAt:new Date().toISOString(),lastHash:G(m),tokenExpiresAt:i,failures:0}),n}async function C(a){let b=s();if(!b)throw new H("학교 밖 보기가 꺼져 있습니다.");let c=a.trim();if(!/^(github_pat_|ghp_)[A-Za-z0-9_]+$/.test(c))throw new H("열쇠 모양이 아닙니다. github_pat_ 로 시작하는 글자 전체를 붙여 넣어 주세요.");let d=await x(c,"GET",`/repos/${I(b.org)}/${I(b.repo)}`);if(d.json?.permissions&&!d.json.permissions.push)throw new H("이 열쇠로는 저장소에 올릴 수 없습니다(Contents 쓰기 권한).");t({...b,token:c,tokenExpiresAt:y(d.headers)??null,lastError:void 0,lastErrorAt:void 0,failures:0,lastHash:void 0})}async function D(a){let b=s();if(!b)return null;let c=null;if(a)try{await x(b.token,"DELETE",`/repos/${I(b.org)}/${I(b.repo)}`)}catch(a){a instanceof H&&404===a.status||(c=a instanceof Error?a.message:String(a))}return t(null),c}let K=globalThis;async function E(a=!1){if(K.outsideBusy){if(a)throw new H("지금 올리는 중입니다. 잠시 뒤에 다시 해 주세요.");return!1}let b=s();if(!b)return!1;if(!a&&b.failures&&b.lastErrorAt){let a=Math.min(18e5,9e4*2**Math.min(b.failures-1,5));if(Date.now()-Date.parse(b.lastErrorAt)<a)return!1}K.outsideBusy=!0;try{let c=await w(),d=G(c),e=!b.lastUploadAt||Date.now()-Date.parse(b.lastUploadAt)>864e5;if(!a&&d===b.lastHash&&!e)return!1;let f=await z(b,A(c),"바꿀랑 시간표");return u({lastUploadAt:new Date().toISOString(),lastHash:d,lastError:void 0,lastErrorAt:void 0,failures:0,...void 0!==y(f.headers)?{tokenExpiresAt:y(f.headers)}:{}}),!0}catch(c){let b=c instanceof Error?c.message:String(c);if(u({lastError:b,lastErrorAt:new Date().toISOString(),failures:(s()?.failures??0)+1}),a)throw c;return console.warn("[학교 밖 보기] 올리지 못했습니다:",b),!1}finally{K.outsideBusy=!1}}d()}catch(a){d(a)}})},89974:(a,b,c)=>{function d(a,b,c=!0){return a.eventOff?"cancel":b.has(a.key)?"vacant":"cancel"===a.status?"cancel":"self_study"===a.status?"self_study":a.substituted?"substitute":a.moved&&c?"swap":"normal"}function e(a,b,c){return"admin"===a.role||"teacher"===b&&null!=a.teacherId&&c===a.teacherId}c.d(b,{K:()=>e,Y:()=>d})}};