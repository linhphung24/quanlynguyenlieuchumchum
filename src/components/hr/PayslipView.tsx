'use client';

import { fmtMoney } from '@/components/shared/ui';
import { PayLine, PayslipDetail, SALARY_TYPE_LABELS } from './hrTypes';

const fmtN = (n: number | undefined) => Number(n || 0).toLocaleString('vi-VN', { maximumFractionDigits: 2 });

/** Gom các dòng phiếu lương theo cột bảng lương (phiếu cũ không có mã → đoán theo nhãn). */
export function bucket(lines: PayLine[]) {
  const sum = (f: (l: PayLine) => boolean) => lines.filter(f).reduce((a, l) => a + l.amount, 0);
  const is = (l: PayLine, codes: string[], prefixes: string[]) => (l.code ? codes.includes(l.code) : prefixes.some((p) => l.label.startsWith(p)));
  return {
    main: sum((l) => l.group === 'earn' && is(l, ['base', 'holiday'], ['Lương'])),
    ot: sum((l) => l.group === 'earn' && is(l, ['ot'], ['Làm thêm'])),
    allowance: sum((l) => l.group === 'earn' && is(l, ['meal', 'allowance'], ['Phụ cấp'])),
    bonus: sum((l) => l.group === 'earn' && is(l, ['bonus'], ['Thưởng'])),
    fine: sum((l) => l.group === 'deduct' && is(l, ['fine'], ['Phạt'])),
    insurance: sum((l) => l.group === 'deduct' && is(l, ['insurance'], ['BHXH'])),
    other: sum((l) => l.group === 'deduct' && is(l, ['tax', 'advance', 'deduction'], ['Khấu trừ', 'Tạm ứng'])),
  };
}

const sectionTitle = (n: number, text: string) => (
  <div className="bg-slate-50 border-y border-slate-200 px-3 py-1.5 font-semibold text-slate-900">
    {n}. {text}
  </div>
);

function Row({ label, note, value, strong }: { label: React.ReactNode; note?: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 px-3 py-1.5 border-b border-slate-100 ${strong ? 'font-semibold text-slate-900' : ''}`}>
      <div className="min-w-0">
        <div>{label}</div>
        {note && <div className="text-[10px] text-slate-400">{note}</div>}
      </div>
      <div className="font-mono whitespace-nowrap text-right">{value}</div>
    </div>
  );
}

/** Phiếu lương gửi nhân viên: 1. Chỉ tiêu chung · 2. Thu nhập · 3. Giảm trừ · 4. Tiền thực nhận. */
export function PayslipView({ d }: { d: PayslipDetail }) {
  const earn = d.lines.filter((l) => l.group === 'earn');
  const deduct = d.lines.filter((l) => l.group === 'deduct');
  const fixed = (d.fixedAllowances || []).reduce((s, a) => s + a.amount, 0);
  const fixedNames = (d.fixedAllowances || []).map((a) => a.name).join(', ');
  const holidays = (d.holidayPaidDays || 0) + (d.holidayWorkUnits || 0);
  const actual = d.actualDays ?? d.units + d.paidLeave + d.business;
  const sameInsurance = !!d.insuranceSalary && d.insuranceSalary === d.baseSalary && d.salaryType === 'monthly';

  return (
    <div className="text-xs border border-slate-200 rounded overflow-hidden">
      <div className="px-3 py-2.5 text-center border-b border-slate-200">
        <div className="text-sm font-semibold text-slate-900 uppercase">Phiếu lương tháng {d.month.slice(5, 7)}/{d.month.slice(0, 4)}</div>
        <div className="text-slate-600 mt-0.5">
          {d.name}
          {d.employeeCode ? ` · ${d.employeeCode}` : ''}
          {d.position || d.department ? ` · ${[d.position, d.department].filter(Boolean).join(' — ')}` : ''}
        </div>
      </div>

      {sectionTitle(1, 'Các chỉ tiêu chung')}
      {d.salaryType === 'hourly' ? (
        <Row label="Lương theo giờ" value={fmtMoney(d.hourlyRate)} />
      ) : (
        <Row
          label={d.salaryType === 'daily' ? 'Lương / ngày công' : sameInsurance ? 'Lương cơ bản (mức đóng BHXH)' : 'Lương cơ bản'}
          value={fmtMoney(d.baseSalary)}
        />
      )}
      {!sameInsurance && !!d.insuranceSalary && <Row label="Mức đóng BHXH" value={fmtMoney(d.insuranceSalary)} />}
      {fixed > 0 && <Row label={`Phụ cấp cố định${fixedNames ? ` (${fixedNames})` : ''}`} value={fmtMoney(fixed)} />}
      {d.salaryType === 'hourly' ? (
        <Row label="Giờ làm (đã làm tròn)" value={fmtN(d.hours)} />
      ) : (
        <>
          {d.salaryType === 'monthly' && <Row label="Ngày công chế độ" value={d.standardDays} />}
          <Row
            label="Ngày công thực tế"
            note={d.paidLeave || d.business ? `Gồm phép ${fmtN(d.paidLeave)} · công tác ${fmtN(d.business)}` : undefined}
            value={
              <>
                {fmtN(actual)}
                <span className="text-slate-400 font-sans"> | Ngày lễ </span>
                {fmtN(holidays)}
              </>
            }
          />
        </>
      )}
      <Row
        label="Giờ tăng ca"
        value={
          <>
            {fmtN(d.otNormalHours ?? d.otHours)} <span className="text-slate-400 font-sans">(thường) | </span>
            {fmtN(d.otHolidayHours)} <span className="text-slate-400 font-sans">(lễ)</span>
          </>
        }
      />
      {(d.lateCount > 0 || d.earlyCount > 0 || d.absent > 0 || d.unpaidLeave > 0) && (
        <Row label="Đi muộn / về sớm / vắng / nghỉ không lương" value={`${d.lateCount} / ${d.earlyCount} / ${d.absent} / ${fmtN(d.unpaidLeave)}`} />
      )}

      {sectionTitle(2, 'Thu nhập')}
      {earn.map((l, i) => (
        <Row key={i} label={l.label} note={l.note} value={fmtMoney(l.amount)} />
      ))}
      <Row label="Tổng thu nhập" value={fmtMoney(d.gross)} strong />

      {sectionTitle(3, 'Giảm trừ')}
      {deduct.map((l, i) => (
        <Row key={i} label={l.label} note={l.note} value={fmtMoney(l.amount)} />
      ))}
      <Row label="Tổng giảm trừ" value={fmtMoney(d.deductions)} strong />

      <div className="flex justify-between items-center px-3 py-2.5 bg-[#fdf6ec] border-t border-slate-200 text-sm font-semibold text-slate-900">
        <span>4. Tiền thực nhận</span>
        <span className="font-mono text-[#a35f2c]">{fmtMoney(d.net)} đ</span>
      </div>

      {d.warnings?.length > 0 && <p className="px-3 py-2 text-[#a35f2c] border-t border-slate-100">Lưu ý: {d.warnings.join(' · ')}</p>}
      {d.note && <p className="px-3 py-2 text-slate-500 border-t border-slate-100 whitespace-pre-line">{d.note}</p>}
      {!d.version && <p className="px-3 pb-2 text-[10px] text-slate-400">Loại lương: {SALARY_TYPE_LABELS[d.salaryType]} · phiếu tính theo mẫu cũ, tính lại bảng lương để có đủ chỉ tiêu.</p>}
    </div>
  );
}
