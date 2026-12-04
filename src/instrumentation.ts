/** 서버가 켜질 때 한 번: DB 위치 확인, 서버 기록 크기 상한, 학교 밖 보기 자동 올리기(켜져 있을 때만 실제로 올린다) */
export async function register() {
  // 이 모양(if 안에서 import)이어야 edge 묶음에서 Node 전용 모듈이 빠진다
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.NEXT_PHASE === "phase-production-build") return;
    const { missingDbFile } = await import("./lib/missingDbFile");
    const missing = missingDbFile();
    if (missing) {
      console.error(missing);
      process.exit(1);
    }
    if (process.env.NODE_ENV === "production") {
      const { capOutput } = await import("./lib/server/logCap");
      capOutput();
    }
    const { startOutsideViewLoop } = await import("./lib/server/outsideView");
    startOutsideViewLoop();
  }
}
