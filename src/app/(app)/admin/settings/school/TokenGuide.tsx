/**
 * 학교 밖 보기 열쇠(GitHub 토큰) 만드는 방법. '설정 방법'을 누르면 펼쳐진다.
 * 처음 켤 때와 열쇠를 바꿀 때 함께 쓴다. 잘 보이게 파란색(앱 테마의 blue-* 는 회색으로 바꿔 두어 색을 직접 적음).
 */
export default function TokenGuide({ org }: { /** 이미 켠 뒤라면 그 조직 이름 */ org?: string }) {
  const owner = org ? <b className="mono">{org}</b> : <b>2번에서 만든 조직</b>;
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-[15px] font-semibold text-[#1d4ed8] underline underline-offset-4 hover:text-[#1e3a8a]">설정 방법</summary>
      <div className="mt-2 space-y-3 rounded-md border border-[#bfd3fb] bg-[#eff5ff] p-3 text-sm text-ink">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>
            <b>Resource owner</b>: {owner}를 고릅니다(내 계정 아님). <span className="text-[#1e40af]">가장 먼저 고르세요. 그래야 아래 기간에 1년이 나옵니다.</span>
          </li>
          <li>
            <b>Token name</b>: <span className="mono">baggulrang-outside-view</span> (영어로)
          </li>
          <li>
            <b>Expiration</b>: <b>366 days</b>(1년). 만료 2주 전부터 관리 › 오늘에 알림이 뜹니다.
          </li>
          <li>
            <b>Repository access</b>: <b>All repositories</b>
          </li>
          <li>
            <b>Permissions</b>: <b>+ Add permissions</b> → <b>Administration · Contents · Pages</b> 체크 → 셋 다 <b>Read and write</b>로 바꿉니다. (Metadata는 저절로 들어갑니다. Organization·Account 권한은
            필요 없습니다.)
          </li>
          <li>
            <b>Generate token</b> → 확인 창에서 한 번 더 <b>Generate token</b> → 나온 <span className="mono">github_pat_…</span>를 바로 복사합니다(창을 닫으면 다시 볼 수 없습니다).
          </li>
        </ol>
        <div>
          <p className="font-semibold">안 될 때</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <b>Generate token을 눌러도 그대로</b>: 확인 창을 닫고 양식에 빨간 오류가 있는지 봅니다. 이름은 영어로, 기간은 1년 이하로.
            </li>
            <li>
              <b>&lsquo;조직을 찾지 못했습니다&rsquo;·&lsquo;저장소를 만들 수 없습니다&rsquo;(404)</b>: 열쇠의 Resource owner가 조직인지, 조직 이름 칸에 <b>조직 주소 github.com/○○○의 ○○○</b>를 적었는지(열쇠 이름이 아님) 확인합니다.
            </li>
            <li>
              <b>&lsquo;승인하지 않았습니다&rsquo;</b>: 조직 › Settings › Personal access tokens › <b>Pending requests</b>에서 Approve 합니다.
            </li>
          </ul>
        </div>
      </div>
    </details>
  );
}
