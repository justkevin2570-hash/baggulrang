/**
 * 처음 설치: 데모 데이터 없이 관리자 계정 하나만 만든다(기존 데이터는 건드리지 않음).
 * 실행: npm run db:setup -- <아이디> <비밀번호>
 *   예) npm run db:setup -- admin MyPassw0rd!
 * 같은 아이디가 이미 있으면 그 계정의 비밀번호를 바꾸고 관리자로 만든다(관리자 비밀번호를 잊었을 때).
 */
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { client, db } from "../src/db";
import * as s from "../src/db/schema";
import { passwordRuleError } from "../src/lib/passwordRules";

async function main() {
  const [loginId, password] = process.argv.slice(2).map((x) => x.trim());
  if (!loginId || !password) {
    console.error("사용법: npm run db:setup -- <아이디> <비밀번호>");
    process.exitCode = 1;
    return;
  }
  const rule = passwordRuleError(password, loginId);
  if (rule) {
    console.error(rule);
    process.exitCode = 1;
    return;
  }

  // 학교 설정이 없으면 기본값으로 한 줄 만든다(관리 화면에서 고침)
  await db.insert(s.settings).values({ id: 1 }).onConflictDoNothing();

  const passwordHash = await bcrypt.hash(password, 10);
  const [existing] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.loginId, loginId));
  if (existing) {
    await db.update(s.users).set({ passwordHash, role: "admin" }).where(eq(s.users.id, existing.id));
    await db.delete(s.sessions).where(eq(s.sessions.userId, existing.id)); // 로그인돼 있던 곳은 다시 로그인
    console.log(`'${loginId}' 계정의 비밀번호를 바꾸고 관리자로 만들었습니다.`);
  } else {
    await db.insert(s.users).values({ loginId, name: "관리자", passwordHash, role: "admin", teacherId: null });
    console.log(`관리자 계정 '${loginId}'를 만들었습니다. 로그인한 뒤 관리 화면에서 학교 설정과 시간표 가져오기를 하세요.`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => client.close());
