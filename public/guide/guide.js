// 설명서(admin · teacher · outside-view.html) 공통: 단계 판, 끝냈어요, 교체 예시
const stops=[...document.querySelectorAll(".stop")];
const L=document.getElementById("line");
L.innerHTML=stops.map((s,i)=>`<li><a href="#${s.id}"><div class="d">${i+1}</div><div class="t">${s.dataset.k}<small>${s.dataset.s}</small></div></a></li>`).join("");
const lis=[...L.children];
const KEY=document.body.dataset.key; // 어디까지 했는지 이 브라우저에 적어 두는 이름(설명서마다 다름)
let done=new Set();try{done=new Set(JSON.parse(localStorage.getItem(KEY)||"[]"))}catch{}
const paint=()=>{stops.forEach((s,i)=>{const ok=done.has(s.id);s.classList.toggle("ok",ok);lis[i].classList.toggle("ok",ok);lis[i].querySelector(".d").textContent=ok?"✓":i+1;const b=s.querySelector(".done");b.textContent=ok?"끝냈어요 ✓":"끝냈어요";b.setAttribute("aria-pressed",ok)});
 document.getElementById("pc").textContent=`${done.size} / ${stops.length}`;
 try{localStorage.setItem(KEY,JSON.stringify([...done]))}catch{}};
stops.forEach(s=>s.querySelector(".done").addEventListener("click",()=>{done.has(s.id)?done.delete(s.id):done.add(s.id);const li=lis[stops.indexOf(s)];li.classList.remove("pop");if(done.has(s.id)){void li.offsetWidth;li.classList.add("pop")}paint()}));
paint();
const apx=[...document.querySelectorAll(".apx a")];
const io=new IntersectionObserver(es=>{es.forEach(e=>{if(!e.isIntersecting)return;const id=e.target.id;
 lis.forEach((li,i)=>li.classList.toggle("now",stops[i].id===id));apx.forEach(a=>a.classList.toggle("now",a.getAttribute("href")==="#"+id));
 const i=stops.findIndex(s=>s.id===id);document.getElementById("pn").textContent=i<0?"찾아보기":`지금 ${i+1}. ${stops[i].dataset.k}`})},{rootMargin:"-35% 0px -60% 0px"});
[...stops,...document.querySelectorAll(".apxsec")].forEach(s=>io.observe(s));


if(document.getElementById("demo")){
/* 교체 신청 예시: 초록 칸(바로 바꾸기) · 노랑 칸(①②③ 이어서 고르기). 앱 교체 화면과 같은 색·화살표 */
const reduce=matchMedia("(prefers-reduced-motion: reduce)").matches;
const days=["월","화","수","목","금"],P=5;
// "요일-교시": [학급, 과목]. 김하늘 선생님의 한 주
const base={"0-0":["1-1","공통국어2"],"1-1":["1-3","공통국어2"],"2-0":["1-2","공통국어2"],"3-2":["1-1","공통국어2"],"0-3":["1-2","공통국어2"],"4-1":["1-3","공통국어2"],"2-3":["2-4","독서와 작문"],"1-4":["1-1","공통국어2"],"4-4":["1-1","자율활동"]};
// 월 1교시(1-1)를 골랐을 때 1-1 반의 다른 수업들
const first={g:{"2-1":["통합사회1","이도윤"],"3-3":["체육1","정민지"],"4-2":["한국사2","한지호"]},y:{"1-2":["공통수학2","박서연"],"0-4":["통합과학2","최우진"]}};
// ② 박서연 선생님 수업이 갈 수 있는 칸. 수 1교시는 김하늘 선생님이 1-2 수업을 하는 시간이라 ①과 바로는 못 바꾼다
const second={g:{"2-0":["통합과학2","최우진"],"3-3":["체육1","정민지"]},s:{"2-1":["통합사회1","이도윤"],"4-2":["한국사2","한지호"],"0-4":["통합과학2","최우진"]}};
// 선생님은 교체 신청 → 승인 뒤 반영, 관리자는 확정하면 바로 반영
const admin=document.body.dataset.role==="admin",SEND=admin?"확정":"교체 신청";
const TT=document.getElementById("tt"),C=document.getElementById("cur"),cap=document.getElementById("cap"),btn=document.getElementById("confirm");
const tabs=[...document.querySelectorAll("#demo .tabs button")];
const el=k=>document.getElementById("c"+k);
const fill=(k,v,cls,third)=>{const c=el(k);c.className="c "+(cls||"");c.innerHTML=v?`${v[0]}<small>${v[1]}</small>${third?`<small>${third}</small>`:""}`:"";if(!v&&!cls)c.className="c w"};
const draw=()=>{TT.className="tb";TT.innerHTML=`<div class="h"></div>`+days.map(d=>`<div class="h">${d}</div>`).join("")+Array.from({length:P},(_,p)=>`<div class="p">${p+1}</div>`+days.map((_,d)=>`<div class="c" id="c${d}-${p}"></div>`).join("")).join("");for(let p=0;p<P;p++)for(let d=0;d<5;d++)fill(`${d}-${p}`,base[`${d}-${p}`])};
const paint2=(set,own)=>{for(const k in base)if(k!=="0-0")el(k).classList.toggle("m",own);for(const t in set)for(const k in set[t])fill(k,["1-1",set[t][k][0]],t,"↔ "+set[t][k][1])};
const badge=(k,n)=>{el(k).classList.add("up","lit");el(k).insertAdjacentHTML("beforeend",`<b class="bn">${n}</b>`)};
// 화살표: 칸 가운데끼리 곧게, 칸 가장자리 조금 앞에서 멈춘다
const arrows=list=>{TT.querySelector(".arr")?.remove();if(!list.length)return;
 const o=TT.getBoundingClientRect(),R=k=>{const r=el(k).getBoundingClientRect();return{x:r.left-o.left+r.width/2,y:r.top-o.top+r.height/2,w:r.width/2+5,h:r.height/2+5}};
 const one=(a,b,two)=>{const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy),ux=dx/len,uy=dy/len,cut=r=>Math.min(r.w/Math.max(Math.abs(ux),.001),r.h/Math.max(Math.abs(uy),.001));
  const p=[a.x+ux*cut(a),a.y+uy*cut(a)],q=[b.x-ux*cut(b),b.y-uy*cut(b)],H=11;
  const hd=(t,s)=>`M${t[0]} ${t[1]}L${t[0]-s*ux*H-uy*4.6} ${t[1]-s*uy*H+ux*4.6}L${t[0]-s*ux*H+uy*4.6} ${t[1]-s*uy*H-ux*4.6}Z`;
  const l=[p[0]+(two?ux*8:0),p[1]+(two?uy*8:0),q[0]-ux*8,q[1]-uy*8],heads=hd(q,1)+(two?hd(p,-1):"");
  return[["#fff",4.6,3.6,.7],["#1d3150",3,2,1]].map(([c,w,j,op])=>`<g opacity="${op}" stroke="${c}" fill="${c}" stroke-linejoin="round"><line pathLength="1" x1="${l[0]}" y1="${l[1]}" x2="${l[2]}" y2="${l[3]}" stroke-width="${w}"/><path d="${heads}" stroke-width="${j}"/></g>`).join("")};
 TT.insertAdjacentHTML("beforeend",`<svg class="arr" aria-hidden="true">${list.map(([a,b,two])=>one(R(a),R(b),two)).join("")}</svg>`)};
