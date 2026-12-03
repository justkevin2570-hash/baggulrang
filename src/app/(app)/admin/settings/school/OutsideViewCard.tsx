import ActionForm from "@/components/ActionForm";
import CopyLink from "@/components/CopyLink";
import SubmitButton from "@/components/SubmitButton";
import { outsideStatus } from "@/lib/server/outsideView";
import { disableOutside, enableOutside, replaceOutsideToken, uploadOutsideNow } from "./outsideActions";

const TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";
const ORG_URL = "https://github.com/account/organizations/new?plan=free";
const MANUAL_URL = "https://github.com/justkevin2570-hash/baggulrang/blob/master/docs/outside-view.md";

/** "2026-12-03T05:10:00Z" → "12월 3일 오후 2:10" */
function when(iso?: string) {
  if (!iso) return "아직 없음";
  const t = new Date(Date.parse(iso) + 9 * 3600_000);
  const h = t.getUTCHours();
  return `${t.getUTCMonth() + 1}월 ${t.getUTCDate()}일 ${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${String(t.getUTCMinutes()).padStart(2, "0")}`;
}

/** 관리 › 학교 설정 › 학교 밖 보기 */
export default function OutsideViewCard() {
  const st = outsideStatus();
  return (
    <section id="outside" className="card space-y-3">
      <div className="h2">학교 밖 보기 (학교 PC가 꺼져도)</div>
      <p className="text-sm text-muted">
        학교 밖에서도 휴대폰으로 시간표를 볼 수 있는 주소를 만듭니다. 이 PC가 <b className="text-ink">선생님 실명·복무를 뺀 시간표 사본</b>을 학교 GitHub 조직에 올려 두므로, PC가 꺼져 있어도 열립니다. 선생님은
        공개 이름(국어1 등)으로만 보이고, 교체·대강·자습·행사는 반영됩니다. 주소를 아는 사람은 누구나 볼 수 있습니다.{" "}
        <a className="underline underline-offset-4" href={MANUAL_URL} target="_blank" rel="noreferrer">
          설명서
        </a>
      </p>

      {st ? (
        <div className="space-y-3 text-sm">
          <CopyLink path={st.url} qr label="학교 밖 보기" />
          <ul className="space-y-1">
            <li>
              마지막으로 올린 때: <b>{when(st.lastUploadAt)}</b> <span className="text-muted">(바뀌면 1~2분 안에, 바뀌지 않아도 하루에 한 번 올립니다. 이 PC와 바꿀랑이 켜져 있어야 합니다)</span>
            </li>
            <li>
              GitHub: <span className="mono">{st.org}/{st.repo}</span>
            </li>
            <li>
              열쇠 만료: {st.tokenExpiresAt ? <b className={st.expiresInDays != null && st.expiresInDays <= 14 ? "text-red-700" : ""}>{st.tokenExpiresAt}{st.expiresInDays != null && st.expiresInDays <= 14 ? ` (${Math.max(0, st.expiresInDays)}일 남음)` : ""}</b> : "만료 없음"}
            </li>
          </ul>
          {st.lastError && (
            <p className="box-warn">
              올리지 못했습니다({when(st.lastErrorAt)}): {st.lastError}
              <br />
              잠시 뒤 저절로 다시 해 봅니다.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <ActionForm action={uploadOutsideNow}>
              <SubmitButton className="btn">지금 올리기</SubmitButton>
            </ActionForm>
          </div>
          <details className="rounded-md border border-line p-3">
            <summary className="cursor-pointer font-semibold">열쇠 바꾸기 (만료·오류 때)</summary>
            <p className="mt-2 text-muted">
              <a className="underline underline-offset-4" href={TOKEN_URL} target="_blank" rel="noreferrer">
                새 열쇠 만들기
              </a>
              에서 처음과 같이 만들어(Resource owner: <b className="mono text-ink">{st.org}</b>) 붙여 넣으세요.
            </p>
            <ActionForm action={replaceOutsideToken} reset className="mt-2 flex flex-wrap items-center gap-2">
              <input name="token" type="password" autoComplete="off" required placeholder="github_pat_…" className="input min-w-[260px] flex-1" aria-label="새 열쇠" />
              <SubmitButton className="btn">열쇠 바꾸기</SubmitButton>
            </ActionForm>
          </details>
          <details className="rounded-md border border-line p-3">
            <summary className="cursor-pointer font-semibold">끄기</summary>
            <ActionForm action={disableOutside} className="mt-2 flex flex-wrap items-center gap-2">
              <SubmitButton name="delete" value="1" className="btn-danger" confirm="학교 밖 보기를 끄고 GitHub 저장소도 지울까요? 지금 주소는 더 열리지 않습니다.">
                끄고 저장소도 지우기
              </SubmitButton>
              <SubmitButton name="delete" value="0" className="btn" confirm="올리기만 멈출까요? 지금 주소에는 마지막 시간표가 그대로 남습니다.">
                올리기만 멈추기
              </SubmitButton>
            </ActionForm>
          </details>
        </div>
      ) : (
        <ol className="list-decimal space-y-3 pl-5 text-sm">
          <li>
            <b>GitHub 가입</b>: 관리자 선생님 본인 계정으로 <a className="underline underline-offset-4" href="https://github.com/signup" target="_blank" rel="noreferrer">github.com</a>에 가입합니다(이미 있으면 그 계정).
          </li>
          <li>
            <b>학교 조직 만들기</b>:{" "}
            <a className="btn" href={ORG_URL} target="_blank" rel="noreferrer">
              조직 만들기
            </a>{" "}
            무료(Free)로 만들고, 조직 이름(영문)을 적어 둡니다. 예: <span className="mono">oo-high-timetable</span>. 이 이름이 주소에 들어갑니다.
          </li>
          <li>
            <b>열쇠 만들기</b>:{" "}
            <a className="btn" href={TOKEN_URL} target="_blank" rel="noreferrer">
              열쇠 만들기
            </a>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">
              <li>Token name: 바꿀랑 학교 밖 보기 · Expiration: 1년(366일)까지</li>
              <li>
                <b className="text-ink">Resource owner: 2번에서 만든 조직</b>(본인 계정이 아님)
              </li>
              <li>Repository access: All repositories</li>
              <li>
                Permissions › Repository: <b className="text-ink">Administration, Contents, Pages</b> 를 모두 Read and write
              </li>
              <li>Generate token 을 누르고 나온 글자(github_pat_…)를 복사합니다. 조직이 승인을 요구하면 조직 설정 › Personal access tokens 에서 승인합니다.</li>
            </ul>
          </li>
          <li>
            <b>붙여 넣고 켜기</b>: 이 PC가 열쇠를 확인하고 저장소를 만들어 시간표를 올린 뒤 주소를 알려 줍니다. 열쇠는 이 PC에만 저장되고 화면·백업에는 나오지 않습니다.
            <ActionForm action={enableOutside} className="mt-2 flex flex-wrap items-center gap-2">
              <input name="org" required placeholder="조직 이름(영문)" className="input w-[200px]" aria-label="조직 이름" autoComplete="off" />
              <input name="token" type="password" required placeholder="github_pat_…" className="input min-w-[240px] flex-1" aria-label="열쇠" autoComplete="off" />
              <SubmitButton className="btn-primary">켜기</SubmitButton>
            </ActionForm>
          </li>
        </ol>
      )}
    </section>
  );
}
