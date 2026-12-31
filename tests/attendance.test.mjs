// Chấm công: gắn ca, muộn / sớm, bảng công
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRow, roundMinutes } from '../src/lib/hr/timesheet.ts';
import { classifyPunch } from '../src/lib/hr/punch.ts';
import { DEFAULT_RULES } from '../src/lib/hr/settings.ts';
import { atVn, vnDateStr, weekdayOf } from '../src/lib/hr/time.ts';
import { findOverlap, shiftsOverlapTime } from '../src/lib/hr/shiftOverlap.ts';

const DAY = '2026-11-10'; // thứ Ba
const shift = (Id, StartTime, EndTime, o = {}) => ({
  Id, Code: `C${Id}`, Name: `Ca ${Id}`, Kind: 'fixed', StartTime, EndTime, BreakMinutes: 0, BreakStart: null, BreakEnd: null, WorkUnits: 1,
  LateGraceMin: 5, EarlyGraceMin: 5, CheckinBeforeMin: 60, WeekDays: [1, 2, 3, 4, 5, 6, 7], Color: '', IsActive: true, NoPunch: false, ...o,
});
const MORNING = shift(5, '06:30', '14:30');
const EVENING = shift(6, '14:30', '22:00');
const OFFICE = shift(1, '08:00', '17:00', { BreakStart: '12:00', BreakEnd: '13:00', BreakMinutes: 60 });

let id = 0;
const punch = (Kind, hhmm, s, o = {}) => ({
  Id: ++id, UserId: 1, Kind, PunchAt: atVn(DAY, hhmm).toISOString(), WorkDate: DAY, ShiftId: s?.Id ?? null, ShiftName: s?.Name ?? null,
  LateMinutes: 0, EarlyMinutes: 0, Source: 'app', OffShift: false, ...o,
});
const row = ({ punches = [], requests = [], sched = [], shifts = [MORNING, EVENING, OFFICE], defaults = [], holidays = [], rules = {}, emp = {} }) =>
  buildRow(
    { UserId: 1, Name: 'A', EmployeeCode: '', Department: '', EmploymentType: 'fulltime', Enabled: true, StartDate: '2020-01-01', EndDate: null, ShiftIds: defaults, ...emp },
    [DAY], '2026-12-31', punches, requests, new Map(sched.length ? [[DAY, sched]] : []), new Map(holidays), new Map(shifts.map((s) => [s.Id, s])),
    { ...DEFAULT_RULES, ...rules }, shifts,
  ).totals;
const request = (Type, o = {}) => ({ Type, FromDate: DAY, ToDate: DAY, HalfDay: false, Minutes: null, PunchKind: null, ...o });

test('làm đủ một ca = 1 công, đúng số giờ', () => {
  const t = row({ punches: [punch('in', '06:30', MORNING), punch('out', '14:30', MORNING)], sched: [5] });
  assert.equal(t.units, 1);
  assert.equal(t.hours, 8);
});

test('làm nối ca chỉ chấm đầu và cuối vẫn đủ 2 công', () => {
  const t = row({ punches: [punch('in', '06:30', MORNING), punch('out', '22:00', MORNING)], sched: [5, 6] });
  assert.equal(t.units, 2);
});

test('làm nối ca nhưng về quá sớm thì không tính ca sau', () => {
  const at = (hhmm) => row({ punches: [punch('in', '06:30', MORNING), punch('out', hhmm, MORNING)], sched: [5, 6], rules: { shiftToleranceMin: 30 } }).units;
  assert.equal(at('21:30'), 2); // thiếu đúng 30 phút
  assert.equal(at('21:29'), 1);
});

test('hai ca trùng giờ không được cộng công hai lần', () => {
  const dup = shift(9, '07:00', '14:00');
  const t = row({ punches: [punch('in', '06:30', MORNING), punch('out', '14:30', MORNING)], shifts: [MORNING, dup], sched: [5, 9] });
  assert.equal(t.units, 1);
});

test('xếp ca mà không đi = vắng; có đơn nghỉ hoặc ngày lễ thì không', () => {
  assert.equal(row({ sched: [5] }).absent, 1);
  assert.equal(row({ sched: [0] }).absent, 0);
  const leave = row({ sched: [5], requests: [request('leave')] });
  assert.deepEqual([leave.absent, leave.paidLeave], [0, 1]);
  assert.equal(row({ sched: [5], requests: [request('unpaid', { HalfDay: true })] }).unpaidLeave, 0.5);
  const hol = row({ sched: [5], holidays: [[DAY, { name: 'Lễ', paid: true, bonus: false }]] });
  assert.deepEqual([hol.absent, hol.holidayPaidDays], [0, 1]);
});

test('ngày lễ có lương chỉ tính cho người đang làm việc', () => {
  const holidays = [[DAY, { name: 'Lễ', paid: true, bonus: true }]];
  assert.equal(row({ holidays, emp: { StartDate: '2026-11-11' } }).holidayPaidDays, 0);
  assert.equal(row({ holidays, emp: { EndDate: '2026-11-09' } }).holidayPaidDays, 0);
});

