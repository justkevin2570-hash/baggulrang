/** "2학년 선택A" · "2학년 A세트" → "A세트". 글자를 못 찾으면 학년만 뺀 이름 */
export function shortSetName(name: string): string {
  const letter = name.match(/([A-Z])\s*세트$/)?.[1] ?? name.match(/선택\s*([A-Z])$/)?.[1] ?? name.match(/세트\s*([A-Z])$/)?.[1];
  return letter ? `${letter}세트` : name.replace(/^\d학년\s*/, "");
}

/** 동그라미 표시에 쓸 세트 글자: "A세트" → "A". 글자가 없으면 이름 첫 글자 */
export function setLetter(name: string): string {
  const short = shortSetName(name);
  return short.match(/^([A-Z])세트$/)?.[1] ?? short.charAt(0);
}

/** 세트수업(이동수업 묶음) 표시: 같은 세트 수업을 점선 틀로 묶고 "세트" 이름을 붙인다. 마우스를 올리면 구성 전체를 보여 준다. */
export default function SetFrame({
  name,
  info,
  fixed = true,
  collapsed = false,
  children,
}: {
  name: string;
  info: string;
  fixed?: boolean;
  /** true 면 이름만 보이고, 눌러서 펼치면 과목·선생님이 나온다(학급 시간표: 학생이 섞여 듣는 세트) */
  collapsed?: boolean;
  children: React.ReactNode;
}) {
  // fixed: 여러 반이 나뉘어 듣는 세트수업(시간 고정). 아니면 한 반의 코티칭·함께수업 묶음(함께 이동)
  const title = fixed ? `세트수업 · ${name}\n${info}\n시간을 옮길 수 없어 대강·자습으로만 처리합니다.` : `함께 수업 · ${name}\n${info}\n교체하면 함께 움직입니다.`;
  const head = (
    <>
      <span className="tag tag-swap h-5 shrink-0 px-1.5 text-[11px]">{fixed ? "세트" : "함께"}</span>
      <span className="min-w-0 font-semibold break-keep">{name}</span>
    </>
  );
  if (collapsed) {
    // 학급 시간표: 다른 수업 칸처럼 단순하게 "A세트"만(테두리·배경·표시 없이)
    return (
      <details title={title} className="group">
        <summary className="flex cursor-pointer list-none items-center justify-center gap-1 px-2 py-1 text-sm leading-tight [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 truncate font-semibold">{shortSetName(name)}</span>
          <svg aria-hidden viewBox="0 0 16 16" width="16" height="16" className="shrink-0 text-muted transition-transform group-open:rotate-180">
            <path d="M3.5 6 L8 10.5 L12.5 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="sr-only">자세히 보기</span>
        </summary>
        <div className="flex flex-col divide-y divide-line border-t border-line">{children}</div>
      </details>
    );
  }
  return (
    <div title={title} className="flex flex-col divide-y divide-line rounded-md border-[1.5px] border-dashed border-ink">
      <div className="flex items-center justify-center gap-2 bg-faint px-2.5 py-1.5 text-sm leading-snug">{head}</div>
      {children}
    </div>
  );
}

/** 대상 수업 머리말 등에 붙이는 세트 안내 */
export function SetNotice({ name, info }: { name: string; info: string }) {
  return (
    <div className="mt-4 rounded-md border-[1.5px] border-dashed border-ink bg-white px-4 py-3 text-sm">
      <div className="flex items-center gap-2 font-semibold">
        <span className="tag tag-swap">세트</span>
        {name}
      </div>
      <div className="mt-1 text-muted">{info}</div>
      <div className="mt-1 text-xs text-muted">세트수업은 시간을 옮기지 않습니다. 같은 교과 선생님 대강이나 자습으로 처리하세요.</div>
    </div>
  );
}
