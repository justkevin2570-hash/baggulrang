import { applyDraft, mergeDraft, overlapPairs, slotChanges, type Draft } from "./board";
import { setMembersOf } from "./sets";
import type { BaseLesson, Occurrence } from "./types";

/**
 * 교체 화면의 이어 옮기기(노랑 칸): 처음 고른 수업 ① → 누른 칸 ② → 다음 칸 ③ … 을
 * 바꾸는 내용(draft)에 넣기 전에 한 단계씩 쌓아 보는 계산. 화면은 이 결과로 번호와 화살표를 그린다.
 */

/** 한 단계의 시간표 모습. source 는 이제 옮길 수업(없으면 다 풀린 것) */
export interface RouteStage {
  draft: Draft;
  cur: Occurrence[];
  source: Occurrence[] | null;
}

export type RouteStep = { d: string; p: number };

/** 칸 이름: "2026-11-16#3" */
export const slotKey = (date: string, period: number) => `${date}#${period}`;
const at = (o: Occurrence) => slotKey(o.date, o.period);

/**
 * stage 의 고른 수업을 (d, p)로 보낸 다음 단계.
 * 시간이 겹쳐 이어서 옮길 수업은, 누른 칸에 있다가 밀려난 수업을 먼저 고른다(겹친 선생님의 원래 수업이 아니라).
 * @param draft0 이어 옮기기를 시작하기 전의 바꾸는 내용: 그 전부터 있던 겹침은 이어 가지 않는다
 */
export function nextStage(base: Occurrence[], lessons: BaseLesson[], stage: RouteStage, { d, p }: RouteStep, draft0: Draft): RouteStage {
  const source = stage.source!;
  const own = new Set(source.map((o) => o.key));
  const changes = slotChanges(stage.cur, stage.draft, source, d, p);
  const draft = mergeDraft(stage.draft, changes);
  const cur = applyDraft(base, draft, lessons);
  const now = new Set(changes.map((c) => c.key));
  const pairs = overlapPairs(cur, draft);
  // [옮긴 수업, 그 시간에 원래 있던 수업]: 방금 밀려난 수업이면 그것을, 고른 수업이나 앞 단계에서 자리를 정한 수업이면 원래 있던 쪽을 옮긴다
  const pushed = pairs.find(([o]) => now.has(o.key) && !own.has(o.key));
  const mover = pushed ? pushed[0] : (pairs.find(([o]) => now.has(o.key)) ?? pairs.find(([o]) => draft[o.key] !== draft0[o.key]))?.[1];
  return { draft, cur, source: mover ? setMembersOf(cur, mover) : null };
}

/** 단계마다의 모습: [0]은 시작, [i]는 i번 옮긴 뒤 */
export function routeStages(base: Occurrence[], lessons: BaseLesson[], start: RouteStage, steps: RouteStep[]): RouteStage[] {
  const out = [start];
  for (const s of steps) {
    const last = out.at(-1)!;
    if (!last.source) break;
    out.push(nextStage(base, lessons, last, s, start.draft));
  }
  return out;
}

export type RouteArrow = { from: string; to: string; /** 서로 자리를 바꾸면 양쪽 화살촉 하나로 */ two: boolean; classIds: number[] };

/** 처음 모습(cur0)과 견주어 자리가 바뀐 수업들의 화살표. 아직 갈 곳을 정하지 않은 수업(stage.source)은 뺀다 */
export function routeArrows(cur0: Occurrence[], stage: RouteStage): RouteArrow[] {
  const was = new Map(cur0.map((o) => [o.key, at(o)]));
  const pending = new Set(stage.source?.map((o) => o.key) ?? []);
  const out: RouteArrow[] = [];
  for (const o of stage.cur) {
    const from = was.get(o.key);
    const to = at(o);
    if (!from || from === to || pending.has(o.key)) continue;
    const same = out.find((a) => (a.from === from && a.to === to) || (a.from === to && a.to === from));
    if (!same) out.push({ from, to, two: false, classIds: [...o.classIds] });
    else {
      if (same.from === to) same.two = true;
      same.classIds.push(...o.classIds);
    }
  }
  return out;
}
