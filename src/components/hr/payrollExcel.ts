/**
 * Xuất bảng lương ra Excel CÓ CÔNG THỨC (bố cục theo file bảng lương cũ của tiệm).
 * Ô nhập (công, giờ, lương thành phần, phụ cấp, số lần muộn...) là số; các cột tính (lương cơ bản, tăng ca, gross,
 * lương ngày công, ngày lễ, BHXH, trừ lương, tổng thu nhập, giảm trừ, thu nhập chịu thuế, thuế TNCN, thực lĩnh) là công thức
 * tham chiếu sheet "Tham số" → sửa số trong Excel là tự tính lại.
 * Công thức phải khớp `computePayslip` (src/lib/hr/payroll.ts) — sửa cách tính thì sửa CẢ 2.
 */
import * as XLSX from 'xlsx';
import { buildReportSheet, fileName } from '@/lib/excelReport';
import type { PaySheetData, PayslipDetail } from './hrTypes';

export interface ExcelPayRow {
  UserName: string;
  Net: number;
  Detail: PayslipDetail;
}

const PARAMS = 'Tham số';
const P = (row: number) => `'${PARAMS}'!$B$${row}`;
// Dòng của từng tham số trong sheet "Tham số"
const PR = {
  hpd: 2, ot: 3, otHol: 4, holWork: 5, ins: 6, late: 7, early: 8, self: 9, dep: 10, mealOt: 11, fixedPro: 12, rateAllow: 13,
  taxBH: 14, mealCap: 15, otPrem: 16, casualThr: 17, casualRate: 18,
};
/** Thuế luỹ tiến 5 bậc (Luật 109/2025/QH15) dạng rút gọn — khớp PIT_BRACKETS ở src/lib/hr/payroll.ts. */
export const PIT_EXCEL = (x: string) => `ROUND(MAX(0,${x}*5%,${x}*10%-500000,${x}*20%-3500000,${x}*30%-9500000,${x}*35%-14500000),0)`;

function colName(i: number) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

type Cell = { v?: number | string; f?: string; money?: boolean; num?: boolean };

