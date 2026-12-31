// Lương, thuế TNCN, bảo hiểm. Số kỳ vọng tính tay hoặc lấy từ bảng lương cũ đã đối chiếu, KHÔNG chép từ kết quả của code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computePayslip, progressiveTax, samplePayslip } from '../src/lib/hr/payroll.ts';
import { DEFAULT_RULES } from '../src/lib/hr/settings.ts';
import { contributionOf, DEFAULT_INSURANCE, payDeadline } from '../src/lib/hr/insuranceForms.ts';
import { PIT_EXCEL } from '../src/components/hr/payrollExcel.ts';

const rules = (o = {}) => ({ ...DEFAULT_RULES, ...o });
const emp = (salary, o = {}) => ({
  UserId: 1, Name: 'A', EmployeeCode: 'NV1', Department: '', EmploymentType: 'fulltime', Birthday: '1990-01-15', ...o,
  Salary: { SalaryType: 'monthly', BaseSalary: 0, HourlyRate: 0, InsuranceSalary: 0, Allowances: [], Dependents: 0, LifeInsurance: 0, ...salary },
});
const sheet = (t = {}) => ({
  totals: {
    units: 26, hours: 0, minutes: 0, roundedMinutes: 0, paidLeave: 0, unpaidLeave: 0, business: 0, holidayPaidDays: 0, bonusHolidays: 0,
    lateCount: 0, earlyCount: 0, lateMinutes: 0, earlyMinutes: 0, excused: 0, otMinutes: 0, otHolidayMinutes: 0, holidayWorkUnits: 0,
    holidayMinutes: 0, absent: 0, missingOut: 0, workDays: 26, ...t,
  },
});
const pay = (e, t, r = {}, adj = [], month = '2026-11') => computePayslip(e, sheet(t), rules(r), adj, month);
const amount = (p, code) => p.lines.filter((l) => l.code === code).reduce((s, l) => s + l.amount, 0);

test('phiếu mẫu của tiệm ra đúng 8.368.096 như bảng lương cũ', () => {
  const p = samplePayslip(rules({ otMultiplier: 1 }), '2026-11');
  assert.equal(p.net, 8368096);
});

test('thuế luỹ tiến 5 bậc: đúng ở từng mốc', () => {
  const cases = [[0, 0], [10e6, 500e3], [10e6 + 100, 500010], [30e6, 2.5e6], [60e6, 8.5e6], [100e6, 20.5e6], [120e6, 27.5e6]];
  for (const [income, tax] of cases) assert.equal(progressiveTax(income), tax);
  assert.equal(progressiveTax(-5e6), 0);
});

test('công thức thuế trong file Excel khớp với phần mềm', () => {
  const excel = (x) =>
    new Function('ROUND', 'MAX', `return ${PIT_EXCEL(`(${x})`).replace(/(\d+)%/g, '($1/100)')}`)((n) => Math.round(n), Math.max);
  for (let x = -5e6; x <= 150e6; x += 1234567) assert.equal(excel(x), progressiveTax(x), `thu nhập ${x}`);
});

test('giảm trừ bản thân và người phụ thuộc trước khi tính thuế', () => {
  // 40tr − 15,5tr − 6,2tr = 18,3tr → 500k + 8,3tr × 10%
  const p = pay(emp({ BaseSalary: 40e6, Dependents: 1 }));
  assert.equal(amount(p, 'tax'), 1330000);
  assert.equal(p.net, 38670000);
  assert.equal(amount(pay(emp({ BaseSalary: 15e6 })), 'tax'), 0);
});

test('nhập tay thuế thì thay số tự tính', () => {
  const p = pay(emp({ BaseSalary: 40e6 }), {}, {}, [{ Kind: 'tax', Amount: 123456, Note: '' }]);
  assert.equal(amount(p, 'tax'), 123456);
});

test('cộng tác viên: khấu trừ 10% khi nhận từ 5 triệu', () => {
  const e = emp({ SalaryType: 'daily', BaseSalary: 300000 }, { EmploymentType: 'collaborator' });
  const p = pay(e, { units: 20 });
  assert.equal(p.gross, 6000000);
  assert.equal(p.net, 5400000);
  assert.equal(pay(e, { units: 16 }).net, 4800000);
});

test('lương tháng chia theo công; nghỉ phép có lương, nghỉ không lương thì không', () => {
  assert.equal(amount(pay(emp({ BaseSalary: 7.8e6 }), { units: 13, paidLeave: 2, unpaidLeave: 3 }), 'base'), 4500000);
});

test('không đi làm ngày nào thì không có phụ cấp cố định', () => {
  const p = pay(emp({ BaseSalary: 5e6, Allowances: [{ name: 'xăng', amount: 500000, per: 'month' }] }), { units: 0, workDays: 0 }, { prorateFixedAllowances: false });
  assert.equal(p.gross, 0);
  assert.equal(p.net, 0);
});

