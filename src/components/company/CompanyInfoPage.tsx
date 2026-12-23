'use client';

import React, { useState, useEffect } from 'react';
import { CompanyInfo } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { btnPrimary, fieldCls, labelCls } from '@/components/shared/ui';

export default function CompanyInfoPage() {
  const { toast } = useApp();
  const [info, setInfo] = useState<CompanyInfo>({
    Id: 1,
    Name: 'CHUM CHUM BAKERY',
    Address: '',
    TaxCode: '',
    Phone: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/company-info')
      .then((r) => r.json())
      .then((d) => {
        if (d.info) setInfo(d.info);
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/company-info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(info),
      });

      if (res.ok) {
        toast('Đã lưu thông tin doanh nghiệp thành công!', 'success');
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi khi lưu');
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-[calc(100vh-4rem)] bg-[#f4efe8] text-[#1a0f07] overflow-y-auto p-4 md:p-5 custom-scrollbar">
      <form onSubmit={handleSubmit} className="max-w-2xl bg-white rounded-2xl p-5 md:p-6 space-y-4">
        <p className="text-[13px] text-slate-600">In ở góc trên bên trái của phiếu nhập, phiếu xuất, phiếu thu và phiếu chi.</p>
            <div>
              <label className={labelCls} htmlFor="ci-Name">Tên đơn vị *</label>
              <input id="ci-Name" type="text" required value={info.Name} onChange={(e) => setInfo({ ...info, Name: e.target.value })} placeholder="VD: CÔNG TY TNHH BÁNH NGỌT CHUM CHUM" className={fieldCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="ci-Address">Địa chỉ</label>
              <input id="ci-Address" type="text" value={info.Address} onChange={(e) => setInfo({ ...info, Address: e.target.value })} placeholder="VD: Số 123 Đường Bánh Mì, Quận Đống Đa, Hà Nội" className={fieldCls} />
            </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelCls} htmlFor="ci-TaxCode">Mã số thuế</label>
              <input id="ci-TaxCode" type="text" value={info.TaxCode} onChange={(e) => setInfo({ ...info, TaxCode: e.target.value })} placeholder="VD: 0108xxxxxx" className={fieldCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="ci-Phone">Số điện thoại</label>
              <input id="ci-Phone" type="text" value={info.Phone} onChange={(e) => setInfo({ ...info, Phone: e.target.value })} placeholder="VD: 0988xxxxxx" className={fieldCls} />
            </div>
        </div>
        <button type="submit" disabled={saving} className={btnPrimary}>
          {saving ? 'Đang lưu...' : 'Lưu thông tin'}
        </button>
      </form>
    </div>
  );
}