test('đi làm ngày lễ: ghi công lễ và phút lễ, không trả thêm ngày nghỉ lễ', () => {
  const t = row({ punches: [punch('in', '06:30', MORNING), punch('out', '14:30', MORNING)], sched: [5], holidays: [[DAY, { name: 'Lễ', paid: true, bonus: false }]] });
  assert.deepEqual([t.holidayWorkUnits, t.holidayMinutes, t.holidayPaidDays], [1, 480, 0]);
});

test('quên chấm ra: không tính công, báo thiếu giờ ra', () => {
  const t = row({ punches: [punch('in', '06:30', MORNING)], sched: [5] });
  assert.deepEqual([t.units, t.missingOut, t.absent], [0, 1, 0]);
});

test('đơn xin muộn được duyệt thì không tính lần phạt', () => {
  const punches = [punch('in', '07:00', MORNING, { LateMinutes: 30 }), punch('out', '14:30', MORNING)];
  assert.equal(row({ punches, sched: [5] }).lateCount, 1);
  assert.equal(row({ punches, sched: [5], requests: [request('late_early', { PunchKind: 'in' })] }).lateCount, 0);
});

test('ca hành chính không cần chấm công tự đủ công', () => {
  const office = { ...OFFICE, NoPunch: true };
  assert.equal(row({ shifts: [office], defaults: [1] }).units, 1);
  assert.equal(row({ shifts: [office], defaults: [1], requests: [request('leave', { HalfDay: true })] }).units, 0.5);
  assert.equal(row({ shifts: [office], defaults: [1], requests: [request('unpaid')] }).units, 0);
});

test('làm tròn giờ part-time', () => {
  assert.equal(roundMinutes(134, { roundMinutes: 15, roundMode: 'down' }), 120);
  assert.equal(roundMinutes(134, { roundMinutes: 15, roundMode: 'nearest' }), 135);
  assert.equal(roundMinutes(121, { roundMinutes: 15, roundMode: 'up' }), 135);
  assert.equal(roundMinutes(134, { roundMinutes: 0, roundMode: 'down' }), 134);
});

const classify = (kind, hhmm, { open = null, prev = null, shifts = [MORNING, EVENING, OFFICE], sched = [5], date = DAY } = {}) =>
  classifyPunch(1, [], kind, atVn(date, hhmm), open, null, prev, {
    allShifts: shifts, allShiftsInclInactive: shifts, rules: DEFAULT_RULES, sched: new Map([[DAY, sched]]),
  });

test('đi muộn chỉ tính khi quá số phút cho phép', async () => {
  assert.equal((await classify('in', '06:35')).late, 0);
  assert.equal((await classify('in', '06:36')).late, 6);
  assert.equal((await classify('in', '06:10')).shift.Id, 5);
});

test('ca có nghỉ trưa: ra nghỉ và vào lại đúng giờ không bị phạt', async () => {
  const open = punch('in', '08:00', OFFICE);
  assert.equal((await classify('out', '12:00', { open, sched: [1] })).early, 0);
  const prev = punch('out', '12:00', OFFICE);
  assert.equal((await classify('in', '13:00', { prev, sched: [1] })).late, 0);
  assert.equal((await classify('in', '13:05', { prev, sched: [1] })).late, 0); // trong 5 phút cho phép
  assert.equal((await classify('in', '13:20', { prev, sched: [1] })).late, 20);
});

test('làm nối ca: về sớm tính theo giờ hết ca sau', async () => {
  const open = punch('in', '06:30', MORNING);
  assert.equal((await classify('out', '21:40', { open, sched: [5, 6] })).early, 20);
  assert.equal((await classify('out', '14:30', { open, sched: [5, 6] })).early, 0);
  assert.equal((await classify('out', '14:00', { open, sched: [5] })).early, 30);
});

test('ca qua đêm vẫn tính về ngày bắt đầu ca', async () => {
  const night = shift(8, '22:00', '06:00');
  const open = punch('in', '22:00', night);
  const r = await classify('out', '05:00', { open, shifts: [night], sched: [8], date: '2026-11-11' });
  assert.deepEqual([r.workDate, r.early], [DAY, 60]);
});

test('kiểm tra hai ca trùng giờ', () => {
  assert.equal(shiftsOverlapTime(MORNING, EVENING), false); // nối nhau 14:30
  assert.equal(shiftsOverlapTime(MORNING, OFFICE), true);
  assert.equal(shiftsOverlapTime(shift(8, '22:00', '06:45'), MORNING), true); // qua đêm chạm ca sáng
  assert.equal(findOverlap([{ ...MORNING, WeekDays: [1] }, { ...OFFICE, WeekDays: [2] }], true), null);
});

test('ngày giờ Việt Nam không phụ thuộc múi giờ máy chủ', () => {
  assert.equal(vnDateStr(new Date('2026-10-31T17:00:00Z')), '2026-11-01');
  assert.equal(vnDateStr(new Date('2026-10-31T16:59:59Z')), '2026-10-31');
  assert.equal(weekdayOf('2026-11-01'), 7);
});
