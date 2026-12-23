'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Supplier } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { pageCls, toolbarCls, tableWrapCls, fieldCls, textareaCls, labelCls, btnPrimary, btnSecondary, btnIcon, theadCls, thCls, tdCls, rowIconBtn, rowIconBtnDanger, Icon, Modal, SearchInput, Spinner } from '@/components/shared/ui';

export default function SuppliersPage() {
  const { hasPermission, toast } = useApp();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  // Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [formData, setFormData] = useState<Partial<Supplier>>({
    Name: '',
    Phone: '',
    Address: '',
    Note: '',
  });

  const loadSuppliers = useCallback(async () => {
    try {
      const res = await fetch(`/api/suppliers?keyword=${encodeURIComponent(search)}`);
      const data = await res.json();
      if (data.suppliers) {
        setSuppliers(data.suppliers);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  const handleOpenAdd = () => {
    setEditingSupplier(null);
    setFormData({ Name: '', Phone: '', Address: '', Note: '' });
    setModalOpen(true);
  };

  const handleOpenEdit = (s: Supplier) => {
    setEditingSupplier(s);
    setFormData({ ...s });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.Name?.trim()) {
      alert('Tên nhà cung cấp không được để trống.');
      return;
    }

    try {
      const res = await fetch('/api/suppliers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      if (res.ok) {
        toast(editingSupplier ? 'Cập nhật nhà cung cấp thành công' : 'Thêm nhà cung cấp mới thành công', 'success');
        setModalOpen(false);
        loadSuppliers();
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi khi lưu');
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDelete = async (s: Supplier) => {
    if (!hasPermission('Menu_Suppliers', 'delete')) {
      alert('Bạn không có quyền xóa nhà cung cấp.');
      return;
    }
    const ok = confirm(`Bạn có chắc muốn xóa nhà cung cấp '${s.Name}'?`);
    if (!ok) return;

    try {
      const res = await fetch(`/api/suppliers?id=${s.Id}`, { method: 'DELETE' });
      if (res.ok) {
        toast('Đã xóa nhà cung cấp thành công', 'success');
        loadSuppliers();
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const none = <span className="text-slate-500">Chưa ghi</span>;

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={handleOpenAdd} className={btnPrimary}>
            <Icon name="plus" /> Thêm nhà cung cấp
          </button>
          <button onClick={loadSuppliers} className={btnIcon} title="Nạp lại" aria-label="Nạp lại">
            <Icon name="refresh" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-slate-600">
          <span>{suppliers.length} nhà cung cấp</span>
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm tên hoặc số điện thoại" className="w-60" />
        </div>
      </div>

      <div className={tableWrapCls}>
        <table className="w-full text-left text-[13px] border-collapse">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} md:pl-5 md:w-[34%]`}>Nhà cung cấp</th>
              <th className={`${thCls} w-40 hidden md:table-cell`}>Điện thoại</th>
              <th className={`${thCls} hidden md:table-cell`}>Địa chỉ</th>
              <th className={`${thCls} hidden lg:table-cell`}>Ghi chú</th>
              <th className={`${thCls} w-20`} aria-label="Thao tác" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {suppliers.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-slate-500">
                  {loading ? <Spinner /> : 'Không tìm thấy nhà cung cấp nào.'}
                </td>
              </tr>
            ) : (
              suppliers.map((s) => (
                <tr key={s.Id} onDoubleClick={() => handleOpenEdit(s)} className="hover:bg-slate-50">
                  <td className={`${tdCls} md:pl-5`}>
                    <span className="font-semibold">{s.Name}</span>
                    <span className="block md:hidden text-xs text-slate-500">{[s.Phone, s.Address].filter(Boolean).join(' · ')}</span>
                  </td>
                  <td className={`${tdCls} tabular-nums hidden md:table-cell`}>{s.Phone || none}</td>
                  <td className={`${tdCls} text-slate-600 hidden md:table-cell`}>{s.Address || none}</td>
                  <td className={`${tdCls} text-slate-600 truncate max-w-xs hidden lg:table-cell`}>{s.Note}</td>
                  <td className={`${tdCls} whitespace-nowrap text-right`}>
                    <button onClick={() => handleOpenEdit(s)} className={rowIconBtn} title="Sửa" aria-label={`Sửa ${s.Name}`}>
                      <Icon name="edit" />
                    </button>
                    <button onClick={() => handleDelete(s)} className={rowIconBtnDanger} title="Xoá" aria-label={`Xoá ${s.Name}`}>
                      <Icon name="trash" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <Modal
          title={editingSupplier ? 'Sửa nhà cung cấp' : 'Thêm nhà cung cấp'}
          onClose={() => setModalOpen(false)}
          width="max-w-md"
          footer={
            <>
              <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
                Huỷ
              </button>
              <button type="submit" form="supplier-form" className={btnPrimary}>
                Lưu nhà cung cấp
              </button>
            </>
          }
        >
          <form id="supplier-form" onSubmit={handleSave} className="p-5 space-y-4">
            <div>
              <label className={labelCls} htmlFor="sup-Name">Tên nhà cung cấp *</label>
              <input id="sup-Name" type="text" required value={formData.Name || ''} onChange={(e) => setFormData({ ...formData, Name: e.target.value })} placeholder="VD: Công ty TNHH Nhất Hương" className={fieldCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="sup-Phone">Số điện thoại</label>
              <input id="sup-Phone" type="text" value={formData.Phone || ''} onChange={(e) => setFormData({ ...formData, Phone: e.target.value })} placeholder="VD: 0988xxxxxx" className={fieldCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="sup-Address">Địa chỉ</label>
              <input id="sup-Address" type="text" value={formData.Address || ''} onChange={(e) => setFormData({ ...formData, Address: e.target.value })} placeholder="VD: Hà Nội" className={fieldCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="sup-Note">Ghi chú</label>
              <textarea id="sup-Note" rows={3} value={formData.Note || ''} onChange={(e) => setFormData({ ...formData, Note: e.target.value })} className={textareaCls} />
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
