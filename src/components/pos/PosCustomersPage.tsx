'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Customer, CustomerPointsLog, PosOrder } from '@/types';
import { fmtDate, fmtVnd } from '@/lib/utils';
import { useApp } from '@/contexts/AppContext';
import DateInput from '@/components/shared/DateInput';
import {
  Badge,
  Icon,
  Kpi,
  KpiGrid,
  Modal,
  SearchInput,
  Spinner,
  btnIcon,
  btnPrimary,
  btnSecondary,
  fieldCls,
  inputCls,
  labelCls,
  pageCls,
  rowIconBtn,
  rowIconBtnDanger,
  tdCls,
  textareaCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';

export default function PosCustomersPage() {
  const { user, toast } = useApp();

  // Data states
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState({
    totalCustomers: 0,
    vipCount: 0,
    totalPoints: 0,
    birthdayThisMonth: 0,
  });

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRank, setSelectedRank] = useState('all');
  const [filterBirthdayMonth, setFilterBirthdayMonth] = useState(false);

  // Modals
  const [showAddEditModal, setShowAddEditModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [viewingCustomer, setViewingCustomer] = useState<Customer | null>(null);
  const [customerOrders, setCustomerOrders] = useState<PosOrder[]>([]);
  const [customerPointLogs, setCustomerPointLogs] = useState<CustomerPointsLog[]>([]);
  const [detailTab, setDetailTab] = useState<'orders' | 'points'>('orders');
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Adjust points modal
  const [showAdjustPointsModal, setShowAdjustPointsModal] = useState(false);
  const [adjustTargetCustomer, setAdjustTargetCustomer] = useState<Customer | null>(null);
  const [adjustType, setAdjustType] = useState<'add' | 'deduct'>('add');
  const [adjustPoints, setAdjustPoints] = useState<number | ''>('');
  const [adjustReason, setAdjustReason] = useState('');
  const [savingPoints, setSavingPoints] = useState(false);

  // Form states for Add/Edit
  const [formData, setFormData] = useState({
    CustomerCode: '',
    Name: '',
    Phone: '',
    Email: '',
    Address: '',
    Birthday: '',
    Rank: 'regular' as 'regular' | 'member' | 'vip' | 'diamond',
    Points: 0,
    Notes: '',
    IsActive: true,
  });
  const [savingCustomer, setSavingCustomer] = useState(false);

  const currentMonth = new Date().getMonth() + 1;

  // Load customer list
  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.append('search', searchQuery.trim());
      if (selectedRank !== 'all') params.append('rank', selectedRank);
      if (filterBirthdayMonth) params.append('birthdayMonth', String(currentMonth));
      params.append('limit', '300');

      const res = await fetch(`/api/pos/customers?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setCustomers(data.items || []);
        if (data.stats) setStats(data.stats);
      } else {
        toast('Không thể tải danh sách khách hàng', 'error');
      }
    } catch (err: any) {
      console.error('Error loading customers:', err);
      toast('Lỗi kết nối máy chủ', 'error');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, selectedRank, filterBirthdayMonth, currentMonth, toast]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  // Load detail & history
  const handleOpenDetail = async (c: Customer) => {
    setViewingCustomer(c);
    setShowDetailModal(true);
    setLoadingDetail(true);
    try {
      const res = await fetch(`/api/pos/customers/${c.Id}`);
      if (res.ok) {
        const data = await res.json();
        setViewingCustomer(data.customer || c);
        setCustomerOrders(data.orders || []);
        setCustomerPointLogs(data.pointLogs || []);
      }
    } catch (err) {
      console.error('Error loading customer detail:', err);
    } finally {
      setLoadingDetail(false);
    }
  };

  // Open Add modal
  const handleOpenAdd = () => {
    setEditingCustomer(null);
    setFormData({
      CustomerCode: '',
      Name: '',
      Phone: '',
      Email: '',
      Address: '',
      Birthday: '',
      Rank: 'regular',
      Points: 0,
      Notes: '',
      IsActive: true,
    });
    setShowAddEditModal(true);
  };

  // Open Edit modal
  const handleOpenEdit = (c: Customer) => {
    setEditingCustomer(c);
    setFormData({
      CustomerCode: c.CustomerCode || '',
      Name: c.Name || '',
      Phone: c.Phone || '',
      Email: c.Email || '',
      Address: c.Address || '',
      Birthday: c.Birthday ? c.Birthday.split('T')[0] : '',
      Rank: c.Rank || 'regular',
      Points: c.Points || 0,
      Notes: c.Notes || '',
      IsActive: c.IsActive ?? true,
    });
    setShowAddEditModal(true);
  };

  // Save Add/Edit
  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.Name.trim()) {
      toast('Vui lòng nhập họ tên khách hàng', 'error');
      return;
    }
    if (!formData.Phone.trim()) {
      toast('Vui lòng nhập số điện thoại', 'error');
      return;
    }

    setSavingCustomer(true);
    try {
      const url = editingCustomer
        ? `/api/pos/customers/${editingCustomer.Id}`
        : '/api/pos/customers';
      const method = editingCustomer ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          updatedBy: user?.FullName || user?.Username || 'Admin',
          createdBy: user?.FullName || user?.Username || 'Admin',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Có lỗi xảy ra khi lưu khách hàng', 'error');
        return;
      }

      toast(editingCustomer ? 'Đã cập nhật thông tin khách hàng' : 'Đã thêm khách hàng mới', 'success');
      setShowAddEditModal(false);
      loadCustomers();
    } catch (err: any) {
      toast(err.message || 'Lỗi kết nối máy chủ', 'error');
    } finally {
      setSavingCustomer(false);
    }
  };

  // Delete / Deactivate Customer
  const handleDeleteCustomer = async (c: Customer) => {
    if (!window.confirm(`Bạn có chắc chắn muốn xóa khách hàng "${c.Name}" (${c.Phone})?`)) {
      return;
    }

    try {
      const res = await fetch(`/api/pos/customers/${c.Id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Lỗi khi xóa khách hàng', 'error');
        return;
      }
      toast(data.message || 'Đã xóa khách hàng', 'success');
      loadCustomers();
    } catch (err: any) {
      toast(err.message || 'Lỗi máy chủ', 'error');
    }
  };

  // Open adjust points
  const handleOpenAdjustPoints = (c: Customer) => {
    setAdjustTargetCustomer(c);
    setAdjustType('add');
    setAdjustPoints('');
    setAdjustReason('');
    setShowAdjustPointsModal(true);
  };

  // Submit adjust points
  const handleSaveAdjustPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTargetCustomer) return;
    const pts = parseInt(String(adjustPoints), 10);
    if (isNaN(pts) || pts <= 0) {
      toast('Vui lòng nhập số điểm hợp lệ lớn hơn 0', 'error');
      return;
    }
    if (!adjustReason.trim()) {
      toast('Vui lòng nhập lý do điều chỉnh điểm', 'error');
      return;
    }

    const delta = adjustType === 'add' ? pts : -pts;
    if (adjustType === 'deduct' && (adjustTargetCustomer.Points || 0) < pts) {
      if (!window.confirm(`Khách hiện có ${adjustTargetCustomer.Points} điểm, bạn có chắc chắn muốn trừ ${pts} điểm (sẽ về 0)?`)) {
        return;
      }
    }

    setSavingPoints(true);
    try {
      const res = await fetch(`/api/pos/customers/${adjustTargetCustomer.Id}/points`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          delta,
          reason: adjustReason.trim(),
          createdBy: user?.FullName || user?.Username || 'Admin',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Lỗi điều chỉnh điểm', 'error');
        return;
      }

      toast(data.message || 'Đã điều chỉnh điểm thành công', 'success');
      setShowAdjustPointsModal(false);
      loadCustomers();
      if (viewingCustomer && viewingCustomer.Id === adjustTargetCustomer.Id) {
        handleOpenDetail(adjustTargetCustomer);
      }
    } catch (err: any) {
      toast(err.message || 'Lỗi máy chủ', 'error');
    } finally {
      setSavingPoints(false);
    }
  };

  const getRankBadge = (rank: string) => {
    switch (rank) {
      case 'diamond':
        return <Badge tone="amber">Kim cương</Badge>;
      case 'vip':
        return <Badge tone="amber">Khách VIP</Badge>;
      case 'member':
        return <Badge tone="neutral">Thành viên</Badge>;
      default:
        return <Badge tone="neutral">Tiêu chuẩn</Badge>;
    }
  };

  const tabCls = (active: boolean) =>
    `pb-2 border-b-2 text-xs font-medium flex items-center gap-1.5 transition-colors ${
      active ? 'border-[#c8773a] text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'
    }`;

  return (
    <div className={pageCls}>
      {/* Toolbar */}
      <div className={toolbarCls}>
        <div className="flex items-center gap-2">
          <button type="button" onClick={handleOpenAdd} className={btnPrimary}>
            <Icon name="plus" />
            Thêm khách hàng
          </button>
          <button type="button" onClick={loadCustomers} disabled={loading} className={btnIcon} title="Tải lại danh sách">
            <Icon name="refresh" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Tên, số điện thoại, mã khách hàng..."
            className="w-64"
          />
          <select value={selectedRank} onChange={(e) => setSelectedRank(e.target.value)} className={inputCls}>
            <option value="all">Tất cả hạng thẻ</option>
            <option value="regular">Tiêu chuẩn</option>
            <option value="member">Thành viên</option>
            <option value="vip">Khách VIP</option>
            <option value="diamond">Kim cương</option>
          </select>
        </div>
      </div>

      {/* KPI */}
      <KpiGrid cols={4}>
        <Kpi label="Tổng khách hàng" value={stats.totalCustomers} hint="Đang hoạt động" />
        <Kpi label="Khách VIP & Kim cương" value={stats.vipCount} hint="Khách hàng thân thiết" />
        <Kpi label="Tổng điểm tích luỹ" value={stats.totalPoints.toLocaleString('vi-VN')} hint="Điểm thưởng khả dụng" />
        <Kpi
          label={`Sinh nhật tháng ${currentMonth}`}
          value={stats.birthdayThisMonth}
          hint={filterBirthdayMonth ? 'Đang lọc, bấm để bỏ lọc' : 'Bấm để lọc'}
          active={filterBirthdayMonth}
          onClick={() => setFilterBirthdayMonth(!filterBirthdayMonth)}
        />
      </KpiGrid>

      {/* Bảng khách hàng */}
      <div className="flex-1 overflow-auto custom-scrollbar bg-white">
        <table className="w-full min-w-[64rem] text-left text-[13px]">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} text-center w-12`}>#</th>
              <th className={thCls}>Mã KH</th>
              <th className={thCls}>Họ và tên</th>
              <th className={thCls}>Số điện thoại</th>
              <th className={thCls}>Hạng thẻ</th>
              <th className={`${thCls} text-right`}>Điểm tích luỹ</th>
              <th className={`${thCls} text-right`}>Tổng chi tiêu</th>
              <th className={`${thCls} text-center`}>Ngày sinh</th>
              <th className={thCls}>Ghi chú</th>
              <th className={`${thCls} text-center w-32`}>Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={10} className="py-12 text-center">
                  <Spinner label="Đang tải danh sách khách hàng..." />
                </td>
              </tr>
            ) : customers.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-12 text-center text-slate-400">
                  Không tìm thấy khách hàng nào phù hợp với điều kiện tìm kiếm.
                </td>
              </tr>
            ) : (
              customers.map((c, idx) => (
                <tr key={c.Id} className="hover:bg-slate-50" onDoubleClick={() => handleOpenDetail(c)}>
                  <td className={`${tdCls} text-center tabular-nums text-slate-400`}>{idx + 1}</td>
                  <td className={`${tdCls} tabular-nums font-semibold text-slate-800`}>{c.CustomerCode}</td>
                  <td className={tdCls}>
                    <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <span>{c.Name}</span>
                      {!c.IsActive && <Badge tone="red">Ngưng HĐ</Badge>}
                    </div>
                    {c.Address && <span className="text-xs text-slate-400 block truncate max-w-xs">{c.Address}</span>}
                  </td>
                  <td className={`${tdCls} tabular-nums text-slate-800`}>{c.Phone}</td>
                  <td className={tdCls}>{getRankBadge(c.Rank)}</td>
                  <td className={`${tdCls} text-right tabular-nums font-semibold text-[#a35f2c]`}>
                    {c.Points.toLocaleString('vi-VN')}
                  </td>
                  <td className={`${tdCls} text-right tabular-nums text-slate-800`}>{fmtVnd(c.TotalSpent)} đ</td>
                  <td className={`${tdCls} text-center text-slate-600`}>
                    {c.Birthday ? fmtDate(c.Birthday) : <span className="text-slate-300">-</span>}
                  </td>
                  <td className={`${tdCls} text-slate-500 text-xs max-w-xs truncate`}>{c.Notes || '-'}</td>
                  <td className={`${tdCls} text-center`}>
                    <div className="flex items-center justify-center gap-0.5">
                      <button onClick={() => handleOpenDetail(c)} title="Xem lịch sử mua hàng & tích điểm" className={rowIconBtn}>
                        <Icon name="eye" />
                      </button>
                      <button onClick={() => handleOpenAdjustPoints(c)} title="Điều chỉnh cộng / trừ điểm" className={rowIconBtn}>
                        <Icon name="star" />
                      </button>
                      <button onClick={() => handleOpenEdit(c)} title="Chỉnh sửa thông tin" className={rowIconBtn}>
                        <Icon name="edit" />
                      </button>
                      <button onClick={() => handleDeleteCustomer(c)} title="Xoá khách hàng" className={rowIconBtnDanger}>
                        <Icon name="trash" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* ================= MODAL: THÊM / SỬA KHÁCH HÀNG ================= */}
      {showAddEditModal && (
        <Modal
          title={editingCustomer ? 'Sửa thông tin khách hàng' : 'Thêm khách hàng'}
          onClose={() => setShowAddEditModal(false)}
        >
          <form onSubmit={handleSaveCustomer}>
            <div className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Mã khách hàng</label>
                  <input
                    type="text"
                    placeholder="Tự động sinh (KHxxxx)"
                    value={formData.CustomerCode}
                    onChange={(e) => setFormData({ ...formData, CustomerCode: e.target.value })}
                    className={`${fieldCls} tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Hạng thành viên</label>
                  <select
                    value={formData.Rank}
                    onChange={(e) => setFormData({ ...formData, Rank: e.target.value as any })}
                    className={fieldCls}
                  >
                    <option value="regular">Tiêu chuẩn</option>
                    <option value="member">Thành viên</option>
                    <option value="vip">Khách VIP</option>
                    <option value="diamond">Kim cương</option>
                  </select>
                </div>
              </div>

              <div>
                <label className={labelCls}>
                  Họ và tên khách hàng <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: Nguyễn Văn An"
                  value={formData.Name}
                  onChange={(e) => setFormData({ ...formData, Name: e.target.value })}
                  className={`${fieldCls} font-semibold`}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>
                    Số điện thoại <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="0912xxxxxx"
                    value={formData.Phone}
                    onChange={(e) => setFormData({ ...formData, Phone: e.target.value })}
                    className={`${fieldCls} tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Ngày sinh</label>
                  <DateInput
                    value={formData.Birthday}
                    onChange={(e) => setFormData({ ...formData, Birthday: e.target.value })}
                    className={fieldCls}
                  />
                </div>
              </div>

              <div>
                <label className={labelCls}>Email</label>
                <input
                  type="email"
                  placeholder="khachhang@gmail.com"
                  value={formData.Email}
                  onChange={(e) => setFormData({ ...formData, Email: e.target.value })}
                  className={fieldCls}
                />
              </div>

              <div>
                <label className={labelCls}>Địa chỉ giao hàng / nhận bánh</label>
                <input
                  type="text"
                  placeholder="Số nhà, tên đường, phường/xã..."
                  value={formData.Address}
                  onChange={(e) => setFormData({ ...formData, Address: e.target.value })}
                  className={fieldCls}
                />
              </div>

              {!editingCustomer && (
                <div>
                  <label className={labelCls}>Điểm tích luỹ khởi tạo</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={formData.Points || ''}
                    onChange={(e) => setFormData({ ...formData, Points: Number(e.target.value) || 0 })}
                    className={`${fieldCls} tabular-nums`}
                  />
                  <span className="text-xs text-slate-400 mt-0.5 block">Điểm tặng sẵn khi mở thẻ thành viên mới</span>
                </div>
              )}

              <div>
                <label className={labelCls}>Ghi chú (sở thích bánh, lưu ý đặc biệt)</label>
                <textarea
                  rows={2}
                  placeholder="Ví dụ: Thích bánh ít ngọt, khách quen mua sáng..."
                  value={formData.Notes}
                  onChange={(e) => setFormData({ ...formData, Notes: e.target.value })}
                  className={textareaCls}
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.IsActive}
                  onChange={(e) => setFormData({ ...formData, IsActive: e.target.checked })}
                  className="w-4 h-4 rounded accent-[#c8773a]"
                />
                Đang hoạt động (cho phép bán hàng & tích điểm)
              </label>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddEditModal(false)} className={btnSecondary}>
                Huỷ
              </button>
              <button type="submit" disabled={savingCustomer} className={btnPrimary}>
                <Icon name="save" />
                {savingCustomer ? 'Đang lưu...' : 'Lưu'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ================= MODAL: ĐIỀU CHỈNH ĐIỂM THƯỞNG ================= */}
      {showAdjustPointsModal && adjustTargetCustomer && (
        <Modal
          title="Điều chỉnh điểm tích luỹ"
          subtitle={`${adjustTargetCustomer.Name} (${adjustTargetCustomer.Phone})`}
          onClose={() => setShowAdjustPointsModal(false)}
          width="max-w-md"
        >
          <form onSubmit={handleSaveAdjustPoints}>
            <div className="p-5 space-y-3">
              <div className="px-3 py-2 bg-[#fdf6ec] rounded-md border border-[#f0dcc6] flex items-center justify-between">
                <span className="text-xs text-slate-600">Điểm hiện tại</span>
                <span className="font-semibold tabular-nums text-sm text-[#a35f2c]">{adjustTargetCustomer.Points} điểm</span>
              </div>

              <div>
                <label className={labelCls}>Thao tác</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjustType('add')}
                    className={`h-8 text-xs font-medium rounded-md border flex items-center justify-center gap-1.5 transition-colors ${
                      adjustType === 'add'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Icon name="plus" />
                    Cộng điểm thưởng
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustType('deduct')}
                    className={`h-8 text-xs font-medium rounded-md border flex items-center justify-center gap-1.5 transition-colors ${
                      adjustType === 'deduct'
                        ? 'bg-rose-50 text-rose-700 border-rose-300'
                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Icon name="minus" />
                    Trừ điểm (đổi quà)
                  </button>
                </div>
              </div>

              <div>
                <label className={labelCls}>
                  Số điểm <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  placeholder="Ví dụ: 50"
                  value={adjustPoints}
                  onChange={(e) => setAdjustPoints(e.target.value === '' ? '' : Number(e.target.value))}
                  className={`${fieldCls} tabular-nums font-semibold`}
                />
              </div>

              <div>
                <label className={labelCls}>
                  Lý do <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: Quà sinh nhật, đổi voucher, bồi hoàn dịch vụ..."
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className={fieldCls}
                />
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 flex justify-end gap-2">
              <button type="button" onClick={() => setShowAdjustPointsModal(false)} className={btnSecondary}>
                Huỷ
              </button>
              <button type="submit" disabled={savingPoints} className={btnPrimary}>
                {savingPoints ? 'Đang cập nhật...' : 'Xác nhận'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ================= MODAL: XEM CHI TIẾT & LỊCH SỬ KHÁCH HÀNG ================= */}
      {showDetailModal && viewingCustomer && (
        <Modal
          title={
            <span className="flex items-center gap-2">
              {viewingCustomer.Name}
              {getRankBadge(viewingCustomer.Rank)}
            </span>
          }
          subtitle={`Mã: ${viewingCustomer.CustomerCode} · SĐT: ${viewingCustomer.Phone}`}
          onClose={() => setShowDetailModal(false)}
          width="max-w-2xl"
          footer={
            <button type="button" onClick={() => setShowDetailModal(false)} className={btnSecondary}>
              Đóng
            </button>
          }
        >
          <KpiGrid cols={3}>
            <Kpi label="Điểm hiện tại" value={viewingCustomer.Points.toLocaleString('vi-VN')} tone="text-[#a35f2c]" />
            <Kpi label="Tổng chi tiêu" value={`${fmtVnd(viewingCustomer.TotalSpent)} đ`} />
            <Kpi label="Ngày sinh" value={viewingCustomer.Birthday ? fmtDate(viewingCustomer.Birthday) : 'Chưa có'} />
          </KpiGrid>

          {/* Tabs */}
          <div className="flex border-b border-slate-200 px-5 pt-3 gap-5">
            <button onClick={() => setDetailTab('orders')} className={tabCls(detailTab === 'orders')}>
              Lịch sử đơn hàng POS
              <Badge>{customerOrders.length}</Badge>
            </button>
            <button onClick={() => setDetailTab('points')} className={tabCls(detailTab === 'points')}>
              Biến động tích & đổi điểm
              <Badge>{customerPointLogs.length}</Badge>
            </button>
          </div>

          <div className="p-5">
            {loadingDetail ? (
              <div className="py-12 text-center text-xs">
                <Spinner label="Đang tải lịch sử..." />
              </div>
            ) : detailTab === 'orders' ? (
              customerOrders.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-xs">Khách hàng chưa có đơn hàng POS nào.</div>
              ) : (
                <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
                  {customerOrders.map((ord) => (
                    <div key={ord.Id} className="px-3 py-2 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold tabular-nums text-slate-900">#{ord.OrderCode}</span>
                          <Badge>{ord.OrderType === 'dine_in' ? `Tại bàn: ${ord.TableName || 'Bàn'}` : 'Mang về'}</Badge>
                          <span className="text-xs text-slate-400">{new Date(ord.CreatedAt).toLocaleString('vi-VN')}</span>
                        </div>
                        {ord.Note && (
                          <p className="text-xs text-slate-500 mt-1 whitespace-pre-wrap">Ghi chú: {ord.Note}</p>
                        )}
                      </div>
                      <div className="text-right whitespace-nowrap">
                        <span className="font-semibold text-slate-900 block tabular-nums">{fmtVnd(ord.FinalAmount)} đ</span>
                        {Number(ord.PointsEarned) > 0 && (
                          <span className="text-xs text-emerald-600 block">+{ord.PointsEarned} điểm</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : customerPointLogs.length === 0 ? (
              <div className="py-8 text-center text-slate-400 text-xs">Chưa có lịch sử biến động điểm.</div>
            ) : (
              <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
                {customerPointLogs.map((log) => (
                  <div key={log.Id} className="px-3 py-2 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800">{log.Reason}</div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {new Date(log.CreatedAt).toLocaleString('vi-VN')}
                        {log.CreatedBy && ` · ${log.CreatedBy}`}
                      </div>
                    </div>
                    <div className="text-right whitespace-nowrap">
                      <span
                        className={`font-semibold tabular-nums block ${log.PointDelta > 0 ? 'text-emerald-600' : 'text-rose-600'}`}
                      >
                        {log.PointDelta > 0 ? `+${log.PointDelta}` : log.PointDelta} điểm
                      </span>
                      <span className="text-xs text-slate-400 tabular-nums">Số dư: {log.CurrentPoints}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
