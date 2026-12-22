/* 받침에 맞춘 조사: "영어를", "국어를", "'1-1'은", "3교시로" */

type Pair = "을/를" | "이/가" | "은/는" | "과/와" | "으로/로";

/** 마지막 글자(한글·숫자·영문)의 받침: 없음 | 있음 | ㄹ */
function finalOf(word: string): "none" | "final" | "rieul" {
  const ch = word.replace(/[^가-힣0-9A-Za-z]+$/, "").at(-1) ?? "";
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const f = (code - 0xac00) % 28;
    return f === 0 ? "none" : f === 8 ? "rieul" : "final";
  }
  if (/[178LR]/i.test(ch)) return "rieul";
  return /[036MN]/i.test(ch) ? "final" : "none";
}

/** word 뒤에 받침에 맞는 조사를 붙인다. josa("영어", "을/를") → "영어를" */
export function josa(word: string, pair: Pair): string {
  const f = finalOf(word);
  const [withFinal, without] = pair.split("/");
  if (pair === "으로/로") return word + (f === "final" ? "으로" : "로");
  return word + (f === "none" ? without : withFinal);
}
