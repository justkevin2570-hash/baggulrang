/**
 * 조작한 엑셀로 서버가 멈추지 않는다(10차 점검 AE8).
 * 터무니없는 줄·칸 번호는 바로 안내하고, 닫히지 않은 태그가 많아도 한 번만 훑고 끝낸다.
 */
import { describe, expect, it } from "vitest";
import { readXlsx, XlsxError } from "@/lib/import/xlsx";
import { writeXlsx, zip } from "@/lib/import/xlsxWrite";

const enc = new TextEncoder();
const book = (sheet: string, shared = "<sst></sst>") =>
  zip([
    ["xl/workbook.xml", enc.encode('<workbook><sheets><sheet name="시트" sheetId="1" r:id="rId1"/></sheets></workbook>')],
    ["xl/_rels/workbook.xml.rels", enc.encode('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>')],
    ["xl/sharedStrings.xml", enc.encode(shared)],
    ["xl/worksheets/sheet1.xml", enc.encode(`<worksheet><sheetData>${sheet}</sheetData></worksheet>`)],
  ]);

/** 1초 안에 끝나야 한다 */
const timed = (f: () => unknown) => {
  const t = performance.now();
  let err: unknown = null;
  try {
    f();
  } catch (e) {
    err = e;
  }
  expect(performance.now() - t).toBeLessThan(1000);
  return err;
};

describe("조작한 엑셀", () => {
  it("줄 번호 5천만 → 바로 안내", () => {
    const err = timed(() => readXlsx(book('<row r="50000000"><c r="A50000000" t="inlineStr"><is><t>x</t></is></c></row>')));
    expect(err).toBeInstanceOf(XlsxError);
    expect(String((err as Error).message)).toMatch(/시간표 양식이 아닌 것 같습니다/);
  });

  it("열 XFD… → 바로 안내", () => {
    expect(timed(() => readXlsx(book('<row r="1"><c r="XFD1"><v>1</v></c></row>')))).toBeInstanceOf(XlsxError);
    expect(timed(() => readXlsx(book(`<row r="1"><c r="${"Z".repeat(5000)}1"><v>1</v></c></row>`)))).toBeInstanceOf(XlsxError);
  });

  it("닫히지 않은 <c> 20만 개, <c > 100만 개, 닫히지 않은 <t>·<si> 가 많아도 금방 끝남", () => {
    timed(() => readXlsx(book(`<row r="1">${"<c r=\"A1\">".repeat(200000)}</row>`)));
    timed(() => readXlsx(book(`<row r="1">${"<c >".repeat(1000000)}</row>`)));
    timed(() => readXlsx(book(`<row r="1"><c t="inlineStr"><is>${"<t>".repeat(300000)}</is></c></row>`)));
    timed(() => readXlsx(book('<row r="1"><c t="s"><v>0</v></c></row>', `<sst>${"<si><t>".repeat(300000)}</sst>`)));
    timed(() => readXlsx(book(`${"<row r=\"1\">".repeat(300000)}`)));
  });

  it("보통 시간표 양식은 그대로 읽힘", () => {
    const sheets = readXlsx(
      writeXlsx({ name: "시간표", rows: [[{ v: "이름" }, { v: "월1" }], [{ v: "김국어" }, { v: "1-1 국어" }]] } as never),
    );
    expect(sheets[0].rows).toEqual([
      ["이름", "월1"],
      ["김국어", "1-1 국어"],
    ]);
  });
});
