'use client';

import React from 'react';
import { CashVoucherDetail } from '@/types';
import { getAccountName } from '@/lib/accounts';
import { Spinner, fmtMoney } from '@/components/shared/ui';

/** Bảng định khoản của 1 phiếu thu / chi (chỉ xem). `ready` = đã tải xong dòng định khoản. */
export function VoucherLines({ details, ready }: { details: CashVoucherDetail[]; ready: boolean }) {
  return (
    <table className="w-full text-left text-[13px] border-collapse">
      <thead className="sticky top-0 z-10 bg-white text-[#5b4a3b] text-xs border-b border-[#ddd0c1]">
        <tr>
          <th className="px-3 md:px-5 py-2 font-semibold">Diễn giải</th>
          <th className="px-3 py-2 w-60 font-semibold hidden md:table-cell">TK Nợ</th>
          <th className="px-3 py-2 w-60 font-semibold hidden md:table-cell">TK Có</th>
          <th className="px-3 md:px-5 py-2 w-36 text-right font-semibold">Số tiền</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {details.length === 0 ? (
          <tr>
            <td colSpan={4} className="p-6 text-center text-slate-500">
              {ready ? 'Phiếu không có dòng định khoản.' : <Spinner />}
            </td>
          </tr>
        ) : (
          details.map((d, i) => (
            <tr key={i} className="align-top">
              <td className="px-3 md:px-5 py-2">
                {d.Description}
                <span className="block md:hidden text-xs text-slate-500 mt-0.5">
                  Nợ {d.DebitAccount || '?'} / Có {d.CreditAccount || '?'}
                </span>
              </td>
              <td className="px-3 py-2 hidden md:table-cell">
                <AccountCell code={d.DebitAccount} />
              </td>
              <td className="px-3 py-2 hidden md:table-cell">
                <AccountCell code={d.CreditAccount} />
              </td>
              <td className="px-3 md:px-5 py-2 text-right tabular-nums font-semibold">{fmtMoney(Number(d.Amount))}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

function AccountCell({ code }: { code?: string }) {
  if (!code) return <span className="text-slate-500">Chưa ghi</span>;
  const name = getAccountName(code);
  return (
    <span className="text-slate-600">
      <span className="font-semibold text-[#1a0f07]">{code}</span>
      {name && ` ${name}`}
    </span>
  );
}
