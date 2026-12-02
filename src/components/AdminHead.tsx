import Link from "next/link";
import { IconAlertTriangle, IconChevronLeft, IconCircleCheck } from "@tabler/icons-react";

/** 관리 화면 공통 머리: '← 관리' 돌아가기, 제목, 짧은 설명 */
export default function AdminHead({ title, children, right }: { title: string; children?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
      <div className="min-w-0">
        <Link href="/admin/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <IconChevronLeft size={16} stroke={1.75} aria-hidden />
          관리
        </Link>
        <h1 className="h1">{title}</h1>
        {children && <p className="mt-1 max-w-[720px] text-sm text-muted">{children}</p>}
      </div>
      {right}
    </div>
  );
}

/** 저장 결과·오류 상자(관리 화면 공통 모양) */
export function Notice({ error, saved, children }: { error?: string; saved?: boolean; children?: React.ReactNode }) {
  return (
    <>
      {error && (
        <div role="alert" className="box-warn flex gap-2.5 p-4 text-sm whitespace-pre-line">
          <IconAlertTriangle size={18} stroke={1.75} className="mt-px shrink-0 text-red-600" aria-hidden />
          <div className="min-w-0">{error}</div>
        </div>
      )}
      {saved && !error && (
        <div role="status" className="box flex gap-2.5 p-4 text-sm font-semibold">
          <IconCircleCheck size={18} stroke={1.75} className="mt-px shrink-0 text-green-700" aria-hidden />
          <div className="min-w-0">{children ?? "저장되었습니다."}</div>
        </div>
      )}
    </>
  );
}
