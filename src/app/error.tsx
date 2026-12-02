"use client";

/** 화면을 그리다 오류가 났을 때 */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-md space-y-4 p-6">
        <h1 className="h2">화면을 불러오지 못했습니다</h1>
        <p className="text-sm text-muted">잠시 뒤에 다시 해 보세요. 계속 안 되면 관리자에게 알려 주세요.</p>
        <div className="flex gap-2">
          <button type="button" className="btn-primary" onClick={() => reset()}>
            다시 시도
          </button>
          <a className="btn" href="/timetable">
            시간표로 가기
          </a>
        </div>
      </div>
    </div>
  );
}
