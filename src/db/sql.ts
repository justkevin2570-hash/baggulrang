import { sql, type SQL, type Column } from "drizzle-orm";

/** 글 끝에 ' · 문구' 를 덧붙인다(비어 있으면 문구만). PostgreSQL 의 concat_ws(' · ', 글, 문구) */
export const appendNote = (col: Column, note: string): SQL => sql`coalesce(${col} || ' · ', '') || ${note}`;
