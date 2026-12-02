import Link from "next/link";

/** 없는 주소 */
export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-md space-y-4 p-6">
        <h1 className="h2">없는 화면입니다</h1>
        <p className="text-sm text-muted">주소가 바뀌었거나 잘못 들어왔습니다.</p>
        <Link className="btn-primary" href="/timetable">
          시간표로 가기
        </Link>
      </div>
    </div>
  );
}
