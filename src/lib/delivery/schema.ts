/**
 * Gọi ship bên thứ 3 (Ahamove, Lalamove): bảng cấu hình key/value + bảng chuyến giao.
 * Tự tạo khi dùng lần đầu. Không phụ thuộc module khác → tasks.ts gọi được mà không vòng import.
 */
import { executeNonQuery } from '@/lib/db';

let ready: Promise<void> | null = null;

export function ensureDeliverySchema(): Promise<void> {
  if (!ready) {
    ready = executeNonQuery(`
      IF OBJECT_ID('DeliverySettings') IS NULL
        CREATE TABLE DeliverySettings (
          [Key] VARCHAR(60) NOT NULL PRIMARY KEY,
          [Value] NVARCHAR(2000) NULL,
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );
      IF OBJECT_ID('DeliveryBookings') IS NULL
      BEGIN
        CREATE TABLE DeliveryBookings (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          TaskId INT NOT NULL,
          ChatOrderId INT NULL,
          Provider VARCHAR(20) NOT NULL,          -- ahamove | lalamove
          ExternalId VARCHAR(100) NULL,            -- mã đơn bên vận chuyển
          ServiceId VARCHAR(60) NULL,
          Status VARCHAR(20) NOT NULL,             -- assigning | accepted | picked_up | completed | cancelled | failed
          RawStatus VARCHAR(60) NULL,
          Fee INT NULL,
          FeePayer VARCHAR(20) NULL,               -- recipient (người nhận trả tài xế) | shop (trừ ví tiệm)
          Cod INT NOT NULL CONSTRAINT DF_DeliveryBookings_Cod DEFAULT 0,
          ShareLink NVARCHAR(500) NULL,
          DriverId VARCHAR(100) NULL,
          DriverName NVARCHAR(150) NULL,
          DriverPhone VARCHAR(30) NULL,
          DriverPlate NVARCHAR(30) NULL,
          RecipientName NVARCHAR(150) NULL,
          RecipientPhone VARCHAR(30) NULL,
          DropAddress NVARCHAR(500) NULL,
          DropLat FLOAT NULL,
          DropLng FLOAT NULL,
          Note NVARCHAR(1000) NULL,
          Error NVARCHAR(500) NULL,
          NotifiedDriver VARCHAR(100) NULL,        -- tài xế đã báo cho khách qua Zalo (đổi tài xế → báo lại)
          NotifyError NVARCHAR(500) NULL,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_DeliveryBookings_CreatedAt DEFAULT SYSUTCDATETIME(),
          UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_DeliveryBookings_UpdatedAt DEFAULT SYSUTCDATETIME(),
          SyncedAt DATETIME2 NULL,
          CompletedAt DATETIME2 NULL,
          CancelledBy NVARCHAR(100) NULL,
          CancelledAt DATETIME2 NULL
        );
        CREATE INDEX IX_DeliveryBookings_Task ON DeliveryBookings (TaskId, Id);
        CREATE INDEX IX_DeliveryBookings_External ON DeliveryBookings (Provider, ExternalId);
      END
      -- 1 chuyến đang chạy / việc: 2 máy bấm "Đặt" cùng lúc chỉ 1 máy thành công
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_DeliveryBookings_Active')
        EXEC('CREATE UNIQUE INDEX UX_DeliveryBookings_Active ON DeliveryBookings (TaskId) WHERE Status IN (''booking'',''assigning'',''accepted'',''picked_up'')');
    `)
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

/** Trạng thái còn đang chạy (chưa kết thúc). 'booking' = đang gửi yêu cầu sang hãng (giữ chỗ chống đặt trùng). */
export const ACTIVE_STATUSES = ['booking', 'assigning', 'accepted', 'picked_up'] as const;
export type BookingStatus = 'booking' | 'assigning' | 'accepted' | 'picked_up' | 'completed' | 'cancelled' | 'failed';
export type ProviderId = 'ahamove' | 'lalamove';
export const PROVIDER_LABELS: Record<ProviderId, string> = { ahamove: 'Ahamove', lalamove: 'Lalamove' };
