import { inflateRawSync } from "node:zlib";

/**
 * 외부 라이브러리 없이 .xlsx 의 시트 이름과 셀 글자만 읽는다.
 * (xlsx = zip 안의 XML. 서식·수식은 보지 않고 값만 쓴다.)
 */
export type Sheet = { name: string; rows: string[][] };

export class XlsxError extends Error {}

/** 압축을 푼 뒤 파일 하나·전체 크기 한도(학교 시간표 엑셀은 보통 수백 KB) */
const MAX_ENTRY = 50 * 1024 * 1024;
const MAX_TOTAL = 100 * 1024 * 1024;

function unzip(buf: Uint8Array): Map<string, Uint8Array> {
  let total = 0;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    // 옛 엑셀(.xls)은 zip 이 아니다.
    if (buf[0] === 0xd0 && buf[1] === 0xcf) throw new XlsxError("옛 엑셀(.xls) 파일입니다. 엑셀에서 .xlsx 로 다시 저장해 올려 주세요.");
    throw new XlsxError("엑셀(.xlsx) 파일이 아닙니다.");
  }
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const files = new Map<string, Uint8Array>();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new XlsxError("엑셀 파일이 손상되었습니다.");
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;

    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = buf.subarray(start, start + compSize);
    if (method === 0) files.set(name, raw);
    else if (method === 8) {
      // 작게 압축했다가 풀면 엄청 커지는 파일로 서버 메모리가 가득 차지 않게, 풀어서 커질 수 있는 크기를 막는다
      try {
        files.set(name, new Uint8Array(inflateRawSync(raw, { maxOutputLength: MAX_ENTRY })));
      } catch {
        throw new XlsxError("엑셀 파일이 너무 크거나 손상되었습니다.");
      }
      total += files.get(name)!.length;
      if (total > MAX_TOTAL) throw new XlsxError("엑셀 파일 내용이 너무 큽니다.");
    }
    else throw new XlsxError("지원하지 않는 압축 방식입니다.");
  }
  return files;
}

function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[e]!;
  });
}

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

/** <t> 글자를 모두 이어 붙인다(서식이 섞인 글자 <r><t> 포함, 윗주 <rPh> 제외). */
function textOf(xml: string): string {
  const noPhonetic = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  return [...noPhonetic.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1])).join("");
}

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function resolvePath(target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = `xl/${target}`.split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (part === "..") out.pop();
    else if (part !== ".") out.push(part);
  }
  return out.join("/");
}

export function readXlsx(buf: Uint8Array): Sheet[] {
  const files = unzip(buf);
  const dec = new TextDecoder();
  const read = (path: string) => {
    const f = files.get(path);
    return f ? dec.decode(f) : undefined;
  };

  const workbook = read("xl/workbook.xml");
  if (!workbook) throw new XlsxError("엑셀 통합 문서를 찾을 수 없습니다.");
  const rels = new Map<string, string>();
  for (const m of (read("xl/_rels/workbook.xml.rels") ?? "").matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], "Id");
    const target = attr(m[0], "Target");
    if (id && target) rels.set(id, resolvePath(target));
  }
  const shared = [...(read("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));

  const sheets: Sheet[] = [];
  for (const m of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const name = decodeXml(attr(m[0], "name") ?? "");
    const path = rels.get(attr(m[0], "r:id") ?? "");
    const xml = path ? read(path) : undefined;
    if (!xml) continue;

    const rows: string[][] = [];
    for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const r = Number(attr(rm[0], "r")) - 1;
      const row: string[] = [];
      let nextCol = 0;
      for (const cm of (rm[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(cm[0], "r");
        const col = ref ? colIndex(ref) : nextCol;
        nextCol = col + 1;
        const type = attr(cm[0], "t");
        const body = cm[2] ?? "";
        let value = "";
        if (type === "inlineStr") value = textOf(body);
        else {
          const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
          if (v != null) value = type === "s" ? (shared[Number(v)] ?? "") : decodeXml(v);
        }
        row[col] = value;
      }
      rows[Number.isFinite(r) && r >= 0 ? r : rows.length] = Array.from(row, (v) => v ?? "");
    }
    sheets.push({ name, rows: Array.from(rows, (r) => r ?? []) });
  }
  return sheets;
}
