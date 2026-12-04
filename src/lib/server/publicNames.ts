import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { assignPublicNames, cleanPublicName, publicNameError, unsafePublicName } from "@/lib/timetable/publicNames";

const loadRows = () =>
  db
    .select({
      id: schema.teachers.id,
      name: schema.teachers.name,
      department: schema.teachers.department,
      active: schema.teachers.active,
      sortOrder: schema.teachers.sortOrder,
      publicName: schema.teachers.publicName,
      publicNameAuto: schema.teachers.publicNameAuto,
    })
    .from(schema.teachers);

/** 앱이 정하는 공개 이름(교과명·번호)을 지금 선생님·교과에 맞춘다. 바뀐 수를 돌려준다 */
export async function syncPublicNames(): Promise<number> {
  let rows = await loadRows();
  // 예전 규칙으로 저장된 직접 정한 이름 중 지금 규칙에 걸리는 것(실명·보이지 않는 글자 등)은 앱이 정하는 이름으로 되돌린다(AE7)
  const bad = rows.filter((t) => !t.publicNameAuto && t.publicName && unsafePublicName(cleanPublicName(t.publicName), rows));
  for (const t of bad) await db.update(schema.teachers).set({ publicName: null, publicNameAuto: true }).where(eq(schema.teachers.id, t.id));
  if (bad.length) rows = await loadRows();
  const changes = assignPublicNames(rows);
  for (const [id, publicName] of changes) await db.update(schema.teachers).set({ publicName }).where(eq(schema.teachers.id, id));
  return changes.size + bad.length;
}

/**
 * 공개 이름을 직접 정한다. 비우면 앱이 정하는 이름(교과명·번호)으로 돌아간다.
 * @returns 문제가 있으면 까닭, 없으면 null
 */
export async function setPublicName(teacherId: number, raw: string): Promise<string | null> {
  const rows = await loadRows();
  const me = rows.find((t) => t.id === teacherId);
  if (!me) return "선생님을 찾을 수 없습니다.";
  const name = cleanPublicName(raw);
  if (name === (me.publicName ?? "")) return null;
  const err = publicNameError(name, teacherId, rows);
  if (err) return err;
  await db
    .update(schema.teachers)
    .set(name ? { publicName: name, publicNameAuto: false } : { publicName: null, publicNameAuto: true })
    .where(eq(schema.teachers.id, teacherId));
  if (!name) await syncPublicNames();
  return null;
}
