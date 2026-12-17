/**
 * Kiểm tra 2 ca cố định có TRÙNG GIỜ nhau không (thuần — dùng chung server + client).
 * 1 người không được có 2 ca trùng giờ cùng ngày (ca mặc định cùng thứ, hoặc xếp lịch cùng ngày):
 * giờ làm bị tính cho cả 2 ca → cộng công 2 lần. Ca nối nhau (ca 5 kết thúc 14:30, ca 6 bắt đầu 14:30) KHÔNG tính là trùng.
 */
export interface OverlapShift {
  Id: number;
  Name: string;
  Kind: string;
  StartTime: string | null;
  EndTime: string | null;
  WeekDays?: number[];
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

function range(s: OverlapShift): [number, number] | null {
  if (s.Kind !== 'fixed' || !s.StartTime || !s.EndTime) return null;
  const a = toMin(s.StartTime);
  let b = toMin(s.EndTime);
  if (b <= a) b += 1440; // qua nửa đêm
  return [a, b];
}

/** 2 ca có khoảng giờ giao nhau (xét cả ca qua nửa đêm). */
export function shiftsOverlapTime(x: OverlapShift, y: OverlapShift): boolean {
  const a = range(x);
  const b = range(y);
  if (!a || !b) return false;
  return [-1440, 0, 1440].some((o) => a[0] < b[1] + o && b[0] + o < a[1]);
}

/** Cặp ca trùng giờ đầu tiên trong danh sách (`byWeekday` = chỉ tính khi có chung thứ trong tuần — ca mặc định). */
export function findOverlap(list: OverlapShift[], byWeekday = false): [OverlapShift, OverlapShift] | null {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const x = list[i];
      const y = list[j];
      if (byWeekday && x.WeekDays && y.WeekDays && !x.WeekDays.some((d) => y.WeekDays!.includes(d))) continue;
      if (shiftsOverlapTime(x, y)) return [x, y];
    }
  }
  return null;
}

export const overlapMessage = (p: [OverlapShift, OverlapShift]) =>
  `Ca "${p[0].Name}" (${p[0].StartTime}-${p[0].EndTime}) trùng giờ với ca "${p[1].Name}" (${p[1].StartTime}-${p[1].EndTime}) — 1 người không được có 2 ca trùng giờ trong cùng ngày`;