test('ăn ca chia theo công khi bật quy định, mặc định trả đủ', () => {
  const e = emp({ BaseSalary: 5.2e6, Allowances: [{ name: 'ăn ca', amount: 35000, per: 'day', taxFree: true }] });
  assert.equal(amount(pay(e, { units: 13 }), 'meal'), 455000);
  assert.equal(amount(pay(e, { units: 13 }, { prorateMealOt: true }), 'meal'), 227500);
});

test('tăng ca ngày thường và ngày lễ tính hệ số riêng', () => {
  // 5,2tr ÷ 26 ÷ 8 = 25.000 đ/giờ
  const p = pay(emp({ BaseSalary: 5.2e6 }), { otMinutes: 600, otHolidayMinutes: 120 }, { otMultiplier: 1.5, otHolidayMultiplier: 2 });
  assert.equal(amount(p, 'ot'), 300000); // 8 giờ × 25.000 × 1,5
  assert.equal(amount(p, 'holiday'), 100000); // 2 giờ × 25.000 × 2
});

test('đi làm ngày lễ: công đó chỉ nằm ở lương ngày lễ, không tính hai lần', () => {
  const p = pay(emp({ BaseSalary: 5.2e6 }), { units: 26, holidayWorkUnits: 1 }, { holidayWorkMultiplier: 3 });
  assert.equal(amount(p, 'base'), 5000000); // 25 công
  assert.equal(amount(p, 'holiday'), 600000); // 200.000 × 3
});

test('lương giờ: giờ làm ngày lễ cộng thêm 200%, đơn tăng ca lễ không tính lần hai', () => {
  const e = emp({ SalaryType: 'hourly', HourlyRate: 25000 }, { EmploymentType: 'parttime' });
  const p = pay(e, { units: 0, hours: 100, holidayMinutes: 480, otMinutes: 120, otHolidayMinutes: 120 }, { hourlyHolidayExtra: 2 });
  assert.equal(amount(p, 'base'), 2500000);
  assert.equal(amount(p, 'holiday'), 400000);
  assert.equal(amount(p, 'ot'), 0);
});

test('phạt muộn sớm, phạt khác, tạm ứng, bảo hiểm trừ đúng', () => {
  const p = pay(
    emp({ BaseSalary: 10e6, InsuranceSalary: 5.4e6, LifeInsurance: 200000 }), { lateCount: 2, earlyCount: 1 },
    { lateFine: 50000, earlyFine: 30000, insuranceRate: 10.5 },
    [{ Kind: 'advance', Amount: 1e6, Note: '' }, { Kind: 'deduction', Amount: 70000, Note: '' }],
  );
  assert.equal(amount(p, 'insurance'), 567000);
  assert.equal(amount(p, 'fine'), 200000);
  assert.equal(p.net, 10e6 - 567000 - 200000 - 1e6 - 200000);
});

test('thưởng sinh nhật đúng tháng, đúng loại hợp đồng', () => {
  const e = emp({ BaseSalary: 5e6 }, { Birthday: '1995-11-20' });
  assert.equal(amount(pay(e, {}, { birthdayBonus: 500000 }), 'bonus'), 500000);
  assert.equal(amount(pay(e, {}, { birthdayBonus: 500000 }, [], '2026-10'), 'bonus'), 0);
  assert.equal(amount(pay({ ...e, EmploymentType: 'intern' }, {}, { birthdayBonus: 500000 }), 'bonus'), 0);
});

test('tổng phiếu khớp từng dòng, thực lĩnh âm thì cảnh báo', () => {
  const p = pay(emp({ BaseSalary: 7e6 }), { units: 17.5, otMinutes: 95, lateCount: 1 }, {}, [{ Kind: 'advance', Amount: 9e6, Note: '' }]);
  assert.equal(p.gross - p.deductions, p.net);
  assert.equal(p.lines.reduce((s, l) => s + (l.group === 'earn' ? l.amount : -l.amount), 0), p.net);
  assert.ok(p.lines.every((l) => Number.isInteger(l.amount)));
  assert.ok(p.warnings.includes('Thực lĩnh âm'));
});

test('BHXH: tỷ lệ hai bên và mức trần theo tháng', () => {
  const c = contributionOf(10e6, DEFAULT_INSURANCE, '2026-11');
  assert.equal(c.ee.total, 1050000);
  assert.equal(c.er.total, 2150000);
  const high = contributionOf(200e6, DEFAULT_INSURANCE, '2026-11');
  assert.equal(high.ee.bhxh, 4048000); // 50,6tr × 8%
  assert.equal(high.ee.bhtn, 1062000); // 106,2tr × 1%
  assert.equal(contributionOf(200e6, DEFAULT_INSURANCE, '2026-06').ee.bhxh, 3744000); // trần cũ 46,8tr
  assert.equal(payDeadline('2026-11'), '2026-12-31');
  assert.equal(payDeadline('2027-01'), '2027-02-28');
});
