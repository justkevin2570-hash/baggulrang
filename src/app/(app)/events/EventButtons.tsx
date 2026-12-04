"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import EventDialog, { newEventInput } from "@/components/EventDialog";
import type { EventInput } from "@/lib/timetable/events";
import { todayKST } from "@/lib/timetable/dates";
import { useToast } from "@/components/Toast";

type Common = { classes: { id: number; grade: number; number: number }[]; maxPeriod: number; canLock?: boolean };

/** 행사 목록 화면의 [+ 행사 등록] · [고치기] 버튼: 누르면 행사 처리 창 */
export function EventButton({ classes, maxPeriod, canLock, label, className, initial, editId }: Common & { label: string; className: string; initial?: EventInput; editId?: number }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <EventDialog
          classes={classes}
          maxPeriod={maxPeriod}
          canLock={canLock}
          initial={initial ?? newEventInput(todayKST())}
          editId={editId}
          onClose={() => setOpen(false)}
          onSaved={(msg) => {
            setOpen(false);
            toast(true, msg);
            router.push("/events");
            router.refresh();
          }}
        />
      )}
    </>
  );
}
