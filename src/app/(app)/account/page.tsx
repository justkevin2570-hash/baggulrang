import { IconBellRinging, IconDownload } from "@tabler/icons-react";
import { requireUser } from "@/lib/server/auth";
import { notifyTokenStatus } from "@/lib/server/notifyApp";
import { formatStamp } from "@/lib/timetable/dates";
import PasswordForm from "@/components/PasswordForm";
import SubmitButton from "@/components/SubmitButton";
import ActionForm from "@/components/ActionForm";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { syncPublicNames } from "@/lib/server/publicNames";
import { PUBLIC_NAME_MAX } from "@/lib/timetable/publicNames";
import { revokeNotifyAction, setMyPublicName } from "./actions";

export const metadata = { title: "내 계정" };

export default async function AccountPage() {
  const user = await requireUser({ allowTemporaryPassword: true });
  const notify = await notifyTokenStatus(user.id);
  // 학교 밖 보기에 보이는 내 이름(교과가 바뀌었으면 먼저 맞춘다)
  if (user.teacherId) await syncPublicNames();
  const [me] = user.teacherId ? await db.select({ publicName: schema.teachers.publicName, auto: schema.teachers.publicNameAuto }).from(schema.teachers).where(eq(schema.teachers.id, user.teacherId)) : [];
  return (
    <div className="max-w-xl space-y-8">
      <div>
        <h1 className="h1">내 계정</h1>
        <p className="text-sm text-muted">아이디: {user.loginId}</p>
      </div>

      {/* PC 알림: 작업 표시줄 트레이 프로그램(브라우저를 닫아 두어도 알림 상자) */}
      <section aria-labelledby="notify-h" className="card space-y-3">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-orange-50 text-orange-700">
            <IconBellRinging size={22} stroke={1.75} aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 id="notify-h" className="h2">
              PC 알림 받기
            </h2>
            <p className="text-sm text-muted">
              {user.role === "admin" ? "새 교체 신청이 들어오면" : "교체 신청이 승인되거나 내 수업이 바뀌면"} 브라우저를 닫아 두어도 화면 오른쪽 아래에 알림 상자가 뜹니다(누를 때까지 남습니다). 작업 표시줄 트레이(시계 옆)에
              작은 아이콘으로 있다가, 30초마다 새 소식을 확인합니다.
            </p>
          </div>
        </div>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>아래 단추로 내려받고 압축을 풉니다.</li>
          <li>
            푼 폴더에서 <b>install.cmd</b>를 더블클릭합니다. &lsquo;Windows의 PC 보호&rsquo; 창이 뜨면 &lsquo;추가 정보 › 실행&rsquo;을 누릅니다.
          </li>
          <li>시계 옆에 코랄색 바꿀랑 아이콘(화살표 세 개가 도는 모양)이 생기면 끝입니다. 다음부터는 컴퓨터를 켜면 저절로 실행됩니다.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-3">
          <a href="/account/notify-app" className="btn-primary" download>
            <IconDownload size={18} stroke={1.75} aria-hidden />
            {notify ? "다시 내려받기" : "알림 프로그램 내려받기"}
          </a>
          {notify && (
            <form action={revokeNotifyAction}>
              <SubmitButton className="btn" confirm="PC 알림 연결을 끊을까요? 설치한 PC의 알림 프로그램은 더 이상 소식을 받지 못합니다.">
                연결 끊기
              </SubmitButton>
            </form>
          )}
        </div>
        <p className="text-xs text-muted">
          {notify
            ? `연결됨 · ${formatStamp(notify.createdAt)}에 내려받음${notify.lastSeenAt ? ` · 마지막 확인 ${formatStamp(notify.lastSeenAt)}` : " · 아직 설치한 PC에서 확인한 적 없음"}. 다시 내려받으면 이전에 설치한 프로그램은 끊깁니다.`
            : "내려받은 파일에는 이 계정 전용 연결 코드가 들어 있습니다(알림 읽기만 가능). 다른 사람에게 주지 마세요."}
          {" "}학교 PC 보안 프로그램이 막으면 정보부에 문의해 주세요.
        </p>
      </section>

      {me && (
        <section aria-labelledby="public-h" className="card space-y-3">
          <h2 id="public-h" className="h2">
            학교 밖 보기에서 내 이름
          </h2>
          <p className="text-sm">
            학교 밖 보기에서 내 이름: <b>{me.publicName || "(없음)"}</b> <span className="text-muted">(공개되는 이름입니다)</span>
          </p>
          <p className="text-sm text-muted">
            학교 밖에서 휴대폰으로 보는 시간표에는 실명 대신 이 이름이 보입니다. {me.auto ? "지금은 교과명으로 정해진 이름입니다." : "직접 정한 이름입니다."}
            {!me.publicName && " 교과가 비어 있어 이름이 없습니다(학교 밖 보기 선생님 목록에 나오지 않음)."} 한글·영문·숫자로 {PUBLIC_NAME_MAX}자까지(예: 김쌤, 국어김), 실명이 들어간 이름이나 다른 선생님이 쓰는 이름은 안 됩니다. 비우고
            저장하면 교과명으로 돌아갑니다.
          </p>
          <ActionForm action={setMyPublicName} className="flex flex-wrap items-center gap-2">
            <input name="publicName" defaultValue={me.auto ? "" : (me.publicName ?? "")} placeholder={me.auto ? (me.publicName ?? "") : ""} maxLength={PUBLIC_NAME_MAX} className="input w-[160px]" aria-label="공개 이름" autoComplete="off" />
            <SubmitButton className="btn">저장</SubmitButton>
          </ActionForm>
        </section>
      )}

      <section aria-labelledby="pw-h" className="space-y-3">
        <h2 id="pw-h" className="h2">
          비밀번호 바꾸기
        </h2>
        <PasswordForm />
      </section>
    </div>
  );
}
