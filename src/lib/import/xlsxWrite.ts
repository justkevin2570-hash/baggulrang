import { deflateRawSync } from "node:zlib";

/**
 * 외부 라이브러리 없이 .xlsx 를 만든다(시트 여러 개, 글자·숫자·수식, 셀 병합, 열 너비, 간단한 서식, 고르기 목록, 거르기).
 */
/** text·boxText: '텍스트' 서식 칸(엑셀이 2-1 을 2월 1일로 바꾸지 않음) */
/**
 * headReq: 꼭 적을 칸의 머리(코랄) · head: 비워도 되는 칸의 머리(회색)
 * boxLeft: 테두리 + 왼쪽 정렬(이름·과목처럼 글자인 칸) · boxWrap: 테두리 + 왼쪽 위 + 줄바꿈(긴 설명)
 * section: 소제목 · note: 회색 작은 설명(줄바꿈) · headLeft: 왼쪽 정렬 머리
 * boxDay·headDay·gapDay: 요일이 시작하는 칸(왼쪽 굵은 선) · gap·gapDay: 선생님 사이 회색 띠
 * noteLine: 회색 설명(줄바꿈 없이 옆 칸으로 이어짐)
 */
export type CellStyle =
  | "plain" | "box" | "head" | "title" | "wrap" | "text" | "boxText" | "prompt" | "headReq" | "boxLeft" | "boxWrap" | "section" | "note" | "headLeft"
  | "boxDay" | "headDay" | "gap" | "gapDay" | "noteLine";
export type Cell = { v: string | number; style?: CellStyle; formula?: boolean } | null;
export type WriteSheet = {
  name: string;
  rows: Cell[][];
  merges?: string[];
  colWidths?: Record<number, number>;
  /** 열 전체의 서식(새로 적는 칸에도 적용). 예: { 2: "text" } = C열은 텍스트 칸 */
  colStyles?: Record<number, CellStyle>;
  rowHeights?: Record<number, number>;
  /** 머리글 줄 고정(이 줄 수만큼) */
  freezeRows?: number;
  freezeCols?: number;
  /** 인쇄할 때 쪽마다 반복할 줄(1부터, 예: [5, 5]) */
  printTitleRows?: [number, number];
  /**
   * 고르기 목록(데이터 유효성 검사). list 는 '"월,화,수"' 같은 글자 목록이나 "'목록'!$A$2:$A$200" 같은 범위.
   * strict 면 목록에 없는 값을 막고, 아니면 목록은 고르기 편하게 보여 주기만 한다.
   * list 없이 prompt 만 주면 칸을 눌렀을 때 적는 법 말풍선만 띄운다(promptTitle 은 32자, prompt 는 255자까지).
   */
  validations?: { sqref: string; list?: string; strict?: boolean; prompt?: string; promptTitle?: string }[];
  /** 시트 탭 색(예: "FF6F61") */
  tabColor?: string;
  /** 조건부 서식: 값이 1보다 크면 빨강(warn), 0이면 흐리게(dim) */
  highlights?: { sqref: string; warnAbove?: number; dimZero?: boolean }[];
  /** 머리줄 거르기 단추를 붙일 범위(예: "A1:G900") */
  autoFilter?: string;
  /** 숨긴 시트(고르기 목록 재료) */
  hidden?: boolean;
  /** 세로로 인쇄(기본은 가로) */
  portrait?: boolean;
};

const STYLE_INDEX: Record<CellStyle, number> = { plain: 0, box: 1, head: 2, title: 3, wrap: 4, text: 5, boxText: 6, prompt: 7, headReq: 8, boxLeft: 9, boxWrap: 10, section: 11, note: 12, headLeft: 13,
  boxDay: 14, headDay: 15, gap: 16, gapDay: 17, noteLine: 18 };

