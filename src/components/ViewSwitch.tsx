import Link from "next/link";
import { IconArrowsExchange, IconEye } from "@tabler/icons-react";

/**
 * 관리자 시간표 화면 맨 위 [보기 | 바꾸기] 전환. 같은 선생님(또는 학급)을 그대로 이어서 연다.
 * 관리자 메뉴의 '시간표' 하나로 보기(/timetable)와 교체(/swap)를 오간다.
 */
export default function ViewSwitch({ current, teacherId, classId, hint = true }: { current: "view" | "swap"; hint?: boolean; teacherId?: number | null; classId?: number | null }) {
  const viewHref = teacherId ? `/timetable?view=teacher&id=${teacherId}` : classId ? `/timetable?view=class&id=${classId}` : "/timetable";
  const swapHref = teacherId ? `/swap?t=${teacherId}` : classId ? `/swap?c=${classId}` : "/swap";
  const item = (on: boolean) => `flex min-h-10 items-center gap-1.5 px-5 text-[15px] ${on ? "bg-ink font-semibold text-white" : "bg-white hover:bg-paper"}`;
  return (
    <nav aria-label="시간표 보기와 바꾸기" className="flex items-center gap-3 print:hidden">
      <div className="seg inline-flex overflow-hidden border border-edge">
        <Link href={viewHref} aria-current={current === "view" ? "page" : undefined} className={item(current === "view")}>
          <IconEye size={17} stroke={1.75} aria-hidden />
          보기
        </Link>
        <Link href={swapHref} aria-current={current === "swap" ? "page" : undefined} title="수업을 옮기거나 대강 넣기" className={`${item(current === "swap")} border-l border-edge`}>
          <IconArrowsExchange size={17} stroke={1.75} aria-hidden />
          바꾸기
        </Link>
      </div>
      {hint && <span className="hidden text-[13px] text-muted sm:inline">수업을 누르면 옮길 수 있는 칸이 초록·노랑으로 보입니다</span>}
    </nav>
  );
}
