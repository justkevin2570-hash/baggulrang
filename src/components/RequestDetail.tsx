import { IconArrowRight } from "@tabler/icons-react";
import type { RequestView } from "@/lib/server/requestView";

/** 교체 신청 내용: 수업마다 한 줄씩(원래 → 옮길 곳) 표 */
export default function RequestDetail({ view }: { view: RequestView }) {
  const { lines } = view;

  if (!lines.length) return null;
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full max-w-[44rem] border-collapse text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="py-1.5 pr-4 font-semibold">수업</th>
              <th className="py-1.5 pr-3 font-semibold">원래</th>
              <th aria-label="바뀜" className="w-8" />
              <th className="py-1.5 font-semibold">바뀐 뒤</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key} className={`border-b border-line last:border-b-0 ${l.other ? "bg-amber-50" : ""}`}>
                <td className="py-2 pr-4 align-middle">
                  <b className="font-semibold">
                    {l.cls} {l.subj}
                  </b>
                  {l.other &&
                    l.teachers.map((t) => (
                      <span key={t} className="block text-xs text-amber-900">
                        {t} 선생님 수업
                      </span>
                    ))}
                </td>
                <td className="mono w-px py-2 pr-3 align-middle whitespace-nowrap">{l.from}</td>
                <td className="py-2 align-middle text-[#D85A30]">
                  <IconArrowRight size={16} stroke={2} aria-hidden />
                </td>
                <td className="py-2 align-middle">
                  {l.to && <b className="mono font-semibold whitespace-nowrap">{l.to}</b>}
                  {l.to && l.change && " · "}
                  {l.change && <span className={l.to ? "" : "font-semibold"}>{l.change}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