/** XML에 넣을 수 없는 제어문자(한글·엑셀에서 붙여 넣은 글에 섞이기도 함)는 빼야 엑셀이 파일을 연다 */
const esc = (s: string) => s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function colName(c: number): string {
  let s = "";
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function sheetXml(sh: WriteSheet, selected = true): string {
  const rows = sh.rows
    .map((row, r) => {
      const cells = row
        .map((cell, c) => {
          if (!cell) return "";
          const ref = `${colName(c)}${r + 1}`;
          const s = STYLE_INDEX[cell.style ?? "plain"];
          if (cell.formula) return `<c r="${ref}" s="${s}"><f>${esc(String(cell.v))}</f></c>`;
          if (typeof cell.v === "number") return `<c r="${ref}" s="${s}"><v>${cell.v}</v></c>`;
          if (cell.v === "") return `<c r="${ref}" s="${s}"/>`;
          return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(cell.v)}</t></is></c>`;
        })
        .join("");
      const ht = sh.rowHeights?.[r];
      return `<row r="${r + 1}"${ht ? ` ht="${ht}" customHeight="1"` : ""}>${cells}</row>`;
    })
    .join("");
  const colIdx = [...new Set([...Object.keys(sh.colWidths ?? {}), ...Object.keys(sh.colStyles ?? {})].map(Number))].sort((a, b) => a - b);
  const cols = colIdx
    .map((c) => {
      const w = sh.colWidths?.[c];
      const st = sh.colStyles?.[c];
      return `<col min="${c + 1}" max="${c + 1}"${w ? ` width="${w}" customWidth="1"` : ` width="9"`}${st ? ` style="${STYLE_INDEX[st]}"` : ""}/>`;
    })
    .join("");
  const fr = sh.freezeRows ?? 0;
  const fc = sh.freezeCols ?? 0;
  const pane = fr || fc ? `<pane${fc ? ` xSplit="${fc}"` : ""}${fr ? ` ySplit="${fr}"` : ""} topLeftCell="${colName(fc)}${fr + 1}" activePane="bottomRight" state="frozen"/>` : "";
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheetPr>${sh.tabColor ? `<tabColor rgb="FF${sh.tabColor}"/>` : ""}<pageSetUpPr fitToPage="1"/></sheetPr>` +
    `<sheetViews><sheetView${selected ? ` tabSelected="1"` : ""} workbookViewId="0">${pane}</sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="16.5"/>` +
    (cols ? `<cols>${cols}</cols>` : "") +
    `<sheetData>${rows}</sheetData>` +
    (sh.autoFilter ? `<autoFilter ref="${sh.autoFilter}"/>` : "") +
    (sh.merges?.length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : "") +
    (sh.highlights?.length
      ? sh.highlights
          .map((h, i) =>
            [
              h.warnAbove != null ? `<cfRule type="cellIs" dxfId="0" priority="${i * 2 + 1}" operator="greaterThan"><formula>${h.warnAbove}</formula></cfRule>` : "",
              h.dimZero ? `<cfRule type="cellIs" dxfId="1" priority="${i * 2 + 2}" operator="equal"><formula>0</formula></cfRule>` : "",
            ].join(""),
          )
          .map((rules, i) => `<conditionalFormatting sqref="${sh.highlights![i].sqref}">${rules}</conditionalFormatting>`)
          .join("")
      : "") +
    (sh.validations?.length
      ? `<dataValidations count="${sh.validations.length}">${sh.validations
          .map(
            (v) =>
              `<dataValidation${v.list ? ` type="list"` : ""} allowBlank="1" showInputMessage="${v.prompt ? 1 : 0}" showErrorMessage="${v.strict ? 1 : 0}"` +
              `${v.promptTitle ? ` promptTitle="${esc(v.promptTitle.slice(0, 32))}"` : ""}${v.prompt ? ` prompt="${esc(v.prompt.slice(0, 255))}"` : ""} sqref="${v.sqref}">` +
              `${v.list ? `<formula1>${esc(v.list)}</formula1>` : ""}</dataValidation>`,
          )
          .join("")}</dataValidations>`
      : "") +
    `<pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>` +
    `<pageSetup paperSize="9" orientation="${sh.portrait ? "portrait" : "landscape"}" fitToWidth="1" fitToHeight="0"/>` +
    `</worksheet>`
  );
}

const STYLES =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<fonts count="5"><font><sz val="10"/><name val="맑은 고딕"/><family val="3"/><charset val="129"/></font>` +
  `<font><b/><sz val="10"/><name val="맑은 고딕"/><family val="3"/><charset val="129"/></font>` +
  `<font><b/><sz val="16"/><name val="맑은 고딕"/><family val="3"/><charset val="129"/></font>` +
  // 3: 소제목(굵게 12) · 4: 회색 설명
  `<font><b/><sz val="12"/><name val="맑은 고딕"/><family val="3"/><charset val="129"/></font>` +
  `<font><sz val="10"/><color rgb="FF666666"/><name val="맑은 고딕"/><family val="3"/><charset val="129"/></font></fonts>` +
  `<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill>` +
  // 3: 연한 파랑(복사할 프롬프트 칸)
  `<fill><patternFill patternType="solid"><fgColor rgb="FFDDEBF7"/><bgColor indexed="64"/></patternFill></fill>` +
  // 4: 연한 코랄(꼭 적을 칸 머리)
  `<fill><patternFill patternType="solid"><fgColor rgb="FFFFDDD8"/><bgColor indexed="64"/></patternFill></fill></fills>` +
  `<borders count="4"><border><left/><right/><top/><bottom/><diagonal/></border>` +
  `<border><left style="thin"><color rgb="FF999999"/></left><right style="thin"><color rgb="FF999999"/></right><top style="thin"><color rgb="FF999999"/></top><bottom style="thin"><color rgb="FF999999"/></bottom><diagonal/></border>` +
  // 2: 왼쪽만 굵은 선(요일 시작) + 나머지 가는 선 · 3: 왼쪽 굵은 선만
  `<border><left style="medium"><color rgb="FF595959"/></left><right style="thin"><color rgb="FF999999"/></right><top style="thin"><color rgb="FF999999"/></top><bottom style="thin"><color rgb="FF999999"/></bottom><diagonal/></border>` +
  `<border><left style="medium"><color rgb="FF595959"/></left><right/><top/><bottom/><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="19">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" shrinkToFit="1"/></xf>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>` +
  `<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>` +
  // 5 text, 6 boxText: 서식 49 = '텍스트'(@)
  `<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" shrinkToFit="1"/></xf>` +
  // 7 prompt: 파란 바탕 + 테두리(긴 줄은 줄바꿈)
  `<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>` +
  // 8 headReq: 코랄 머리
  `<xf numFmtId="0" fontId="1" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` +
  // 9 boxLeft · 10 boxWrap
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1" indent="1"/></xf>` +
  // 11 section · 12 note · 13 headLeft
  `<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="bottom"/></xf>` +
  `<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>` +
  // 14 boxDay · 15 headDay · 16 gap · 17 gapDay · 18 noteLine
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" shrinkToFit="1"/></xf>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>` +
  `<xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1"/>` +
  `<xf numFmtId="0" fontId="0" fillId="2" borderId="3" xfId="0" applyFill="1" applyBorder="1"/>` +
  `<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
  `</cellXfs><cellStyles count="1"><cellStyle name="표준" xfId="0" builtinId="0"/></cellStyles>` +
  // 조건부 서식: 0 겹침(빨강) · 1 흐리게
  `<dxfs count="2"><dxf><font><b/><color rgb="FF791F1F"/></font><fill><patternFill><bgColor rgb="FFFCEBEB"/></patternFill></fill></dxf><dxf><font><color rgb="FFB4B2A9"/></font></dxf></dxfs></styleSheet>`;

/** "A1:G900" → "$A$1:$G$900" */
const absRef = (ref: string) => ref.replace(/([A-Z]+)(\d+)/g, (_, c: string, r: string) => `$${c}$${r}`);

/** 시트 하나 또는 여러 개를 한 파일로 만든다(시트 순서대로) */
export function writeXlsx(input: WriteSheet | WriteSheet[]): Uint8Array {
  const sheets = Array.isArray(input) ? input : [input];
  const quoted = (name: string) => `'${name.replace(/'/g, "''")}'`;
  const defined = sheets.flatMap((sh, i) => [
    ...(sh.printTitleRows ? [`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${esc(quoted(sh.name))}!$${sh.printTitleRows[0]}:$${sh.printTitleRows[1]}</definedName>`] : []),
    ...(sh.autoFilter ? [`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${esc(quoted(sh.name))}!${absRef(sh.autoFilter)}</definedName>`] : []),
  ]);
  // 처음 열 때 보이는 시트: 숨기지 않은 첫 시트
  const first = Math.max(0, sheets.findIndex((sh) => !sh.hidden));
  const files: [string, string][] = [
    [
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ],
    [
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<bookViews><workbookView activeTab="${first}" firstSheet="${first}"/></bookViews>` +
        `<sheets>${sheets.map((sh, i) => `<sheet name="${esc(sh.name)}" sheetId="${i + 1}"${sh.hidden ? ` state="hidden"` : ""} r:id="rId${i + 1}"/>`).join("")}</sheets>` +
        (defined.length ? `<definedNames>${defined.join("")}</definedNames>` : "") +
        `<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
        `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ],
    ["xl/styles.xml", STYLES],
    ...sheets.map((sh, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sh, i === first)]),
  ];
  return zip(files.map(([name, text]) => [name, new TextEncoder().encode(text)]));
}

/* ── zip ── */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 파일 여러 개를 zip 으로 묶는다(이름은 UTF-8) */
export function zip(files: [string, Uint8Array][]): Uint8Array {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const nameBytes = enc.encode(name);
    const comp = new Uint8Array(deflateRawSync(data));
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 이름
    lv.setUint16(8, 8, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, comp.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, comp.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    locals.push(local, comp);
    centrals.push(central);
    offset += local.length + comp.length;
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let p = 0;
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, p);
    p += part.length;
  }
  return out;
}
