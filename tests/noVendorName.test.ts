import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { buildListWorkbook } from "@/lib/import/listSheet";
import { buildTeacherSheet } from "@/lib/import/exportSheet";
import { writeXlsx } from "@/lib/import/xlsxWrite";
import { readXlsx } from "@/lib/import/xlsx";

/**
 * 특정 회사의 시간표 프로그램 이름은 앱 화면·안내 글·내려받는 엑셀 어디에도 쓰지 않는다.
 * (이 파일에도 그 이름을 그대로 적지 않으려고 유니코드로 적는다)
 */
const NAME = new RegExp("\\uCEF4\\uC2DC\\uAC04|" + ["com", "cigan"].join(""), "i");
const root = path.join(__dirname, "..");
const SKIP = new Set(["node_modules", ".next", ".git", "data", "icon-drafts"]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(tsx?|md|html|ps1|cmd|json|css|txt)$/.test(name) ? [p] : [];
  });
}

describe("프로그램 이름을 쓰지 않는다", () => {
  it("소스·안내 문서·설치 스크립트", () => {
    const hits = ["src", "docs", "scripts", "tests", "public"]
      .flatMap((d) => {
        try {
          return files(path.join(root, d));
        } catch {
          return [];
        }
      })
      .filter((f) => NAME.test(readFileSync(f, "utf8")))
      .map((f) => path.relative(root, f));
    expect(hits).toEqual([]);
  });

  it("내려받는 엑셀 두 가지", () => {
    const teachers = [{ id: 1, name: "김민준", homeroom: "1-1", note: null }];
    const lessons = [{ teacherId: 1, weekday: 1, period: 1, subject: "한국사2", groupName: null, classes: ["1-1"], displayClass: "1-1" }];
    const grid = readXlsx(writeXlsx(buildTeacherSheet({ term: "2026학년도 2학기", periodsPerDay: [7, 7, 7, 7, 7], teachers, lessons, classes: ["1-1"] })));
    const list = readXlsx(
      writeXlsx(
        buildListWorkbook({
          term: "2026학년도 2학기",
          periodsPerDay: [7, 7, 7, 7, 7],
          teachers: [{ name: "김민준", department: "사회", homeroom: "1-1", note: null }],
          lessons: [{ weekday: 1, period: 1, classes: ["1-1"], subject: "한국사2", teacher: "김민준", groupName: null, room: null }],
          departments: ["사회"],
          classes: ["1-1"],
          rooms: [],
        }),
      ),
    );
    for (const s of [...grid, ...list]) expect(s.rows.map((r) => r.join(" ")).join("\n"), s.name).not.toMatch(NAME);
  });
});
