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

/**
 * XML 에서 <tag …>…</tag> · <tag …/> 를 차례로 꺼낸다. 앞에서 한 번만 훑는다(정규식 되짚기 없음).
 * 닫히지 않은 태그를 만나면 거기서 멈춘다(조작한 파일로 서버가 멈추지 않게, 10차 점검 AE8).
 */
function* elements(xml: string, tag: string): Generator<{ head: string; body: string | null }> {
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let i = 0;
  for (;;) {
    const s = xml.indexOf(open, i);
    if (s < 0) return;
    const c = xml[s + open.length];
    if (c !== ">" && c !== "/" && c !== " " && c !== "\t" && c !== "\n" && c !== "\r") {
      i = s + open.length;
      continue;
    }
    const gt = xml.indexOf(">", s);
    if (gt < 0) return;
    const head = xml.slice(s, gt + 1);
    if (xml[gt - 1] === "/") {
      yield { head, body: null };
      i = gt + 1;
      continue;
    }
    const e = xml.indexOf(close, gt + 1);
    if (e < 0) return;
    yield { head, body: xml.slice(gt + 1, e) };
    i = e + close.length;
  }
}

/** <t> 글자를 모두 이어 붙인다(서식이 섞인 글자 <r><t> 포함, 윗주 <rPh> 제외). */
function textOf(xml: string): string {
  let noPhonetic = "";
  for (let i = 0; ; ) {
    const s = xml.indexOf("<rPh", i);
    if (s < 0) {
      noPhonetic += xml.slice(i);
      break;
    }
    noPhonetic += xml.slice(i, s);
    const e = xml.indexOf("</rPh>", s);
    if (e < 0) break;
    i = e + 6;
  }
  let out = "";
  for (const t of elements(noPhonetic, "t")) out += decodeXml(t.body ?? "");
  return out;
}

/** 시간표 양식으로 볼 수 있는 크기(넘으면 다른 파일로 본다) */
export const MAX_ROWS = 10000;
export const MAX_COLS = 200;
const TOO_BIG = `시간표 양식이 아닌 것 같습니다(줄 ${MAX_ROWS.toLocaleString()}개·칸 ${MAX_COLS}개까지 읽습니다). 앱에서 받은 시간표 양식에 적어 올려 주세요.`;

function colIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]{1,3}/)?.[0];
  if (!letters) return NaN;
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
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
  for (const m of elements(read("xl/_rels/workbook.xml.rels") ?? "", "Relationship")) {
    const id = attr(m.head, "Id");
    const target = attr(m.head, "Target");
    if (id && target) rels.set(id, resolvePath(target));
  }
  const shared = [...elements(read("xl/sharedStrings.xml") ?? "", "si")].map((m) => textOf(m.body ?? ""));

  const sheets: Sheet[] = [];
  for (const m of elements(workbook, "sheet")) {
    const name = decodeXml(attr(m.head, "name") ?? "");
    const path = rels.get(attr(m.head, "r:id") ?? "");
    const xml = path ? read(path) : undefined;
    if (!xml) continue;

    const rows: string[][] = [];
    for (const rm of elements(xml, "row")) {
      const rAttr = attr(rm.head, "r");
      const r = rAttr != null ? Number(rAttr) - 1 : rows.length;
      if (!Number.isInteger(r) || r < 0 || r >= MAX_ROWS) throw new XlsxError(TOO_BIG);
      const row: string[] = [];
      let nextCol = 0;
      for (const cm of elements(rm.body ?? "", "c")) {
        const ref = attr(cm.head, "r");
        const col = ref ? colIndex(ref) : nextCol;
        if (!Number.isInteger(col) || col < 0 || col >= MAX_COLS) throw new XlsxError(TOO_BIG);
        nextCol = col + 1;
        const type = attr(cm.head, "t");
        const body = cm.body ?? "";
        let value = "";
        if (type === "inlineStr") value = textOf(body);
        else {
          const v = elements(body, "v").next().value?.body;
          if (v != null) value = type === "s" ? (shared[Number(v)] ?? "") : decodeXml(v);
        }
        row[col] = value;
      }
      rows[r] = Array.from(row, (v) => v ?? "");
    }
    sheets.push({ name, rows: Array.from(rows, (r) => r ?? []) });
  }
  return sheets;
}
