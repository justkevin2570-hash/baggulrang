/**
 * DB 마이그레이션(drizzle/ 폴더의 SQL)을 적용한다. 서버가 켜질 때마다 먼저 실행된다(scripts/run-server.ps1).
 * DB 파일이 없으면 새로 만든다. 이미 적용된 것은 건너뛴다(기록표 __drizzle_migrations).
 * 실행용 묶음에는 개발 도구(drizzle-kit)를 넣지 않으려고 drizzle-orm 의 migrator 를 직접 부른다.
 */
import path from "node:path";
import fs from "node:fs";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";

async function main() {
  const file = path.resolve(process.env.DB_FILE || path.join(process.cwd(), "data", "timetable.db"));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const client = createClient({ url: "file:" + file.split("\\").join("/") });
  try {
    await client.execute("PRAGMA journal_mode = WAL");
    await client.execute("PRAGMA busy_timeout = 10000");
    await migrate(drizzle(client), { migrationsFolder: process.env.MIGRATIONS_DIR ?? "./drizzle" });
    await client.execute("PRAGMA foreign_keys = ON");
    const bad = await client.execute("PRAGMA foreign_key_check");
    if (bad.rows.length) console.warn(`주의: 서로 맞지 않는 연결(외래 키) ${bad.rows.length}건이 있습니다.`);
    console.log(`DB 마이그레이션을 확인했습니다: ${file}`);
  } finally {
    client.close();
  }
}

main().catch((e) => {
  console.error("DB 마이그레이션에 실패했습니다:", e);
  process.exit(1);
});
