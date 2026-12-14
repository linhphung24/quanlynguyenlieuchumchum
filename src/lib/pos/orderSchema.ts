/**
 * Cột / bảng POS thêm sau — tự tạo lần đầu dùng (1 lần mỗi process).
 *  - PosOrderDetails.DiscountPercent : chiết khấu % từng món (Discount vẫn là số tiền)
 *  - PosOrders.EditCount / LastEditedBy / LastEditedAt : đơn đã thanh toán bị sửa
 *  - PosOrderEdits : lịch sử sửa đơn đã thanh toán (trước / sau + lý do)
 */
import { executeNonQuery } from '@/lib/db';
import { ensureStoreColumns } from '@/lib/stores';

let ready: Promise<void> | null = null;

export function ensurePosOrderSchema(): Promise<void> {
  if (!ready) {
    ready = executeNonQuery(`
      IF COL_LENGTH('PosOrderDetails', 'DiscountPercent') IS NULL
        ALTER TABLE PosOrderDetails ADD DiscountPercent DECIMAL(5,2) NULL;
      IF COL_LENGTH('PosOrders', 'EditCount') IS NULL
        ALTER TABLE PosOrders ADD EditCount INT NOT NULL CONSTRAINT DF_PosOrders_EditCount DEFAULT 0;
      IF COL_LENGTH('PosOrders', 'LastEditedBy') IS NULL
        ALTER TABLE PosOrders ADD LastEditedBy NVARCHAR(100) NULL;
      IF COL_LENGTH('PosOrders', 'LastEditedAt') IS NULL
        ALTER TABLE PosOrders ADD LastEditedAt DATETIME2 NULL;
      IF OBJECT_ID('PosOrderEdits') IS NULL
      BEGIN
        CREATE TABLE PosOrderEdits (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          OrderId INT NOT NULL,
          OrderCode NVARCHAR(50) NOT NULL,
          ShiftId INT NULL,
          Reason NVARCHAR(500) NOT NULL,
          Summary NVARCHAR(MAX) NULL,
          BeforeJson NVARCHAR(MAX) NULL,
          AfterJson NVARCHAR(MAX) NULL,
          OldAmount DECIMAL(18,2) NULL,
          NewAmount DECIMAL(18,2) NULL,
          OldMethod NVARCHAR(20) NULL,
          NewMethod NVARCHAR(20) NULL,
          EditedBy NVARCHAR(100) NOT NULL,
          EditedAt DATETIME2 NOT NULL CONSTRAINT DF_PosOrderEdits_At DEFAULT GETDATE()
        );
        CREATE INDEX IX_PosOrderEdits_Order ON PosOrderEdits (OrderId);
        CREATE INDEX IX_PosOrderEdits_Shift ON PosOrderEdits (ShiftId);
      END`)
      .then(() => ensureStoreColumns('PosOrders', 'PosFloors'))
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}