export function exportPayrollExcel(opts: { month: string; rows: ExcelPayRow[]; company: string[]; statusLabel: string }) {
  const { month, rows, company, statusLabel } = opts;
  const label = `${month.slice(5, 7)}/${month.slice(0, 4)}`;
  const first = rows.find((r) => r.Detail.sheet)?.Detail.sheet;
  const rl: PaySheetData['rules'] = first?.rules || {
    hoursPerDay: 8,
    otMultiplier: 1.5,
    otHolidayMultiplier: 2,
    holidayWorkMultiplier: 3,
    insuranceRate: 10.5,
    lateFine: 50000,
    earlyFine: 50000,
    taxSelfDeduction: 15_500_000,
    taxDependentDeduction: 6_200_000,
    prorateMealOt: false,
    prorateFixedAllowances: true,
    rateIncludesAllowances: true,
    autoTax: true,
  };

  // Mỗi tên phụ cấp cố định = 1 cột (thứ tự xuất hiện)
  const fixedNames: string[] = [];
  for (const r of rows) for (const a of r.Detail.sheet?.fixed || []) if (!fixedNames.includes(a.name)) fixedNames.push(a.name);

  const cols: { key: string; header: string; width: number }[] = [
    { key: 'stt', header: 'STT', width: 5 },
    { key: 'code', header: 'Mã nhân viên', width: 12 },
    { key: 'name', header: 'Họ tên', width: 22 },
    { key: 'dept', header: 'Phòng ban', width: 14 },
    { key: 'bankNo', header: 'Số tài khoản ngân hàng', width: 18 },
    { key: 'bank', header: 'Tên ngân hàng', width: 12 },
    { key: 'std', header: 'Công chuẩn', width: 8 },
    { key: 'act', header: 'Công thực tế', width: 8 },
    { key: 'prob', header: 'Công thử việc', width: 8 },
    { key: 'hol', header: 'Công ngày lễ', width: 8 },
    { key: 'holWork', header: 'Công đi làm ngày lễ', width: 8 },
    { key: 'otH', header: 'Giờ tăng ca', width: 8 },
    { key: 'otHolH', header: 'Tăng ca ngày lễ (giờ)', width: 9 },
    { key: 'lcb', header: 'Lương cơ bản*', width: 13 },
    { key: 'comp', header: 'Lương thành phần (đóng BHXH)*', width: 13 },
    { key: 'meal', header: 'Phụ cấp ăn ca', width: 12 },
    { key: 'otPay', header: 'Lương tăng ca', width: 12 },
    ...fixedNames.map((n, i) => ({ key: `fx${i}`, header: `Phụ cấp ${n}*`, width: 13 })),
    { key: 'gross', header: 'Lương gross', width: 13 },
    { key: 'work', header: 'Lương ngày công', width: 13 },
    { key: 'holPay', header: 'Lương ngày lễ', width: 12 },
    { key: 'insBase', header: 'Mức lương đóng BH', width: 12 },
    { key: 'ins', header: 'BHXH', width: 11 },
    { key: 'late', header: 'Số lần đi muộn', width: 7 },
    { key: 'early', header: 'Số lần về sớm', width: 7 },
    { key: 'fine', header: 'Trừ lương (đi trễ / về sớm)', width: 11 },
    { key: 'fine2', header: 'Phạt vi phạm', width: 11 },
    { key: 'supp', header: 'Lương bổ sung tháng trước', width: 12 },
    { key: 'bonus', header: 'Tiền thưởng', width: 11 },
    { key: 'total', header: 'Tổng thu nhập', width: 13 },
    { key: 'deps', header: 'Số người phụ thuộc', width: 8 },
    { key: 'family', header: 'Tổng giảm trừ gia cảnh', width: 13 },
    { key: 'taxInc', header: 'Thu nhập chịu thuế (trước miễn, giảm trừ)', width: 13 },
    { key: 'free', header: 'Thu nhập miễn thuế (ăn ca, PC miễn thuế, phần TC / lễ cao hơn ngày thường)', width: 14 },
    { key: 'taxable', header: 'Thu nhập tính thuế', width: 13 },
    { key: 'tax', header: 'Thuế TNCN khấu trừ', width: 11 },
    { key: 'adv', header: 'Tạm ứng', width: 11 },
    { key: 'life', header: 'Đóng bảo hiểm nhân thọ', width: 11 },
    { key: 'net', header: 'Lương thực lĩnh (chuyển khoản)', width: 14 },
    { key: 'sign', header: 'Ký nhận', width: 10 },
  ];
  const idx = new Map(cols.map((c, i) => [c.key, i]));
  const L = (key: string) => colName(idx.get(key)!);

  const infoLines = [...company, `Tháng ${label} · ${statusLabel}`, 'Cột có dấu * và các ô số liệu sửa được — cột tính là công thức, tham số ở sheet "Tham số".'];
  const headerRow = infoLines.length + 3; // 1 dòng tiêu đề + info + 1 dòng trống
  const firstData = headerRow + 1;

  const ws: XLSX.WorkSheet = {};
  const put = (r: number, c: number, cell: Cell) => {
    const addr = `${colName(c)}${r}`;
    const o: XLSX.CellObject = cell.f
      ? { t: 'n', f: cell.f, v: typeof cell.v === 'number' ? cell.v : 0 }
      : typeof cell.v === 'number'
        ? { t: 'n', v: cell.v }
        : { t: 's', v: cell.v ?? '' };
    if (cell.money) o.z = '#,##0';
    else if (cell.num) o.z = '#,##0.##';
    ws[addr] = o;
  };

  put(1, 0, { v: `BẢNG THANH TOÁN TIỀN LƯƠNG THÁNG ${label}` });
  infoLines.forEach((t, i) => put(2 + i, 0, { v: t }));
  cols.forEach((c, i) => put(headerRow, i, { v: c.header }));

  const MONEY = new Set(['lcb', 'comp', 'meal', 'otPay', 'gross', 'work', 'holPay', 'insBase', 'ins', 'fine', 'fine2', 'supp', 'bonus', 'total', 'family', 'taxInc', 'free', 'taxable', 'tax', 'adv', 'life', 'net', ...fixedNames.map((_, i) => `fx${i}`)]);
  const NUM = new Set(['std', 'act', 'prob', 'hol', 'holWork', 'otH', 'otHolH', 'late', 'early', 'deps']);

  rows.forEach((r, i) => {
    const R = firstData + i;
    const d = r.Detail;
    const s = d.sheet;
    const c = (key: string) => `${L(key)}${R}`;
    const set = (key: string, cell: Cell) => put(R, idx.get(key)!, { ...cell, money: MONEY.has(key), num: NUM.has(key) });
    const fx = (s?.fixed || []).reduce<Record<string, { amount: number; taxFree: boolean }>>((m, a) => ((m[a.name] = a), m), {});
    const fixedRefs = fixedNames.map((_, k) => c(`fx${k}`));
    const sumFixed = fixedRefs.length ? `SUM(${fixedRefs[0]}:${fixedRefs[fixedRefs.length - 1]})` : '0';
    const monthly = d.salaryType === 'monthly' && !!s;

    set('stt', { v: i + 1 });
    set('code', { v: d.employeeCode || '' });
    set('name', { v: r.UserName });
    set('dept', { v: d.department || '' });
    set('bankNo', { v: s?.bankAccount || '' });
    set('bank', { v: s?.bankName || '' });
    set('std', { v: d.standardDays });
    set('act', { v: d.actualDays ?? d.units });
    set('prob', { v: s?.probationDays || 0 });
    set('hol', { v: d.holidayPaidDays || 0 });
    set('holWork', { v: d.holidayWorkUnits || 0 });
    set('otH', { v: d.otNormalHours ?? d.otHours ?? 0 });
    set('otHolH', { v: d.otHolidayHours || 0 });
    set('comp', { v: s?.componentSalary ?? (d.salaryType === 'monthly' ? d.baseSalary : 0) });
    set('meal', { v: s?.mealRaw ?? 0 });
    fixedNames.forEach((n, k) => set(`fx${k}`, { v: fx[n]?.amount || 0 }));

    const lcbV = (s?.componentSalary || 0) + (s?.fixed || []).reduce((a, x) => a + x.amount, 0);
    const otPayV = s ? s.otRaw : 0;
    if (monthly) {
      const rateBase = `IF(${P(PR.rateAllow)}=1,${c('lcb')},${c('comp')})`;
      const hourly = `${rateBase}/${c('std')}/${P(PR.hpd)}`;
      set('lcb', { f: `${c('comp')}+${sumFixed}`, v: lcbV });
      set('otPay', { f: `ROUND(${c('otH')}*${hourly}*${P(PR.ot)},0)`, v: otPayV });
      set('gross', { f: `${c('comp')}+${c('meal')}+${c('otPay')}+${sumFixed}`, v: lcbV + (s?.mealRaw || 0) + otPayV });
      set('work', {
        f:
          `ROUND(IF(${P(PR.fixedPro)}=1,(${c('comp')}+${sumFixed})/${c('std')}*${c('act')},${c('comp')}/${c('std')}*${c('act')}+IF(${c('act')}>0,${sumFixed},0))` +
          `+IF(${P(PR.mealOt)}=1,(${c('meal')}+${c('otPay')})*(${c('act')}+${c('hol')}+${c('holWork')})/${c('std')},${c('meal')}+${c('otPay')}),0)`,
        v: s!.workPay,
      });
      set('holPay', {
        f: `ROUND(${rateBase}/${c('std')}*${c('hol')}+${rateBase}/${c('std')}*${c('holWork')}*${P(PR.holWork)}+${c('otHolH')}*${hourly}*${P(PR.otHol)},0)`,
        v: s!.holidayPay,
      });
    } else {
      // Lương ngày / giờ: ghi số đã tính (không có công thức chia công chuẩn)
      set('lcb', { v: d.salaryType === 'hourly' ? d.hourlyRate : d.baseSalary });
      set('otPay', { v: otPayV });
      set('gross', { v: s ? s.workPay : d.gross });
      set('work', { v: s ? s.workPay : d.gross });
      set('holPay', { v: s?.holidayPay || 0 });
    }
    set('insBase', { v: s?.insuranceSalary ?? d.insuranceSalary ?? 0 });
    set('ins', { f: `ROUND(${c('insBase')}*${P(PR.ins)}/100,0)`, v: s?.insurance || 0 });
    set('late', { v: d.lateCount || 0 });
    set('early', { v: d.earlyCount || 0 });
    set('fine', { f: `${c('late')}*${P(PR.late)}+${c('early')}*${P(PR.early)}`, v: s?.lateEarlyFine || 0 });
    set('fine2', { v: s?.otherFine || 0 });
    set('supp', { v: s?.supplement || 0 });
    set('bonus', { v: s?.bonus || 0 });
    set('total', {
      f: `${c('work')}+${c('holPay')}-${c('ins')}-${c('fine')}-${c('fine2')}+${c('supp')}+${c('bonus')}`,
      v: s ? s.workPay + s.holidayPay - s.insurance - s.lateEarlyFine - s.otherFine + s.supplement + s.bonus : d.gross,
    });
    set('deps', { v: s?.dependents || 0 });
    set('family', { f: `${P(PR.self)}+${c('deps')}*${P(PR.dep)}`, v: s?.familyDeduction || 0 });
    // Phiếu tính từ 12/2026 (có taxIncome) theo Luật 109/2025 + NĐ 253/2026 — công thức đọc công tắc ở sheet Tham số.
    // Phiếu cũ: giữ cách cũ (chịu thuế = lương ngày công, miễn = ăn ca + PC miễn thuế) để khớp số đã tính.
    const legal = !!s && s.taxIncome !== undefined;
    const casual = legal && !!s!.casual;
    const prorate = `IF(${P(PR.mealOt)}=1,(${c('act')}+${c('hol')}+${c('holWork')})/${c('std')},1)`;
    if (casual) {
      set('taxInc', { f: `${c('work')}+${c('holPay')}+${c('supp')}+${c('bonus')}`, v: s!.taxIncome });
      set('free', { v: 0 });
      set('taxable', { f: c('taxInc'), v: s!.taxable });
    } else if (legal) {
      set('taxInc', { f: `${c('work')}+IF(${P(PR.taxBH)}=1,${c('holPay')}+${c('supp')}+${c('bonus')},0)`, v: s!.taxIncome });
      const freeParts: string[] = [];
      if (s!.mealTaxFree) {
        const mealBase = s!.mealTaxFree === s!.mealRaw ? c('meal') : String(s!.mealTaxFree);
        freeParts.push(`IF(${P(PR.mealCap)}>0,MIN(${mealBase}*${prorate},${P(PR.mealCap)}),${mealBase}*${prorate})`);
      }
      fixedNames.forEach((n, k) => fx[n]?.taxFree && freeParts.push(c(`fx${k}`)));
      if (monthly) {
        const rateBase = `IF(${P(PR.rateAllow)}=1,${c('lcb')},${c('comp')})`;
        const hourly = `${rateBase}/${c('std')}/${P(PR.hpd)}`;
        freeParts.push(
          `IF(${P(PR.otPrem)}=1,${c('otH')}*${hourly}*MAX(0,${P(PR.ot)}-1)*${prorate}` +
            `+IF(${P(PR.taxBH)}=1,${rateBase}/${c('std')}*${c('holWork')}*MAX(0,${P(PR.holWork)}-1)+${c('otHolH')}*${hourly}*MAX(0,${P(PR.otHol)}-1),0),0)`,
        );
      } else if (s!.premiumFree) freeParts.push(String(s!.premiumFree));
      set('free', freeParts.length ? { f: `ROUND(${freeParts.join('+')},0)`, v: s!.taxFree } : { v: 0 });
      set('taxable', { f: `${c('taxInc')}-${c('free')}-${c('ins')}-${c('family')}`, v: s!.taxable });
    } else {
      set('taxInc', { f: c('work'), v: s?.workPay || 0 });
      const freeParts: string[] = [];
      if (s && s.mealTaxFree) freeParts.push(s.mealTaxFree === s.mealRaw ? c('meal') : String(s.mealTaxFree));
      fixedNames.forEach((n, k) => fx[n]?.taxFree && freeParts.push(c(`fx${k}`)));
      set('free', freeParts.length ? { f: freeParts.join('+'), v: s?.taxFree || 0 } : { v: 0 });
      set('taxable', { f: `${c('taxInc')}-${c('free')}-${c('ins')}-${c('family')}`, v: s?.taxable || 0 });
    }
    const X = c('taxable');
    if (s && !s.taxManual && s.rules.autoTax) {
      set('tax', {
        f: casual ? `IF(${X}>=${P(PR.casualThr)},ROUND(${X}*${P(PR.casualRate)},0),0)` : PIT_EXCEL(X),
        v: s.tax,
      });
    } else set('tax', { v: s?.tax || 0 });
    set('adv', { v: s?.advance || 0 });
    set('life', { v: s?.lifeInsurance || 0 });
    set('net', { f: `${c('total')}-${c('tax')}-${c('adv')}-${c('life')}`, v: r.Net });
    set('sign', { v: '' });
  });

  // Dòng cộng
  const lastData = firstData + rows.length - 1;
  const totalRow = lastData + 1;
  put(totalRow, idx.get('name')!, { v: 'Tổng cộng' });
  const SUMMED = ['act', 'prob', 'hol', 'holWork', 'otH', 'otHolH', 'late', 'early', ...MONEY];
  for (const key of SUMMED) {
    if (!idx.has(key) || key === 'insBase') continue;
    put(totalRow, idx.get(key)!, rows.length ? { f: `SUM(${L(key)}${firstData}:${L(key)}${lastData})`, money: MONEY.has(key), num: !MONEY.has(key) } : { v: 0 });
  }
  put(totalRow + 2, 2, { v: 'Người lập biểu' });
  put(totalRow + 2, idx.get('gross')!, { v: 'Kế toán trưởng' });
  put(totalRow + 2, idx.get('total')!, { v: 'Giám đốc' });

  ws['!ref'] = `A1:${colName(cols.length - 1)}${totalRow + 2}`;
  ws['!cols'] = cols.map((c) => ({ wch: c.width }));
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: Math.min(cols.length - 1, 12) } }];
  ws['!autofilter'] = { ref: `A${headerRow}:${colName(cols.length - 1)}${Math.max(headerRow, lastData)}` };

  // Sheet tham số
  const params: [string, number, string][] = [
    ['Số giờ / công', rl.hoursPerDay, 'Đơn giá giờ = đơn giá ngày ÷ số giờ'],
    ['Hệ số tăng ca ngày thường', rl.otMultiplier, '1 = 100%, 1,5 = 150%'],
    ['Hệ số tăng ca ngày lễ', rl.otHolidayMultiplier, ''],
    ['Hệ số công đi làm ngày lễ', rl.holidayWorkMultiplier, 'Ngày lễ nghỉ vẫn được 1 ngày lương (cột Công ngày lễ)'],
    ['Tỷ lệ BHXH + BHYT + BHTN người lao động (%)', rl.insuranceRate, '× Mức lương đóng BH'],
    ['Trừ mỗi lần đi muộn', rl.lateFine, ''],
    ['Trừ mỗi lần về sớm', rl.earlyFine, ''],
    ['Giảm trừ gia cảnh bản thân / tháng', rl.taxSelfDeduction, ''],
    ['Giảm trừ mỗi người phụ thuộc / tháng', rl.taxDependentDeduction, ''],
    ['Chia ăn ca + tăng ca theo công (1 = có, 0 = trả đủ)', rl.prorateMealOt ? 1 : 0, '1 = giống file lương cũ: (ăn ca + tăng ca) × công hưởng lương (gồm ngày lễ) ÷ công chuẩn'],
    ['Chia phụ cấp cố định theo công (1 = có, 0 = trả đủ)', rl.prorateFixedAllowances ? 1 : 0, ''],
    ['Đơn giá ngày / giờ gồm phụ cấp cố định (1 = có, 0 = chỉ lương thành phần)', rl.rateIncludesAllowances ? 1 : 0, 'Dùng cho tăng ca + ngày lễ'],
    ['Thưởng, lương ngày lễ, lương bổ sung chịu thuế TNCN (1 = có, 0 = không)', rl.taxBonusHoliday ? 1 : 0, 'Luật Thuế TNCN: thưởng và tiền lương ngày lễ là thu nhập chịu thuế → nên để 1'],
    ['Tiền ăn ca miễn thuế tối đa / tháng (0 = không giới hạn)', rl.mealTaxFreeCap ?? 0, 'NĐ 253/2026/NĐ-CP: 1.200.000đ từ 01/7/2026 (chi bằng tiền)'],
    ['Miễn thuế phần tăng ca / ngày lễ cao hơn ngày thường (1 = có, 0 = không)', rl.otPremiumTaxFree ? 1 : 0, 'Tăng ca trả 100% thì không có phần chênh'],
    ['Ngưỡng khấu trừ 10% lao động thời vụ / cộng tác viên (đ / lần trả)', rl.casualTaxThreshold ?? 5_000_000, 'NĐ 253/2026/NĐ-CP: 5.000.000đ từ 01/7/2026; có cam kết → nhập tay thuế 0'],
    ['Thuế suất khấu trừ lao động thời vụ', 0.1, '10%'],
  ];
  const pws = XLSX.utils.aoa_to_sheet([['Tham số', 'Giá trị', 'Ghi chú'], ...params.map((p) => [p[0], p[1], p[2]])]);
  for (let r = 2; r <= params.length + 1; r++) if (pws[`B${r}`] && Number(pws[`B${r}`].v) >= 1000) pws[`B${r}`].z = '#,##0';
  const note = params.length + 3;
  XLSX.utils.sheet_add_aoa(
    pws,
    [
      ['Cách tính (cột công thức ở sheet Bảng lương):'],
      ['Lương cơ bản = Lương thành phần + các phụ cấp cố định'],
      ['Đơn giá giờ = (Lương cơ bản hoặc Lương thành phần) ÷ Công chuẩn ÷ Số giờ / công'],
      ['Lương tăng ca = Giờ tăng ca × Đơn giá giờ × Hệ số tăng ca'],
      ['Lương gross = Lương thành phần + Ăn ca + Lương tăng ca + Phụ cấp cố định'],
      ['Lương ngày công = (Lương thành phần + Phụ cấp cố định) ÷ Công chuẩn × Công thực tế + Ăn ca + Lương tăng ca'],
      ['Lương ngày lễ = Đơn giá ngày × Công ngày lễ + Đơn giá ngày × Công đi làm ngày lễ × Hệ số + Giờ tăng ca lễ × Đơn giá giờ × Hệ số'],
      ['Tổng thu nhập = Lương ngày công + Lương ngày lễ − BHXH − Trừ lương − Phạt + Lương bổ sung + Thưởng'],
      ['Thu nhập chịu thuế = Lương ngày công + (Lương ngày lễ + Lương bổ sung + Thưởng nếu tham số = 1)'],
      ['Thu nhập miễn thuế = Ăn ca (tối đa mức miễn) + phụ cấp tích miễn thuế + phần tăng ca / ngày lễ cao hơn ngày thường'],
      ['Thu nhập tính thuế = Thu nhập chịu thuế − Miễn thuế − BHXH − Giảm trừ gia cảnh'],
      ['Thuế TNCN: biểu luỹ tiến 5 bậc (Luật 109/2025/QH15) 5% / 10% / 20% / 30% / 35% — đến 10 / 30 / 60 / 100 triệu, trên 100 triệu'],
      ['Lao động thời vụ / cộng tác viên: khấu trừ 10% × tổng tiền trả nếu ≥ ngưỡng'],
      ['Lương thực lĩnh = Tổng thu nhập − Thuế TNCN − Tạm ứng − Bảo hiểm nhân thọ'],
    ],
    { origin: `A${note}` }
  );
  pws['!cols'] = [{ wch: 62 }, { wch: 14 }, { wch: 60 }];

  // Sheet chi tiết từng phiếu
  const detail = buildReportSheet({
    title: `CHI TIẾT PHIẾU LƯƠNG THÁNG ${label}`,
    infoLines: company,
    columns: [
      { header: 'Nhân viên', width: 22 },
      { header: 'Khoản', width: 34 },
      { header: 'Diễn giải', width: 46 },
      { header: 'Cộng', width: 13, format: 'money' },
      { header: 'Trừ', width: 13, format: 'money' },
    ],
    rows: rows.flatMap((r) => [
      ...r.Detail.lines.map((l) => [r.UserName, l.label, l.note || '', l.group === 'earn' ? l.amount : null, l.group === 'deduct' ? l.amount : null]),
      [r.UserName, 'THỰC LĨNH', '', r.Net, null],
    ]),
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Bảng lương');
  XLSX.utils.book_append_sheet(wb, pws, PARAMS);
  XLSX.utils.book_append_sheet(wb, detail, 'Chi tiết');
  (wb as any).Workbook = { ...(wb as any).Workbook, CalcPr: { fullCalcOnLoad: true } };
  XLSX.writeFile(wb, fileName(`Bang_luong_${month}.xlsx`));
}
