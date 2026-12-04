/**
 * 운영 서버(production)는 DB 위치(DB_FILE)를 꼭 받아야 한다(10차 점검 AE14). 없이 켜면 실행 폴더 안에 빈 DB 를 만들어
 * 모든 화면이 오류가 되고, 다음 업데이트 때 실행 폴더와 함께 사라진다. 학교 PC 는 run-server.ps1 이 알려 준다.
 * 개발(next dev)·시험·빌드에서는 예전처럼 data\timetable.db. 문제가 없으면 null, 있으면 까닭
 */
export function missingDbFile(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.NODE_ENV === "production" && !env.DB_FILE && env.NEXT_PHASE !== "phase-production-build"
    ? "DB 위치(DB_FILE)를 받지 못해 서버를 켜지 않습니다. 학교 PC 는 PC 를 다시 켜면 알맞게 켜집니다(scripts\\run-server.ps1)."
    : null;
}
