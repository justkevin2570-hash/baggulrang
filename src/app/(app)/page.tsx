import { redirect } from "next/navigation";
import { requireUser } from "@/lib/server/auth";

/** 첫 화면: 관리자는 '오늘', 선생님은 시간표 */
export default async function Home() {
  const user = await requireUser();
  redirect(user.role === "admin" ? "/admin" : "/timetable");
}
