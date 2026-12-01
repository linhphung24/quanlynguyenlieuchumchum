'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { AuditLogItem } from '@/types';

export default function AuditLogPage() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(100);

  const loadLogs = useCallback(async () => {
    try {
      const res = await fetch(`/api/audit-logs?limit=${limit}`);
      const data = await res.json();
      if (data.logs) {
        setLogs(data.logs);
      }
    } catch (err) {
      console.error(err);
    }
  }, [limit]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const filteredLogs = useMemo(() => {
    if (!search.trim()) return logs;
    const q = search.toLowerCase();
    return logs.filter(
      (l) =>
        l.Action.toLowerCase().includes(q) ||
        l.Entity.toLowerCase().includes(q) ||
        l.UserName.toLowerCase().includes(q) ||
        l.Detail.toLowerCase().includes(q) ||
        l.EntityId.toLowerCase().includes(q)
    );
  }, [logs, search]);

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-slate-50 text-slate-800 overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo thao tác, người dùng, chi tiết..."
            className="bg-white border border-slate-300 rounded-md px-2.5 h-8 text-xs text-slate-800 placeholder-slate-400 w-72 focus:outline-none focus:border-[#c8773a]"
          />

          <select
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            className="bg-white border border-slate-300 rounded-md px-2.5 h-8 text-xs text-slate-800 focus:outline-none focus:border-[#c8773a]"
          >
            <option value={50}>50 dòng gần nhất</option>
            <option value={100}>100 dòng gần nhất</option>
            <option value={200}>200 dòng gần nhất</option>
            <option value={500}>500 dòng gần nhất</option>
          </select>

          <button
            onClick={loadLogs}
            className="h-8 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
          >
            <span>Nạp lại</span>
          </button>
        </div>

        <div className="text-xs text-slate-500">
          Hiển thị: <strong className="text-slate-800">{filteredLogs.length}</strong> sự kiện
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-y-auto custom-scrollbar bg-white">
        <div>
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-50 text-slate-500 border-b border-slate-200 z-10 text-[11px] uppercase tracking-wide">
              <tr>
                <th className="px-3 py-2 font-medium w-12 text-center">#</th>
                <th className="px-3 py-2 font-medium w-40">Thời gian</th>
                <th className="px-3 py-2 font-medium w-32">Người thực hiện</th>
                <th className="px-3 py-2 font-medium w-28 text-center">Hành động</th>
                <th className="px-3 py-2 font-medium w-28">Đối tượng</th>
                <th className="px-3 py-2 font-medium w-24">ID</th>
                <th className="px-3 py-2 font-medium">Chi tiết thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400 italic">
                    Không có nhật ký hoạt động nào phù hợp.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((l, idx) => {
                  const actionColor =
                    l.Action.includes('DELETE') || l.Action.includes('REJECT')
                      ? 'bg-rose-100 text-rose-800 border-rose-200'
                      : l.Action.includes('CREATE') || l.Action.includes('APPROVE')
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                      : l.Action.includes('UPDATE')
                      ? 'bg-slate-100 text-slate-900 border-slate-200'
                      : 'bg-[#f7e9d7] text-[#a35f2c] border-[#e8c9a8]';

                  return (
                    <tr key={l.Id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-3 py-2 text-center text-slate-400">{idx + 1}</td>
                      <td className="px-3 py-2 font-mono text-slate-500">
                        {l.CreatedAt ? new Date(l.CreatedAt).toLocaleString('vi-VN') : '—'}
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-800">{l.UserName || l.UserId || 'System'}</td>
                      <td className="px-3 py-2 text-center">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${actionColor}`}
                        >
                          {l.Action}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-[#a35f2c] font-medium">{l.Entity}</td>
                      <td className="px-3 py-2 font-mono text-slate-500">{l.EntityId}</td>
                      <td className="px-3 py-2 text-slate-600">{l.Detail}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Footer */}
      <div className="h-10 bg-white border-t border-slate-200 px-6 flex items-center justify-between text-xs text-slate-500">
        <span>Audit Trail ghi lại toàn bộ hoạt động của tất cả người dùng và giao dịch kho</span>
      </div>
    </div>
  );
}
