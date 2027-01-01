'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { foldText } from '@/lib/searchText';
import { PosFloor, PosTable } from '@/types';
import { useApp } from '@/contexts/AppContext';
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
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';

export default function PosTableSettingsPage() {
  const { toast, user, hasPermission, setActivePage } = useApp();

  const isSalesStaff = user?.Role === 'staff' || user?.Role === 'banhang';
  const canCreate = !isSalesStaff && (user?.Role === 'admin' || hasPermission('Menu_POSTableSettings', 'create'));
  const canEdit = !isSalesStaff && (user?.Role === 'admin' || hasPermission('Menu_POSTableSettings', 'edit'));
  const canDelete = !isSalesStaff && (user?.Role === 'admin' || hasPermission('Menu_POSTableSettings', 'delete'));

  // Data state
  const [floors, setFloors] = useState<PosFloor[]>([]);
  const [tables, setTables] = useState<PosTable[]>([]);
  const [loading, setLoading] = useState(true);

  // Active view tab: 'tables' or 'floors' (persisted across F5)
  const [mainTab, setMainTabState] = useState<'tables' | 'floors'>(() => {
    if (typeof window !== 'undefined') {
      try {
        const urlSubtab = new URLSearchParams(window.location.search).get('subtab');
        if (urlSubtab === 'floors' || urlSubtab === 'tables') return urlSubtab;
        const saved = localStorage.getItem('chumchum_pos_table_settings_subtab');
        if (saved === 'floors' || saved === 'tables') return saved;
      } catch {}
    }
    return 'tables';
  });

  const setMainTab = useCallback((tab: 'tables' | 'floors') => {
    setMainTabState(tab);
    try {
      localStorage.setItem('chumchum_pos_table_settings_subtab', tab);
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('subtab', tab);
        window.history.replaceState(null, '', url.toString());
      }
    } catch {}
  }, []);

  // Filter & Search
  const [selectedFloorFilter, setSelectedFloorFilter] = useState<number | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');

  // Modal Table State
  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [editingTable, setEditingTable] = useState<PosTable | null>(null);
  const [tableFormFloorId, setTableFormFloorId] = useState<number>(1);
  const [tableFormCode, setTableFormCode] = useState('');
  const [tableFormName, setTableFormName] = useState('');
  const [tableFormCapacity, setTableFormCapacity] = useState<number>(4);
  const [tableFormSortOrder, setTableFormSortOrder] = useState<number>(1);
  const [tableFormIsActive, setTableFormIsActive] = useState(true);

  // Modal Floor State
  const [floorModalOpen, setFloorModalOpen] = useState(false);
  const [editingFloor, setEditingFloor] = useState<PosFloor | null>(null);
  const [floorFormName, setFloorFormName] = useState('');
  const [floorFormSortOrder, setFloorFormSortOrder] = useState<number>(1);
  const [floorFormIsActive, setFloorFormIsActive] = useState(true);

  // Modal Batch Create Tables State
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchFloorId, setBatchFloorId] = useState<number>(1);
  const [batchNamePrefix, setBatchNamePrefix] = useState('Bàn ');
  const [batchCodePrefix, setBatchCodePrefix] = useState('B');
  const [batchStartNum, setBatchStartNum] = useState<number>(1);
  const [batchCount, setBatchCount] = useState<number>(5);
  const [batchCapacity, setBatchCapacity] = useState<number>(4);

  // Saving state
  const [saving, setSaving] = useState(false);

  // Load Floors and Tables from API
  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/pos/tables?manage=1');
      if (res.ok) {
        const data = await res.json();
        setFloors(data.floors || []);
        setTables(data.tables || []);
        if (data.floors && data.floors.length > 0 && !tableFormFloorId) {
          setTableFormFloorId(data.floors[0].Id);
          setBatchFloorId(data.floors[0].Id);
        }
      } else {
        toast('Không thể tải danh sách tầng và bàn', 'error');
      }
    } catch (err) {
      console.error('Failed to load table settings data:', err);
      toast('Lỗi kết nối máy chủ', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast, tableFormFloorId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Statistics
  const stats = useMemo(() => {
    const totalFloors = floors.length;
    const activeFloors = floors.filter((f) => f.IsActive).length;
    const totalTables = tables.length;
    const activeTables = tables.filter((t) => t.IsActive).length;
    const totalCapacity = tables.reduce((acc, t) => acc + (t.IsActive ? t.Capacity : 0), 0);
    const occupiedTables = tables.filter((t) => t.Status === 'occupied' || t.Status === 'billing').length;

    return {
      totalFloors,
      activeFloors,
      totalTables,
      activeTables,
      totalCapacity,
      occupiedTables,
    };
  }, [floors, tables]);

  // Filtered Tables
  const filteredTables = useMemo(() => {
    return tables.filter((t) => {
      // Floor filter
      if (selectedFloorFilter !== 'all' && t.FloorId !== selectedFloorFilter) {
        return false;
      }
      // Status filter
      if (statusFilter === 'active' && !t.IsActive) return false;
      if (statusFilter === 'inactive' && t.IsActive) return false;

      // Search term
      if (searchTerm.trim()) {
        const q = foldText(searchTerm.trim());
        const matchName = foldText(t.Name).includes(q);
        const matchCode = foldText(t.Code).includes(q);
        const matchFloor = foldText(t.FloorName).includes(q);
        if (!matchName && !matchCode && !matchFloor) return false;
      }

      return true;
    });
  }, [tables, selectedFloorFilter, statusFilter, searchTerm]);

  // -----------------------------------------------------------------
  // TABLE MODAL ACTIONS
  // -----------------------------------------------------------------

  const handleOpenAddTable = (floorIdDefault?: number) => {
    if (!canCreate) {
      toast('Bạn không có quyền thêm bàn mới', 'error');
      return;
    }
    const targetFloorId = floorIdDefault || (selectedFloorFilter !== 'all' ? selectedFloorFilter : floors[0]?.Id || 1);
    const floorTables = tables.filter((t) => t.FloorId === targetFloorId);
    const nextSort = floorTables.length > 0 ? Math.max(...floorTables.map((t) => t.SortOrder)) + 1 : 1;
    const nextNum = floorTables.length + 1;
    const padded = nextNum < 10 ? `0${nextNum}` : `${nextNum}`;

    setEditingTable(null);
    setTableFormFloorId(targetFloorId);
    setTableFormCode(`B${targetFloorId}.${padded}`);
    setTableFormName(`Bàn ${padded}`);
    setTableFormCapacity(4);
    setTableFormSortOrder(nextSort);
    setTableFormIsActive(true);
    setTableModalOpen(true);
  };

  const handleOpenEditTable = (t: PosTable) => {
    if (!canEdit) {
      toast('Bạn không có quyền chỉnh sửa bàn', 'error');
      return;
    }
    setEditingTable(t);
    setTableFormFloorId(t.FloorId);
    setTableFormCode(t.Code);
    setTableFormName(t.Name);
    setTableFormCapacity(t.Capacity || 4);
    setTableFormSortOrder(t.SortOrder || 1);
    setTableFormIsActive(Boolean(t.IsActive));
    setTableModalOpen(true);
  };

  const handleSaveTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tableFormName.trim()) {
      toast('Vui lòng nhập tên bàn', 'error');
      return;
    }
    if (!tableFormFloorId) {
      toast('Vui lòng chọn tầng/khu vực', 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        Id: editingTable?.Id || 0,
        FloorId: tableFormFloorId,
        Code: tableFormCode.trim().toUpperCase(),
        Name: tableFormName.trim(),
        Capacity: Number(tableFormCapacity) || 4,
        SortOrder: Number(tableFormSortOrder) || 1,
        IsActive: tableFormIsActive,
      };

      const res = await fetch('/api/pos/tables', {
        method: editingTable ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user': encodeURIComponent(user?.FullName || user?.Username || 'admin'),
          'x-user-role': encodeURIComponent(user?.Role || 'admin'),
        },
        body: JSON.stringify({
          action: editingTable ? undefined : 'create',
          table: payload,
          currentUser: user?.Username || 'admin',
        }),
      });

      const data = await res.json();
      if (res.ok) {
        toast(editingTable ? 'Cập nhật bàn thành công!' : 'Thêm bàn mới thành công!', 'success');
        setTableModalOpen(false);
        loadData();
      } else {
        toast(data.error || 'Lỗi khi lưu bàn', 'error');
      }
    } catch {
      toast('Lỗi kết nối máy chủ', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleTableActive = async (t: PosTable) => {
    if (!canEdit) {
      toast('Bạn không có quyền thay đổi trạng thái bàn', 'error');
      return;
    }

    try {
      const nextStatus = !t.IsActive;
      const res = await fetch('/api/pos/tables', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user': encodeURIComponent(user?.FullName || user?.Username || 'admin'),
          'x-user-role': encodeURIComponent(user?.Role || 'admin'),
        },
        body: JSON.stringify({
          id: t.Id,
          toggleActive: true,
          isActive: nextStatus,
          currentUser: user?.Username || 'admin',
        }),
      });

      if (res.ok) {
        setTables((prev) =>
          prev.map((item) => (item.Id === t.Id ? { ...item, IsActive: nextStatus } : item))
        );
        toast(`Đã ${nextStatus ? 'kích hoạt' : 'tắt'} bàn ${t.Name}`, 'success');
      } else {
        const data = await res.json();
        toast(data.error || 'Lỗi cập nhật trạng thái bàn', 'error');
      }
    } catch {
      toast('Lỗi máy chủ', 'error');
    }
  };

  const handleDeleteTable = async (t: PosTable) => {
    if (!canDelete) {
      toast('Bạn không có quyền xóa bàn', 'error');
      return;
    }

    if (t.Status === 'occupied' || t.Status === 'billing') {
      toast('Bàn đang có khách hoặc đơn hàng chưa thanh toán, không thể xóa!', 'error');
      return;
    }

    if (!confirm(`Bạn có chắc chắn muốn xóa bàn "${t.Name}" (${t.Code})?\n(Lưu ý: Nếu bàn đã có lịch sử hóa đơn, hệ thống sẽ chuyển sang Ngừng hoạt động để bảo lưu báo cáo)`)) {
      return;
    }

    try {
      const res = await fetch(`/api/pos/tables?id=${t.Id}`, {
        method: 'DELETE',
        headers: {
          'x-user': encodeURIComponent(user?.FullName || user?.Username || 'admin'),
          'x-user-role': encodeURIComponent(user?.Role || 'admin'),
        },
      });

      const data = await res.json();
      if (res.ok) {
        toast(data.message || 'Xóa bàn thành công', 'success');
        loadData();
      } else {
        toast(data.error || 'Lỗi khi xóa bàn', 'error');
      }
    } catch {
      toast('Lỗi máy chủ khi xóa bàn', 'error');
    }
  };

  // -----------------------------------------------------------------
  // FLOOR MODAL ACTIONS
  // -----------------------------------------------------------------

  const handleOpenAddFloor = () => {
    if (!canCreate) {
      toast('Bạn không có quyền thêm tầng mới', 'error');
      return;
    }
    const nextSort = floors.length > 0 ? Math.max(...floors.map((f) => f.SortOrder)) + 1 : 1;
    setEditingFloor(null);
    setFloorFormName(`Tầng ${floors.length + 1}`);
    setFloorFormSortOrder(nextSort);
    setFloorFormIsActive(true);
    setFloorModalOpen(true);
  };

  const handleOpenEditFloor = (f: PosFloor) => {
    if (!canEdit) {
      toast('Bạn không có quyền chỉnh sửa tầng', 'error');
      return;
    }
    setEditingFloor(f);
    setFloorFormName(f.Name);
    setFloorFormSortOrder(f.SortOrder || 1);
    setFloorFormIsActive(Boolean(f.IsActive));
    setFloorModalOpen(true);
  };

  const handleSaveFloor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!floorFormName.trim()) {
      toast('Vui lòng nhập tên tầng/khu vực', 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        Id: editingFloor?.Id || 0,
        Name: floorFormName.trim(),
        SortOrder: Number(floorFormSortOrder) || 1,
        IsActive: floorFormIsActive,
      };

      const res = await fetch('/api/pos/floors', {
        method: editingFloor ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user': encodeURIComponent(user?.FullName || user?.Username || 'admin'),
          'x-user-role': encodeURIComponent(user?.Role || 'admin'),
        },
        body: JSON.stringify({
          floor: payload,
          currentUser: user?.Username || 'admin',
        }),
      });

      const data = await res.json();
      if (res.ok) {
        toast(editingFloor ? 'Cập nhật tầng thành công!' : 'Thêm tầng mới thành công!', 'success');
        setFloorModalOpen(false);
        loadData();
      } else {
        toast(data.error || 'Lỗi khi lưu tầng', 'error');
      }
    } catch {
      toast('Lỗi kết nối máy chủ', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFloorActive = async (f: PosFloor) => {
    if (!canEdit) {
      toast('Bạn không có quyền thay đổi trạng thái tầng', 'error');
      return;
    }

    try {
      const nextStatus = !f.IsActive;
      const res = await fetch('/api/pos/floors', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user': encodeURIComponent(user?.FullName || user?.Username || 'admin'),
          'x-user-role': encodeURIComponent(user?.Role || 'admin'),
        },
        body: JSON.stringify({
          id: f.Id,
          toggleActive: true,
          isActive: nextStatus,
          currentUser: user?.Username || 'admin',
        }),
      });

      if (res.ok) {
        setFloors((prev) =>
          prev.map((item) => (item.Id === f.Id ? { ...item, IsActive: nextStatus } : item))
        );
        toast(`Đã ${nextStatus ? 'kích hoạt' : 'tắt'} tầng ${f.Name}`, 'success');
      } else {
        const data = await res.json();
        toast(data.error || 'Lỗi cập nhật trạng thái tầng', 'error');
      }
    } catch {
      toast('Lỗi máy chủ', 'error');
    }
  };

  const handleDeleteFloor = async (f: PosFloor) => {
    if (!canDelete) {
      toast('Bạn không có quyền xóa tầng', 'error');
      return;
    }

    if (!confirm(`Bạn có chắc chắn muốn xóa tầng "${f.Name}" và các bàn trực thuộc?\n(Lưu ý: Nếu có bàn có lịch sử đơn hàng, hệ thống sẽ chuyển sang Ngừng hoạt động để bảo lưu dữ liệu)`)) {
      return;
    }

    try {
      const res = await fetch(`/api/pos/floors?id=${f.Id}`, {
        method: 'DELETE',
        headers: {
          'x-user': encodeURIComponent(user?.FullName || user?.Username || 'admin'),
          'x-user-role': encodeURIComponent(user?.Role || 'admin'),
        },
      });

      const data = await res.json();
      if (res.ok) {
        toast(data.message || 'Xóa tầng thành công', 'success');
        loadData();
      } else {
        toast(data.error || 'Lỗi khi xóa tầng', 'error');
      }
    } catch {
      toast('Lỗi máy chủ khi xóa tầng', 'error');
    }
  };

  // -----------------------------------------------------------------
  // BATCH CREATE TABLES ACTIONS
  // -----------------------------------------------------------------

  const handleOpenBatchModal = () => {
    if (!canCreate) {
      toast('Bạn không có quyền tạo bàn hàng loạt', 'error');
      return;
    }
    const targetFloorId = selectedFloorFilter !== 'all' ? selectedFloorFilter : floors[0]?.Id || 1;
    const floorTables = tables.filter((t) => t.FloorId === targetFloorId);
    setBatchFloorId(targetFloorId);
    setBatchNamePrefix('Bàn ');
    setBatchCodePrefix(`B${targetFloorId}.`);
    setBatchStartNum(floorTables.length + 1);
    setBatchCount(5);
    setBatchCapacity(4);
    setBatchModalOpen(true);
  };

  const handleBatchCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (batchCount <= 0 || batchCount > 50) {
      toast('Số lượng bàn tạo từ 1 đến 50 bàn', 'error');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/pos/tables', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user': encodeURIComponent(user?.FullName || user?.Username || 'admin'),
          'x-user-role': encodeURIComponent(user?.Role || 'admin'),
        },
        body: JSON.stringify({
          action: 'batch_create',
          params: {
            floorId: batchFloorId,
            namePrefix: batchNamePrefix.trim(),
            codePrefix: batchCodePrefix.trim(),
            startNum: Number(batchStartNum) || 1,
            count: Number(batchCount) || 5,
            capacity: Number(batchCapacity) || 4,
          },
          currentUser: user?.Username || 'admin',
        }),
      });

      const data = await res.json();
      if (res.ok) {
        toast(`Đã tạo thành công ${data.createdCount || batchCount} bàn mới!`, 'success');
        setBatchModalOpen(false);
        loadData();
      } else {
        toast(data.error || 'Lỗi khi tạo bàn hàng loạt', 'error');
      }
    } catch {
      toast('Lỗi kết nối máy chủ', 'error');
    } finally {
      setSaving(false);
    }
  };

  const tabCls = (active: boolean) =>
    `py-2.5 text-[13px] font-semibold whitespace-nowrap border-b-2 flex items-center gap-1.5 transition-colors ${
      active ? 'border-[#1a0f07] text-[#1a0f07]' : 'border-transparent text-slate-500 hover:text-slate-800'
    }`;
  const chipCls = (active: boolean) =>
    `h-9 px-3 rounded-lg text-[13px] font-semibold whitespace-nowrap flex items-center gap-1.5 border transition-colors ${
      active ? 'bg-[#1a0f07] border-[#1a0f07] text-white' : 'bg-white border-[#d6c7b6] text-[#1a0f07] hover:bg-[#f7f2ec]'
    }`;
  const Switch = ({ on, onClick, title }: { on: boolean; onClick: () => void; title: string }) => (
    <button
      type="button"
      onClick={onClick}
      disabled={!canEdit}
      title={title}
      className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors ${
        on ? 'bg-[#1a0f07]' : 'bg-slate-300'
      } ${!canEdit ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <span
        className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
          on ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  );

  return (
    <div className={pageCls}>
      {/* Toolbar */}
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <>
              <button type="button" onClick={() => handleOpenAddTable()} className={btnPrimary}>
                <Icon name="plus" />
                Thêm bàn
              </button>
              <button type="button" onClick={handleOpenAddFloor} className={btnSecondary}>
                <Icon name="layers" />
                Thêm tầng
              </button>
              <button type="button" onClick={handleOpenBatchModal} className={btnSecondary} title="Tạo nhanh nhiều bàn cùng lúc">
                <Icon name="grid" />
                Tạo hàng loạt
              </button>
            </>
          )}
          <button type="button" onClick={loadData} title="Tải lại dữ liệu" className={btnIcon}>
            <Icon name="refresh" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => setActivePage('pos-tables')}
          className={btnSecondary}
          title="Trở lại màn hình sơ đồ bàn bán hàng"
        >
          <Icon name="store" />
          Màn hình bán hàng
        </button>
      </div>

      {/* KPI */}
      <KpiGrid cols={4}>
        <Kpi label="Khu vực / tầng" value={stats.totalFloors} />
        <Kpi label="Tổng số bàn" value={stats.totalTables} hint={`${stats.activeTables} đang hoạt động`} />
        <Kpi label="Tổng sức chứa" value={`${stats.totalCapacity} chỗ`} />
        <Kpi label="Đang có khách" value={`${stats.occupiedTables} bàn`} />
      </KpiGrid>

      {/* Tabs */}
      <div className="shrink-0 px-4 md:px-5 bg-white border-b border-[#ddd0c1] flex items-center justify-between gap-3 overflow-x-auto">
        <div className="flex items-center gap-5">
          <button type="button" onClick={() => setMainTab('tables')} className={tabCls(mainTab === 'tables')}>
            Bàn phục vụ <Badge>{tables.length}</Badge>
          </button>
          <button type="button" onClick={() => setMainTab('floors')} className={tabCls(mainTab === 'floors')}>
            Tầng / khu vực <Badge>{floors.length}</Badge>
          </button>
        </div>

        {mainTab === 'tables' && (
          <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`h-7 px-2 rounded flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${
                viewMode === 'table' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Xem dạng bảng"
            >
              <Icon name="list" />
              Bảng
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`h-7 px-2 rounded flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${
                viewMode === 'grid' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Xem dạng thẻ bàn"
            >
              <Icon name="grid" />
              Thẻ bàn
            </button>
          </div>
        )}
      </div>

      {/* TAB BÀN */}
      {mainTab === 'tables' && (
        <div className="flex-none md:flex-1 flex flex-col md:min-h-0">
          <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button type="button" onClick={() => setSelectedFloorFilter('all')} className={chipCls(selectedFloorFilter === 'all')}>
                Tất cả khu vực <span className="text-xs opacity-70">({tables.length})</span>
              </button>
              {floors.map((floor) => {
                const count = tables.filter((t) => t.FloorId === floor.Id).length;
                return (
                  <button
                    key={floor.Id}
                    type="button"
                    onClick={() => setSelectedFloorFilter(floor.Id)}
                    className={chipCls(selectedFloorFilter === floor.Id)}
                  >
                    {floor.Name} <span className="text-xs opacity-70">({count})</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <SearchInput value={searchTerm} onChange={setSearchTerm} placeholder="Tìm mã hoặc tên bàn..." className="w-52" />
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className={inputCls}>
                <option value="all">Tất cả trạng thái</option>
                <option value="active">Đang hoạt động</option>
                <option value="inactive">Ngừng phục vụ</option>
              </select>
            </div>
          </div>

          <div className={`flex-1 overflow-auto ${viewMode === 'grid' ? 'p-4' : 'bg-white'}`}>
            {loading ? (
              <div className="flex items-center justify-center h-48 text-xs">
                <Spinner label="Đang tải danh sách bàn..." />
              </div>
            ) : filteredTables.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-64 text-center p-8">
                <p className="font-semibold text-slate-600 text-sm">Chưa có bàn nào phù hợp</p>
                <p className="text-xs text-slate-400 mt-1">Thêm bàn mới hoặc điều chỉnh bộ lọc</p>
                {canCreate && (
                  <button type="button" onClick={() => handleOpenAddTable()} className={`${btnPrimary} mt-4`}>
                    <Icon name="plus" />
                    Thêm bàn
                  </button>
                )}
              </div>
            ) : viewMode === 'table' ? (
              <table className="w-full min-w-[58rem] text-left text-[13px]">
                <thead className={theadCls}>
                  <tr>
                    <th className={`${thCls} w-12 text-center`}>STT</th>
                    <th className={`${thCls} w-28`}>Mã bàn</th>
                    <th className={thCls}>Tên bàn</th>
                    <th className={thCls}>Khu vực / tầng</th>
                    <th className={`${thCls} text-center w-24`}>Sức chứa</th>
                    <th className={`${thCls} text-center w-20`}>Thứ tự</th>
                    <th className={`${thCls} text-center w-32`}>Trạng thái bán</th>
                    <th className={`${thCls} text-center w-24`}>Kích hoạt</th>
                    <th className={`${thCls} text-right w-24`}></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTables.map((t, idx) => (
                    <tr
                      key={t.Id}
                      className={`hover:bg-slate-50 ${!t.IsActive ? 'text-slate-400' : ''}`}
                      onDoubleClick={() => canEdit && handleOpenEditTable(t)}
                    >
                      <td className={`${tdCls} text-center text-slate-400 tabular-nums text-xs`}>{idx + 1}</td>
                      <td className={`${tdCls} tabular-nums font-semibold text-slate-700`}>{t.Code}</td>
                      <td className={`${tdCls} font-medium text-slate-900`}>
                        <div className="flex items-center gap-2">
                          <span>{t.Name}</span>
                          {t.Status === 'occupied' && <Badge tone="amber">Có khách #{t.CurrentOrder?.OrderCode}</Badge>}
                        </div>
                      </td>
                      <td className={`${tdCls} text-slate-600`}>{t.FloorName}</td>
                      <td className={`${tdCls} text-center text-slate-700`}>{t.Capacity} ghế</td>
                      <td className={`${tdCls} text-center tabular-nums text-slate-500`}>{t.SortOrder}</td>
                      <td className={`${tdCls} text-center`}>
                        {t.Status === 'available' ? <Badge>Bàn trống</Badge> : <Badge tone="amber">Đang phục vụ</Badge>}
                      </td>
                      <td className={`${tdCls} text-center`}>
                        <Switch
                          on={t.IsActive}
                          onClick={() => handleToggleTableActive(t)}
                          title={t.IsActive ? 'Bấm để tạm dừng bàn' : 'Bấm để kích hoạt bàn'}
                        />
                      </td>
                      <td className={`${tdCls} text-right`}>
                        <div className="flex items-center justify-end gap-0.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEditTable(t)}
                            disabled={!canEdit}
                            className={`${rowIconBtn} disabled:opacity-40`}
                            title="Sửa thông tin bàn"
                          >
                            <Icon name="edit" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTable(t)}
                            disabled={!canDelete}
                            className={`${rowIconBtnDanger} disabled:opacity-40`}
                            title="Xoá bàn"
                          >
                            <Icon name="trash" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                {filteredTables.map((t) => (
                  <div
                    key={t.Id}
                    className={`bg-white rounded-lg border p-3 flex flex-col justify-between ${
                      !t.IsActive
                        ? 'border-slate-200 opacity-60'
                        : t.Status === 'occupied'
                        ? 'border-[#e0b48c] shadow-[inset_3px_0_0_#c8773a]'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="tabular-nums text-xs font-semibold text-slate-600">{t.Code}</span>
                        {t.Status === 'occupied' ? <Badge tone="amber">Có khách</Badge> : <Badge>Trống</Badge>}
                      </div>
                      <h3 className="font-semibold text-slate-900 text-sm">{t.Name}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">{t.FloorName}</p>
                      <div className="mt-2 flex items-center justify-between text-xs text-slate-600">
                        <span>{t.Capacity} chỗ</span>
                        <span className="text-xs text-slate-400 tabular-nums">STT: {t.SortOrder}</span>
                      </div>
                    </div>

                    <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between">
                      <Switch
                        on={t.IsActive}
                        onClick={() => handleToggleTableActive(t)}
                        title={t.IsActive ? 'Đang hoạt động, bấm để tạm tắt' : 'Đang tắt, bấm để bật'}
                      />
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEditTable(t)}
                          disabled={!canEdit}
                          className={`${rowIconBtn} disabled:opacity-40`}
                          title="Sửa bàn"
                        >
                          <Icon name="edit" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTable(t)}
                          disabled={!canDelete}
                          className={`${rowIconBtnDanger} disabled:opacity-40`}
                          title="Xoá bàn"
                        >
                          <Icon name="trash" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB TẦNG */}
      {mainTab === 'floors' && (
        <div className="flex-1 overflow-auto bg-white">
          <table className="w-full min-w-[40rem] text-left text-[13px]">
            <thead className={theadCls}>
              <tr>
                <th className={`${thCls} w-12 text-center`}>STT</th>
                <th className={thCls}>Tên tầng / khu vực</th>
                <th className={`${thCls} text-center w-24`}>Thứ tự</th>
                <th className={`${thCls} text-center w-32`}>Số bàn</th>
                <th className={`${thCls} text-center w-24`}>Kích hoạt</th>
                <th className={`${thCls} text-right w-24`}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {floors.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Chưa có tầng / khu vực nào
                  </td>
                </tr>
              ) : (
                floors.map((f, idx) => {
                  const tableCount = tables.filter((t) => t.FloorId === f.Id).length;
                  return (
                    <tr
                      key={f.Id}
                      className={`hover:bg-slate-50 ${!f.IsActive ? 'text-slate-400' : ''}`}
                      onDoubleClick={() => canEdit && handleOpenEditFloor(f)}
                    >
                      <td className={`${tdCls} text-center tabular-nums text-slate-400 text-xs`}>{idx + 1}</td>
                      <td className={`${tdCls} font-medium text-slate-900`}>{f.Name}</td>
                      <td className={`${tdCls} text-center tabular-nums text-slate-600`}>{f.SortOrder}</td>
                      <td className={`${tdCls} text-center`}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFloorFilter(f.Id);
                            setMainTab('tables');
                          }}
                          className="text-[#a35f2c] hover:underline"
                          title="Xem các bàn thuộc tầng này"
                        >
                          {tableCount} bàn
                        </button>
                      </td>
                      <td className={`${tdCls} text-center`}>
                        <Switch
                          on={f.IsActive}
                          onClick={() => handleToggleFloorActive(f)}
                          title={f.IsActive ? 'Bấm để tạm tắt tầng' : 'Bấm để bật lại tầng'}
                        />
                      </td>
                      <td className={`${tdCls} text-right`}>
                        <div className="flex items-center justify-end gap-0.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEditFloor(f)}
                            disabled={!canEdit}
                            className={`${rowIconBtn} disabled:opacity-40`}
                            title="Sửa thông tin tầng"
                          >
                            <Icon name="edit" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteFloor(f)}
                            disabled={!canDelete}
                            className={`${rowIconBtnDanger} disabled:opacity-40`}
                            title="Xoá tầng"
                          >
                            <Icon name="trash" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* THÊM / SỬA BÀN */}
      {tableModalOpen && (
        <Modal title={editingTable ? 'Sửa thông tin bàn' : 'Thêm bàn'} onClose={() => setTableModalOpen(false)} width="max-w-md">
          <form onSubmit={handleSaveTable}>
            <div className="p-5 space-y-3">
              <div>
                <label className={labelCls}>
                  Khu vực / tầng <span className="text-rose-500">*</span>
                </label>
                <select
                  value={tableFormFloorId}
                  onChange={(e) => setTableFormFloorId(Number(e.target.value))}
                  required
                  className={fieldCls}
                >
                  {floors.map((f) => (
                    <option key={f.Id} value={f.Id}>
                      {f.Name} {!f.IsActive ? '(Đang tắt)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelCls}>
                  Tên bàn <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={tableFormName}
                  onChange={(e) => setTableFormName(e.target.value)}
                  placeholder="Ví dụ: Bàn 01, Bàn tròn VIP 2..."
                  required
                  className={`${fieldCls} font-semibold`}
                />
              </div>

              <div>
                <label className={`${labelCls} flex items-center justify-between`}>
                  <span>
                    Mã bàn (duy nhất) <span className="text-rose-500">*</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const rand = Math.floor(10 + Math.random() * 90);
                      setTableFormCode(`B${tableFormFloorId}.${rand}`);
                    }}
                    className="text-xs text-[#a35f2c] hover:underline"
                  >
                    Sinh mã tự động
                  </button>
                </label>
                <input
                  type="text"
                  value={tableFormCode}
                  onChange={(e) => setTableFormCode(e.target.value.toUpperCase())}
                  placeholder="Ví dụ: B1.01, B02..."
                  required
                  className={`${fieldCls} tabular-nums font-semibold uppercase`}
                />
              </div>

              <div>
                <label className={labelCls}>Sức chứa (số ghế)</label>
                <div className="flex items-center gap-1.5 mb-2">
                  {[2, 4, 6, 8, 10].map((cap) => (
                    <button key={cap} type="button" onClick={() => setTableFormCapacity(cap)} className={chipCls(tableFormCapacity === cap)}>
                      {cap} ghế
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={tableFormCapacity}
                  onChange={(e) => setTableFormCapacity(parseInt(e.target.value, 10) || 1)}
                  className={`${fieldCls} tabular-nums`}
                />
              </div>

              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className={labelCls}>Thứ tự hiển thị</label>
                  <input
                    type="number"
                    min="1"
                    value={tableFormSortOrder}
                    onChange={(e) => setTableFormSortOrder(parseInt(e.target.value, 10) || 1)}
                    className={`${fieldCls} tabular-nums`}
                  />
                </div>
                <label className="flex items-center gap-2 h-8 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tableFormIsActive}
                    onChange={(e) => setTableFormIsActive(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#c8773a]"
                  />
                  Đang hoạt động
                </label>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-end gap-2">
              <button type="button" onClick={() => setTableModalOpen(false)} className={btnSecondary}>
                Huỷ
              </button>
              <button type="submit" disabled={saving} className={btnPrimary}>
                <Icon name="save" />
                {saving ? 'Đang lưu...' : editingTable ? 'Lưu thay đổi' : 'Thêm bàn'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* THÊM / SỬA TẦNG */}
      {floorModalOpen && (
        <Modal title={editingFloor ? 'Sửa tầng / khu vực' : 'Thêm tầng'} onClose={() => setFloorModalOpen(false)} width="max-w-sm">
          <form onSubmit={handleSaveFloor}>
            <div className="p-5 space-y-3">
              <div>
                <label className={labelCls}>
                  Tên tầng / khu vực <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={floorFormName}
                  onChange={(e) => setFloorFormName(e.target.value)}
                  placeholder="Ví dụ: Tầng 1, Tầng 2, Sân thượng..."
                  required
                  className={`${fieldCls} font-semibold`}
                />
              </div>
              <div>
                <label className={labelCls}>Thứ tự sắp xếp</label>
                <input
                  type="number"
                  min="1"
                  value={floorFormSortOrder}
                  onChange={(e) => setFloorFormSortOrder(parseInt(e.target.value, 10) || 1)}
                  className={`${fieldCls} tabular-nums`}
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={floorFormIsActive}
                  onChange={(e) => setFloorFormIsActive(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#c8773a]"
                />
                Đang hoạt động
              </label>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-end gap-2">
              <button type="button" onClick={() => setFloorModalOpen(false)} className={btnSecondary}>
                Huỷ
              </button>
              <button type="submit" disabled={saving} className={btnPrimary}>
                <Icon name="save" />
                {saving ? 'Đang lưu...' : editingFloor ? 'Lưu thay đổi' : 'Thêm tầng'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* TẠO BÀN HÀNG LOẠT */}
      {batchModalOpen && (
        <Modal
          title="Tạo bàn hàng loạt"
          subtitle="Tự sinh mã và tên bàn theo dãy số liên tiếp"
          onClose={() => setBatchModalOpen(false)}
          width="max-w-md"
        >
          <form onSubmit={handleBatchCreateSubmit}>
            <div className="p-5 space-y-3">
              <div>
                <label className={labelCls}>
                  Tầng / khu vực <span className="text-rose-500">*</span>
                </label>
                <select
                  value={batchFloorId}
                  onChange={(e) => {
                    const fid = Number(e.target.value);
                    setBatchFloorId(fid);
                    setBatchCodePrefix(`B${fid}.`);
                  }}
                  required
                  className={fieldCls}
                >
                  {floors.map((f) => (
                    <option key={f.Id} value={f.Id}>
                      {f.Name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Tiền tố tên bàn</label>
                  <input
                    type="text"
                    value={batchNamePrefix}
                    onChange={(e) => setBatchNamePrefix(e.target.value)}
                    placeholder="Ví dụ: Bàn "
                    required
                    className={fieldCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Tiền tố mã bàn</label>
                  <input
                    type="text"
                    value={batchCodePrefix}
                    onChange={(e) => setBatchCodePrefix(e.target.value.toUpperCase())}
                    placeholder="Ví dụ: B2."
                    required
                    className={`${fieldCls} tabular-nums uppercase`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className={labelCls}>Số bắt đầu</label>
                  <input
                    type="number"
                    min="1"
                    value={batchStartNum}
                    onChange={(e) => setBatchStartNum(parseInt(e.target.value, 10) || 1)}
                    className={`${fieldCls} tabular-nums text-center`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Số lượng bàn</label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={batchCount}
                    onChange={(e) => setBatchCount(parseInt(e.target.value, 10) || 1)}
                    className={`${fieldCls} tabular-nums text-center font-semibold`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Số ghế / bàn</label>
                  <input
                    type="number"
                    min="1"
                    value={batchCapacity}
                    onChange={(e) => setBatchCapacity(parseInt(e.target.value, 10) || 4)}
                    className={`${fieldCls} tabular-nums text-center`}
                  />
                </div>
              </div>

              <div className="px-3 py-2 bg-slate-50 rounded-md border border-slate-200 text-xs">
                <span className="text-slate-500">Xem trước</span>
                <p className="tabular-nums text-slate-700 mt-1 truncate">
                  {Array.from({ length: Math.min(batchCount, 4) })
                    .map((_, i) => {
                      const num = batchStartNum + i;
                      const padded = num < 10 ? `0${num}` : `${num}`;
                      return `${batchNamePrefix}${padded} (${batchCodePrefix}${padded})`;
                    })
                    .join(', ')}
                  {batchCount > 4 && ` ... và ${batchCount - 4} bàn khác`}
                </p>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-end gap-2">
              <button type="button" onClick={() => setBatchModalOpen(false)} className={btnSecondary}>
                Huỷ
              </button>
              <button type="submit" disabled={saving} className={btnPrimary}>
                {saving ? 'Đang tạo...' : `Tạo ${batchCount} bàn`}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
