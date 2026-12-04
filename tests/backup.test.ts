import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { backupName, backupsToDelete, backupTime, USB_FOLDER, usbBackupName } from "@/lib/backupFiles";
import { copyBackupTo, copyToReadyUsb, listUsbDrives, readUsbStatus } from "@/lib/usbBackup";

/** 2027-03-02 09:00 부터 h 시간마다 하나씩 n 개(이름) */
function hourly(start: string, n: number, everyHours = 1): string[] {
  const t0 = Date.parse(start + "Z");
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(t0 + i * everyHours * 3_600_000);
    const p = (x: number) => String(x).padStart(2, "0");
    return `baggulrang-${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}00.db`;
  });
}
const kept = (names: string[]) => {
  const gone = new Set(backupsToDelete(names));
  return names.filter((n) => !gone.has(n));
};

describe("백업 이름", () => {
  it("초까지 붙은 이름 · 예전 이름 · USB 이름을 읽고, 다른 파일은 모른다", () => {
    expect(backupTime("baggulrang-20270302-081530.db")).toBe(Date.UTC(2027, 2, 2, 8, 15, 30));
    expect(backupTime("baggulrang-20270302-0815.db")).toBe(Date.UTC(2027, 2, 2, 8, 15));
    expect(backupTime("timetable-20270302-0815.db")).toBe(Date.UTC(2027, 2, 2, 8, 15));
    expect(backupTime("baggulrang-20270302.db")).toBe(Date.UTC(2027, 2, 2));
    expect(backupTime("baggulrang.db")).toBeNull();
    expect(backupTime("내 시간표.db")).toBeNull();
    expect(backupName(new Date(2027, 2, 2, 8, 5, 9))).toBe("baggulrang-20270302-080509.db");
    expect(usbBackupName(new Date(2027, 2, 2, 8, 5, 9))).toBe("baggulrang-20270302.db");
  });
});

describe("지울 백업 고르기(세대별)", () => {
  it("20개 이하면 아무것도 지우지 않는다", () => {
    expect(backupsToDelete(hourly("2026-01-01T09:00:00", 20, 24 * 40))).toEqual([]);
  });

  it("최근 2일은 모두, 30일까지는 하루 하나(그 날 마지막), 그 전은 달마다 하나", () => {
    // 90일 동안 매일 9~19시 매시(하루 11개)
    const names: string[] = [];
    for (let d = 0; d < 90; d++) {
      const day = new Date(Date.UTC(2027, 0, 1) + d * 86_400_000).toISOString().slice(0, 10);
      names.push(...hourly(`${day}T09:00:00`, 11));
    }
    const k = kept(names);
    const newest = names[names.length - 1]; // 2027-03-31 19시
    expect(k).toContain(newest);
    // 최근 48시간: 모두
    expect(k.filter((n) => n >= "baggulrang-20270329-19")).toHaveLength(names.filter((n) => n >= "baggulrang-20270329-19").length);
    // 3월 10일: 그 날 마지막(19시) 하나만
    expect(k.filter((n) => n.startsWith("baggulrang-20270310-"))).toEqual(["baggulrang-20270310-190000.db"]);
    // 30일보다 오래된 1월: 달마다 하나(1월 마지막 것)
    expect(k.filter((n) => n.startsWith("baggulrang-202701"))).toEqual(["baggulrang-20270131-190000.db"]);
  });

  it("방학처럼 오래 껐다 켜도(기준은 가장 최근 백업) 예전 백업이 한꺼번에 지워지지 않는다", () => {
    // 7월 한 달 매일 백업한 뒤 40일 쉬고 9월 1일에 한 번
    const july = Array.from({ length: 31 }, (_, i) => hourly(`2027-07-${String(i + 1).padStart(2, "0")}T17:00:00`, 1)[0]);
    const names = [...july, "baggulrang-20270910-090000.db"];
    const k = kept(names);
    expect(k).toContain("baggulrang-20270910-090000.db");
    // 백업이 있는 날로 세므로 7월 3일~31일은 하루 하나씩 그대로(7월 1·2일만 정리)
    expect(k.filter((n) => n.startsWith("baggulrang-202707"))).toHaveLength(29);
  });

  it("PC 시계가 미래로 튀어도 지난 30일치 하루 하나씩은 남는다", () => {
    const daily = Array.from({ length: 40 }, (_, i) => {
      const d = new Date(Date.UTC(2027, 3, 1) + i * 86_400_000).toISOString().slice(0, 10).replaceAll("-", "");
      return `baggulrang-${d}-170000.db`;
    });
    // 시계가 2031년으로 튄 뒤 한 번
    const names = [...daily, "baggulrang-20310101-090000.db"];
    const k = kept(names);
    // 백업이 있는 날로 세므로 진짜 날짜의 최근 29일치는 그대로
    expect(k).toContain("baggulrang-20310101-090000.db");
    expect(k.filter((n) => n.startsWith("baggulrang-2027"))).toHaveLength(29);
  });

  it("바꿀랑 백업 이름이 아닌 파일은 건드리지 않는다", () => {
    const names = [...hourly("2027-01-01T09:00:00", 200, 6), "중요한 파일.db", "baggulrang.db"];
    const gone = backupsToDelete(names);
    expect(gone).not.toContain("중요한 파일.db");
    expect(gone).not.toContain("baggulrang.db");
    expect(gone.length).toBeGreaterThan(0);
  });
});

