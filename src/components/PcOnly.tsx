import Link from "next/link";
import { PC_ONLY_MESSAGE } from "@/lib/device";

/** 휴대폰에서 교체 화면을 열었을 때: PC에서 하라고 알리고 볼 수 있는 곳으로 안내 */
export default function PcOnly() {
  return (
    <div className="box-warn space-y-3 px-4 py-4">
      <p className="text-[17px] font-bold">{PC_ONLY_MESSAGE}</p>
      <p className="text-[15px]">교실·교무실 PC에서 바꿀랑에 들어가 &lsquo;교체&rsquo;를 눌러 주세요. 휴대폰에서는 시간표와 신청 내역을 볼 수 있습니다.</p>
      <div className="flex flex-wrap gap-2">
        <Link href="/timetable" className="btn min-h-11">
          시간표 보기
        </Link>
        <Link href="/requests" className="btn min-h-11">
          신청 내역
        </Link>
      </div>
    </div>
  );
}
