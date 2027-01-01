'use client';

import React from 'react';
import { Invoice, InvoiceDetail } from '@/types';
import { fmtDate } from '@/lib/utils';
import { Badge, Spinner, fmtMoney, fmtQty, tfootCls } from '@/components/shared/ui';
import { ItemName } from '@/components/shared/controls';

/** Bảng dòng hàng của 1 phiếu nhập / xuất (chỉ xem). `ready` = đã tải xong dòng hàng. */
export function InvoiceLines({ details, ready }: { details: InvoiceDetail[]; ready: boolean }) {
  return (
    <table className="w-full text-left text-[13px] border-collapse">
      <thead className="sticky top-0 z-10 bg-white text-[#5b4a3b] text-xs border-b border-[#ddd0c1]">
        <tr>
          <th className="px-3 md:px-5 py-2 font-semibold">Tên hàng</th>
          <th className="px-3 py-2 w-28 text-right font-semibold">Số lượng</th>
          <th className="px-3 py-2 w-28 text-right font-semibold hidden md:table-cell">Đơn giá</th>
          <th className="px-3 py-2 w-32 text-right font-semibold">Thành tiền</th>
          <th className="px-3 md:px-5 py-2 w-32 font-semibold hidden md:table-cell">Hạn dùng</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {details.length === 0 ? (
          <tr>
            <td colSpan={5} className="p-6 text-center text-slate-500">
              {ready ? 'Phiếu không có dòng hàng nào.' : <Spinner />}
            </td>
          </tr>
        ) : (
          details.map((d, i) => (
            <tr key={i}>
              <td className="px-3 md:px-5 py-2">
                <ItemName name={d.ProductName} code={d.ProductCode} />
              </td>
              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                {fmtQty(Number(d.Amount))} {d.Unit}
                <span className="block md:hidden text-xs text-slate-500">× {fmtMoney(Number(d.Price))}</span>
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-slate-600 hidden md:table-cell">{fmtMoney(Number(d.Price))}</td>
              <td className="px-3 py-2 text-right tabular-nums font-semibold">{fmtMoney(Number(d.Amount) * Number(d.Price))}</td>
              <td className="px-3 md:px-5 py-2 text-slate-600 tabular-nums hidden md:table-cell">
                {d.ExpDate ? fmtDate(String(d.ExpDate).slice(0, 10)) : ''}
              </td>
            </tr>
          ))
        )}
      </tbody>
      {details.length > 0 && (
        <tfoot className={tfootCls}>
          <tr>
            <td className="px-3 md:px-5 py-2 font-semibold">{details.length} dòng hàng</td>
            <td />
            <td className="hidden md:table-cell" />
            <td className="px-3 py-2 text-right font-bold tabular-nums">{fmtMoney(details.reduce((t, d) => t + Number(d.Amount) * Number(d.Price), 0))}</td>
            <td className="hidden md:table-cell" />
          </tr>
        </tfoot>
      )}
    </table>
  );
}

export function StatusBadge({ status, title }: { status: Invoice['ApprovalStatus']; title?: string }) {
  if (status === 'approved') return <Badge tone="green" title={title}>Đã duyệt</Badge>;
  if (status === 'rejected') return <Badge tone="red" title={title}>Từ chối</Badge>;
  return <Badge tone="amber" title={title}>Chờ duyệt</Badge>;
}

export const approvedNote = (inv: Invoice) =>
  `${inv.ApprovedBy || 'Kế toán'}${inv.ApprovedAt ? ` · ${new Date(inv.ApprovedAt).toLocaleDateString('vi-VN')}` : ''}`;
