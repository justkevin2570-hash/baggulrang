/**
 * PC 알림 상자에 그릴 모양: 알림 글(제목·내용)을 수업마다 한 줄(반·과목 │ 원래 → 바뀐 뒤)로 나눈다.
 * 알림 내용은 교체 요약(describeChange 문장을 " / " 로 이은 것)에 앞말·뒷말이 붙은 글이라, 그 글을 읽어 나눈다.
 * 읽지 못한 글은 text 로 그대로 둔다(알림 상자가 글로 보여 준다).
 */

export type NotifyTone = "change" | "request" | "ask" | "bad" | "info";

export type NotifyCard = {
  tone: NotifyTone;
  /** 제목 앞 작은 표시(내 수업 바뀜·새 신청·확인·무효 등) */
  badge: string;
  heading: string;
  /** 표 위 한 줄(무효가 된 까닭 등) */
  lead: string | null;
  /** 수업 줄(최대 MAX_LINES, 내 수업 먼저) */
  lines: { what: string; from: string; to: string; mine: boolean }[];
  /** 줄에 다 넣지 못한 수업 수 */
  more: number;
  /** 표 아래 한 줄(함께 바뀌는 선생님·사유·주의) */
  note: string | null;
  /** 수업 줄로 나누지 못한 글(그대로 보여 줌) */
  text: string | null;
};

export const NOTIFY_MAX_LINES = 3;

const DATE = String.raw`\d{1,2}/\d{1,2}\([월화수목금토일]\)`;
/** 수업 한 문장: "12/3(목) 2교시 2-4 대수(한지수) → 바뀐 뒤". 선생님 이름에 괄호가 한 번 더 있어도 된다(겸임: "김유진(도화고)") */
const LESSON = new RegExp(String.raw`^(${DATE}) (\d+)교시 (\S+) (.+?)\(((?:[^()]|\([^()]*\))*)\) → (.+)$`);
/** 수업 문장처럼 보이지만 나누지 못한 것(글로 따로 보여 준다) */
const LESSON_LIKE = new RegExp(String.raw`^${DATE} \d+교시 .+ → `);
/** 앞말이 붙은 첫 문장: "한지수 선생님: 12/3(목) …" */
const LEAD = new RegExp(String.raw`^(.*?)(${DATE} \d+교시 .+ → .+)$`);
const MOVED = new RegExp(String.raw`^(${DATE}) (\d+)교시로 이동(?:, (.+))?$`);

function toneOf(title: string): { tone: NotifyTone; badge: string } {
  if (/무효/.test(title)) return { tone: "bad", badge: "무효" };
  if (/받아들여지지|돌려보냈/.test(title)) return { tone: "bad", badge: "안 됨" };
  if (/없던 일|무산/.test(title)) return { tone: "bad", badge: "무산" };
  if (/취소/.test(title)) return { tone: "bad", badge: "취소" };
  if (/들어왔습니다/.test(title)) return { tone: "ask", badge: "확인" };
  if (/^교체 신청/.test(title)) return { tone: "request", badge: "새 신청" };
  if (/바뀌었|바꿨|지웠|돌아갔/.test(title)) return { tone: "change", badge: "내 수업 바뀜" };
  return { tone: "info", badge: "알림" };
}

/**
 * @param me 받는 사람(선생님) 이름: 그 선생님 수업 줄을 먼저 둔다
 * @param shortOf 과목 이름 → 약칭(없으면 그대로)
 */
export function notifyCard(title: string, body: string, me: string | null, shortOf: (subject: string) => string = (s) => s): NotifyCard {
  const { tone, badge } = toneOf(title);
  const notes: string[] = [];
  let lead: string | null = null;
  let text = body.trim();
  // 맨 끝 "(사유: …)" 는 따로
  const why = text.match(/\s\(사유: (.+)\)$/);
  if (why) {
    notes.push(`사유: ${why[1]}`);
    text = text.slice(0, why.index).trim();
  }
  const all: NotifyCard["lines"] = [];
  const teachers: string[] = [];
  const rest: string[] = [];
  /** 수업 문장인데 나누지 못한 것: 사유·주의와 섞지 않고 보통 글씨로 */
  const unread: string[] = [];
  text.split(" / ").forEach((seg, i) => {
    let s = seg.trim();
    if (i === 0 || !all.length) {
      const m = s.match(LEAD);
      if (m && m[1]) {
        lead = m[1].replace(/[:\s]+$/, "").trim() || null;
        s = m[2];
      }
    }
    const m = s.match(LESSON);
    if (!m) {
      if (s) (LESSON_LIKE.test(s) ? unread : rest).push(s);
      return;
    }
    const [, date, period, cls, subject, teacher, after] = m;
    const mv = after.match(MOVED);
    const to = mv ? `${mv[1]} ${mv[2]}교시${mv[3] ? ` · ${mv[3]}` : ""}` : after;
    const line = { what: `${cls} ${shortOf(subject.trim())}`, from: `${date} ${period}교시`, to, mine: !!me && teacher.split("·").includes(me) };
    // 코티칭: 같은 반·과목이 같은 자리에서 같은 곳으로 가는 줄은 한 번만(선생님은 아래 '… 선생님 수업 포함'에 모두 적힌다)
    const same = all.find((l) => l.what === line.what && l.from === line.from && l.to === line.to);
    if (same) same.mine ||= line.mine;
    else all.push(line);
    if (teacher && !teachers.includes(teacher)) teachers.push(teacher);
  });

  if (!all.length) return { tone, badge, heading: title, lead: null, lines: [], more: 0, note: notes.join(" · ") || null, text: body };

  // 내 수업 먼저(나머지는 원래 순서)
  const lines = [...all.filter((l) => l.mine), ...all.filter((l) => !l.mine)];
  const others = me ? teachers.filter((t) => !t.split("·").includes(me)) : [];
  if (others.length && lines.some((l) => l.mine)) notes.unshift(`${others.join("·")} 선생님 수업 포함`);
  for (const r of rest) notes.push(r);

  let heading = title;
  if (tone === "change" && title === "수업이 바뀌었습니다") {
    const allMoves = all.every((l) => MOVED.test(l.to) || /^\d{1,2}\/\d{1,2}\(.\) \d+교시/.test(l.to));
    heading = `수업 ${all.length + unread.length}개가 ${allMoves && !unread.length ? "옮겨졌습니다" : "바뀌었습니다"}`;
  } else if (tone === "request" && lead) {
    // "한지수 선생님(출장)" → "한지수 선생님(출장) 교체 신청"
    heading = `${lead} 교체 신청`;
    lead = null;
  }
  return {
    tone,
    badge,
    heading,
    lead,
    lines: lines.slice(0, NOTIFY_MAX_LINES),
    more: Math.max(0, lines.length - NOTIFY_MAX_LINES),
    note: notes.join(" · ") || null,
    text: unread.join(" / ") || null,
  };
}