describe("USB 백업", () => {
  let tmp: string;
  let dataFile: string;
  let usbA: string;
  let usbB: string;
  const before = process.env.BAGGULRANG_USB_ROOTS;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bg-usb-"));
    dataFile = path.join(tmp, "data", "baggulrang.db");
    fs.mkdirSync(path.dirname(dataFile), { recursive: true });
    fs.writeFileSync(dataFile, "x".repeat(5000));
    usbA = path.join(tmp, "E");
    usbB = path.join(tmp, "F");
    fs.mkdirSync(usbA);
    fs.mkdirSync(usbB);
    process.env.BAGGULRANG_USB_ROOTS = `${usbA};${usbB}`;
  });
  afterEach(() => {
    if (before == null) delete process.env.BAGGULRANG_USB_ROOTS;
    else process.env.BAGGULRANG_USB_ROOTS = before;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("처음에는 고른 USB 가 없고, 한 번 복사하면 그 USB 에 폴더가 생겨 '자동 복사'가 된다", () => {
    expect(listUsbDrives(dataFile).map((d) => d.ready)).toEqual([false, false]);
    const src = path.join(tmp, "data", "baggulrang-20270302-090000.db");
    fs.writeFileSync(src, "backup-1");
    const out = copyBackupTo(usbA, src, new Date(2027, 2, 2, 9));
    expect(out).toBe(path.join(usbA, USB_FOLDER, "baggulrang-20270302.db"));
    expect(fs.readFileSync(out, "utf8")).toBe("backup-1");
    expect(listUsbDrives(dataFile).map((d) => d.ready)).toEqual([true, false]);
  });

  it("자동 백업은 폴더가 있는 USB 에만 그 날 이름으로 덮어쓰고, 마지막 USB 백업을 적는다", () => {
    fs.mkdirSync(path.join(usbA, USB_FOLDER));
    expect(readUsbStatus(dataFile)).toBeNull();
    const src = path.join(tmp, "b.db");
    fs.writeFileSync(src, "morning");
    copyToReadyUsb(src, dataFile, new Date(2027, 2, 2, 9));
    fs.writeFileSync(src, "evening");
    const r = copyToReadyUsb(src, dataFile, new Date(2027, 2, 2, 19));
    expect(r.errors).toEqual([]);
    expect(r.written).toEqual([path.join(usbA, USB_FOLDER, "baggulrang-20270302.db")]);
    expect(fs.readFileSync(r.written[0], "utf8")).toBe("evening");
    expect(fs.readdirSync(path.join(usbA, USB_FOLDER))).toEqual(["baggulrang-20270302.db"]);
    expect(fs.existsSync(path.join(usbB, USB_FOLDER))).toBe(false);
    expect(readUsbStatus(dataFile)).toEqual({ at: new Date(2027, 2, 2, 19).toISOString(), file: r.written[0] });
  });

  it("USB 가 없으면 아무것도 하지 않고 기록도 남기지 않는다", () => {
    process.env.BAGGULRANG_USB_ROOTS = "";
    const src = path.join(tmp, "b.db");
    fs.writeFileSync(src, "x");
    expect(copyToReadyUsb(src, dataFile)).toEqual({ written: [], errors: [] });
    expect(readUsbStatus(dataFile)).toBeNull();
  });

  it("USB 폴더의 오래된 백업도 세대별로 정리한다", () => {
    const dir = path.join(usbA, USB_FOLDER);
    fs.mkdirSync(dir);
    for (let i = 0; i < 60; i++) {
      const d = new Date(Date.UTC(2027, 0, 1) + i * 86_400_000).toISOString().slice(0, 10).replaceAll("-", "");
      fs.writeFileSync(path.join(dir, `baggulrang-${d}.db`), "old");
    }
    const src = path.join(tmp, "b.db");
    fs.writeFileSync(src, "new");
    copyBackupTo(usbA, src, new Date(2027, 2, 2, 9));
    const left = fs.readdirSync(dir);
    expect(left).toContain("baggulrang-20270302.db");
    // 1월은 달마다 하나
    expect(left.filter((n) => n.startsWith("baggulrang-202701"))).toEqual(["baggulrang-20270131.db"]);
  });
});
