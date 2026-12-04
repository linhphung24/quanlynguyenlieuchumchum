'use client';

import React from 'react';
import { pageCls } from '@/components/shared/ui';
import FgVouchersView from './FgVouchersView';

/** Trang POS "Lịch sử nhập hàng bán" — cùng dữ liệu tab Kho thành phẩm → Lịch sử nhập hàng bán. */
export default function FgReceiptsPage() {
  return (
    <div className={pageCls}>
      <FgVouchersView />
    </div>
  );
}