const at=(r)=>{const box=TT.parentElement.getBoundingClientRect();C.style.left=(r.left-box.left+r.width*.62)+"px";C.style.top=(r.top-box.top+r.height*.62)+"px"};
const point=k=>at(el(k).getBoundingClientRect());
let run=0,mode="g";const wait=ms=>new Promise(r=>setTimeout(r,reduce?0:ms));
const play=async m=>{mode=m||mode;const my=++run,go=async ms=>{await wait(ms);if(my!==run)throw 0};
 tabs.forEach(b=>b.setAttribute("aria-pressed",b.dataset.m===mode));draw();btn.disabled=true;btn.textContent=SEND;C.style.left="12px";C.style.top="12px";
 const press=async(label,ms)=>{btn.textContent=label;btn.disabled=false;at(btn.getBoundingClientRect());await go(ms)};
 try{
  cap.textContent="바꿀 수업을 누릅니다";await go(700);point("0-0");await go(900);
  el("0-0").classList.add("src","up","lit");paint2(first,true);cap.textContent="옮길 수 있는 칸에 색이 들어옵니다";await go(1500);
  if(mode==="g"){
   point("2-1");await go(800);el("2-1").classList.add("lit");TT.classList.add("focus");arrows([["0-0","2-1",true]]);cap.textContent="초록 칸에 마우스를 올리면 화살표가 나옵니다";
   if(reduce)return;await go(2100);cap.textContent="누르면 확인 창이 뜹니다. 예를 누르면";await press("예",1300);btn.textContent=SEND;btn.disabled=true;arrows([]);draw();fill("0-0",null,"tr");fill("2-1",base["0-0"],"mv");cap.textContent="두 수업이 바뀝니다. 아래에서 복무를 고르고";await go(1700);
  }else{
   point("1-2");await go(900);draw();el("0-0").classList.add("src");paint2(second,false);fill("1-2",["1-1",first.y["1-2"][0]],"y","박서연");badge("0-0",1);badge("1-2",2);arrows([["0-0","1-2"]]);
   cap.textContent="노랑 칸을 누르면 ② 수업이 갈 칸이 나옵니다";await go(2300);point("2-0");await go(800);
   fill("2-0",["1-1","통합과학2"],"g","최우진");badge("2-0",3);el("2-0").classList.add("lit");TT.classList.add("focus");arrows([["0-0","1-2"],["1-2","2-0"],["2-0","0-0"]]);
   cap.textContent="③을 고르면 화살표가 이어집니다";if(reduce)return;await go(2600);cap.textContent="확인 창이 뜨면 예를 누릅니다";
   await press("예",1300);draw();fill("0-0",null,"tr");fill("1-2",base["0-0"],"mv");btn.textContent=SEND;btn.disabled=true;cap.textContent="수업 3개가 바뀝니다. 아래에서 복무를 고르고";await go(1700);
  }
  cap.textContent=SEND+"을 누릅니다";await press(SEND,1200);btn.disabled=true;
  if(admin){btn.textContent="확정됨";cap.textContent="바로 반영되고 관련 선생님께 알림이 갑니다"}
  else{btn.textContent="신청함";draw();el("0-0").insertAdjacentHTML("beforeend","<em>신청 중</em>");cap.textContent="관리자가 승인하면 시간표에 반영됩니다"}
 }catch(e){if(e!==0)throw e}};
tabs.forEach(b=>b.addEventListener("click",()=>play(b.dataset.m)));
document.getElementById("again").addEventListener("click",()=>play());
const io2=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)){play();io2.disconnect()}},{threshold:.4});
draw();io2.observe(document.getElementById("demo"));
}

/* 장식용 QR 무늬(실제 주소 아님) */
const Q=document.getElementById("qr"),pat="111111101100000101101110101101110101100000101111111101000000000110101011010011100101110110100110001011";
if(Q)Q.innerHTML=[...Array(81)].map((_,i)=>`<i class="${pat[i%pat.length]==="1"?"":"o"}"></i>`).join("");
