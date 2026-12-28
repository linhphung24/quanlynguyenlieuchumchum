/**
 * Phân hệ Nhân sự — bảng dữ liệu chấm công (tự tạo khi dùng lần đầu).
 *  - HrLocations  : địa điểm chấm công (toạ độ + bán kính, Wi-Fi, QR, bắt buộc selfie)
 *  - HrShifts     : ca làm việc (ca cố định giờ / ca tính giờ cho part-time)
 *  - HrEmployees  : thiết lập chấm công của từng tài khoản (Users) — bật chấm công, ca, địa điểm, bộ phận
 *  - HrPunches    : từng lượt chấm vào / ra (giờ lưu UTC, WorkDate = ngày công theo giờ VN)
 */
import { executeNonQuery } from '@/lib/db';

let ready: Promise<void> | null = null;

export function ensureHrSchema(): Promise<void> {
  if (!ready) {
    ready = executeNonQuery(`
      IF OBJECT_ID('HrLocations') IS NULL
        CREATE TABLE HrLocations (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          Name NVARCHAR(100) NOT NULL,
          Address NVARCHAR(300) NULL,
          Lat FLOAT NULL,
          Lng FLOAT NULL,
          RadiusM INT NOT NULL CONSTRAINT DF_HrLocations_Radius DEFAULT 100,
          Wifi NVARCHAR(MAX) NULL,
          Methods NVARCHAR(100) NOT NULL CONSTRAINT DF_HrLocations_Methods DEFAULT '["gps"]',
          RequireSelfie BIT NOT NULL CONSTRAINT DF_HrLocations_Selfie DEFAULT 1,
          QrSecret VARCHAR(64) NOT NULL,
          IsActive BIT NOT NULL CONSTRAINT DF_HrLocations_Active DEFAULT 1,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrLocations_CreatedAt DEFAULT SYSUTCDATETIME(),
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );
      IF OBJECT_ID('HrShifts') IS NULL
        CREATE TABLE HrShifts (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          Code NVARCHAR(20) NOT NULL,
          Name NVARCHAR(100) NOT NULL,
          Kind VARCHAR(10) NOT NULL CONSTRAINT DF_HrShifts_Kind DEFAULT 'fixed',
          StartTime CHAR(5) NULL,
          EndTime CHAR(5) NULL,
          BreakMinutes INT NOT NULL CONSTRAINT DF_HrShifts_Break DEFAULT 0,
          WorkUnits DECIMAL(4,2) NOT NULL CONSTRAINT DF_HrShifts_Units DEFAULT 1,
          LateGraceMin INT NOT NULL CONSTRAINT DF_HrShifts_Late DEFAULT 5,
          EarlyGraceMin INT NOT NULL CONSTRAINT DF_HrShifts_Early DEFAULT 5,
          CheckinBeforeMin INT NOT NULL CONSTRAINT DF_HrShifts_Before DEFAULT 60,
          WeekDays VARCHAR(30) NOT NULL CONSTRAINT DF_HrShifts_Days DEFAULT '[1,2,3,4,5,6,7]',
          Color VARCHAR(20) NULL,
          IsActive BIT NOT NULL CONSTRAINT DF_HrShifts_Active DEFAULT 1,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrShifts_CreatedAt DEFAULT SYSUTCDATETIME(),
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );
      IF OBJECT_ID('HrEmployees') IS NULL
        CREATE TABLE HrEmployees (
          UserId INT NOT NULL PRIMARY KEY,
          Enabled BIT NOT NULL CONSTRAINT DF_HrEmployees_Enabled DEFAULT 1,
          EmployeeCode NVARCHAR(30) NULL,
          Department NVARCHAR(100) NULL,
          EmploymentType VARCHAR(20) NOT NULL CONSTRAINT DF_HrEmployees_Type DEFAULT 'fulltime',
          StartDate DATE NULL,
          ShiftIds NVARCHAR(500) NULL,
          LocationIds NVARCHAR(500) NULL,
          Note NVARCHAR(500) NULL,
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );
      IF OBJECT_ID('HrPunches') IS NULL
      BEGIN
        CREATE TABLE HrPunches (
          Id BIGINT IDENTITY(1,1) PRIMARY KEY,
          UserId INT NOT NULL,
          UserName NVARCHAR(100) NOT NULL,
          PunchAt DATETIME2 NOT NULL,
          WorkDate DATE NOT NULL,
          Kind VARCHAR(5) NOT NULL,
          ShiftId INT NULL,
          ShiftName NVARCHAR(100) NULL,
          LocationId INT NULL,
          LocationName NVARCHAR(100) NULL,
          Method VARCHAR(10) NOT NULL,
          Lat FLOAT NULL,
          Lng FLOAT NULL,
          AccuracyM FLOAT NULL,
          DistanceM INT NULL,
          WifiSsid NVARCHAR(100) NULL,
          WifiBssid VARCHAR(30) NULL,
          SelfieUrl NVARCHAR(300) NULL,
          DeviceId VARCHAR(64) NULL,
          DeviceName NVARCHAR(200) NULL,
          LateMinutes INT NOT NULL CONSTRAINT DF_HrPunches_Late DEFAULT 0,
          EarlyMinutes INT NOT NULL CONSTRAINT DF_HrPunches_Early DEFAULT 0,
          OffShift BIT NOT NULL CONSTRAINT DF_HrPunches_Off DEFAULT 0,
          Source VARCHAR(10) NOT NULL CONSTRAINT DF_HrPunches_Source DEFAULT 'app',
          Note NVARCHAR(500) NULL,
          IsVoid BIT NOT NULL CONSTRAINT DF_HrPunches_Void DEFAULT 0,
          VoidBy NVARCHAR(100) NULL,
          VoidReason NVARCHAR(300) NULL,
          CreatedBy NVARCHAR(100) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrPunches_CreatedAt DEFAULT SYSUTCDATETIME()
        );
        CREATE INDEX IX_HrPunches_User ON HrPunches (UserId, PunchAt);
        CREATE INDEX IX_HrPunches_Date ON HrPunches (WorkDate);
      END`)
      .then(() => executeNonQuery(SCHEMA_V2))
      .then(() => executeNonQuery(SEED_NOPUNCH_SHIFT))
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

/**
 * Ca mặc định "Hành chính 8h–17h (không chấm công)" = 1 công — tạo 1 lần (cờ HrSettings `seed_nopunch_shift`),
 * xoá đi không tự tạo lại. Batch riêng vì cột NoPunch vừa thêm ở SCHEMA_V2.
 */
const SEED_NOPUNCH_SHIFT = `
  IF NOT EXISTS (SELECT 1 FROM HrSettings WHERE [Key] = 'seed_nopunch_shift')
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM HrShifts WHERE NoPunch = 1) AND NOT EXISTS (SELECT 1 FROM HrShifts WHERE Code = 'HC')
      INSERT INTO HrShifts (Code, Name, Kind, StartTime, EndTime, BreakMinutes, BreakStart, BreakEnd, WorkUnits,
        LateGraceMin, EarlyGraceMin, CheckinBeforeMin, WeekDays, Color, IsActive, NoPunch, CreatedBy)
      VALUES ('HC', N'Hành chính (không chấm công)', 'fixed', '08:00', '17:00', 60, '12:00', '13:00', 1,
        0, 0, 60, '[1,2,3,4,5,6]', NULL, 1, 1, N'Hệ thống');
    INSERT INTO HrSettings ([Key], Value, UpdatedBy, UpdatedAt) VALUES ('seed_nopunch_shift', '1', N'Hệ thống', SYSUTCDATETIME());
  END`;

/**
 * Giai đoạn 2–3: xếp ca, đơn từ, ngày lễ, khoá bảng công, quy định (key/value), hồ sơ + lương, bảng lương,
 * thiết bị nhận thông báo, nhật ký nhắc chấm công.
 */
const SCHEMA_V2 = `
  IF OBJECT_ID('HrSettings') IS NULL
    CREATE TABLE HrSettings ([Key] VARCHAR(50) NOT NULL PRIMARY KEY, Value NVARCHAR(MAX) NULL, UpdatedBy NVARCHAR(100) NULL, UpdatedAt DATETIME2 NULL);
  IF OBJECT_ID('HrHolidays') IS NULL
    CREATE TABLE HrHolidays (
      Id INT IDENTITY(1,1) PRIMARY KEY,
      HolidayDate DATE NOT NULL,
      Name NVARCHAR(100) NOT NULL,
      Paid BIT NOT NULL CONSTRAINT DF_HrHolidays_Paid DEFAULT 1,
      Bonus BIT NOT NULL CONSTRAINT DF_HrHolidays_Bonus DEFAULT 1,
      CreatedBy NVARCHAR(100) NOT NULL,
      CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrHolidays_CreatedAt DEFAULT SYSUTCDATETIME(),
      CONSTRAINT UX_HrHolidays_Date UNIQUE (HolidayDate)
    );
  IF OBJECT_ID('HrSchedules') IS NULL
    CREATE TABLE HrSchedules (
      UserId INT NOT NULL,
      WorkDate DATE NOT NULL,
      ShiftId INT NOT NULL,
      UpdatedBy NVARCHAR(100) NULL,
      UpdatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrSchedules_UpdatedAt DEFAULT SYSUTCDATETIME(),
      CONSTRAINT PK_HrSchedules PRIMARY KEY (UserId, WorkDate, ShiftId)
    );
  IF OBJECT_ID('HrRequests') IS NULL
  BEGIN
    CREATE TABLE HrRequests (
      Id INT IDENTITY(1,1) PRIMARY KEY,
      UserId INT NOT NULL,
      UserName NVARCHAR(100) NOT NULL,
      Type VARCHAR(20) NOT NULL,
      FromDate DATE NOT NULL,
      ToDate DATE NOT NULL,
      HalfDay BIT NOT NULL CONSTRAINT DF_HrRequests_Half DEFAULT 0,
      Days DECIMAL(5,2) NOT NULL CONSTRAINT DF_HrRequests_Days DEFAULT 0,
      PunchKind VARCHAR(5) NULL,
      PunchTime CHAR(5) NULL,
      ShiftId INT NULL,
      Minutes INT NULL,
      Reason NVARCHAR(500) NOT NULL,
      Status VARCHAR(10) NOT NULL CONSTRAINT DF_HrRequests_Status DEFAULT 'pending',
      DecidedBy NVARCHAR(100) NULL,
      DecidedAt DATETIME2 NULL,
      DecisionNote NVARCHAR(300) NULL,
      PunchId BIGINT NULL,
      CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrRequests_CreatedAt DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_HrRequests_User ON HrRequests (UserId, FromDate);
  END
  IF OBJECT_ID('HrTimesheetLocks') IS NULL
    CREATE TABLE HrTimesheetLocks (
      YearMonth CHAR(7) NOT NULL PRIMARY KEY,
      LockedBy NVARCHAR(100) NOT NULL,
      LockedAt DATETIME2 NOT NULL CONSTRAINT DF_HrTimesheetLocks_At DEFAULT SYSUTCDATETIME()
    );
  IF OBJECT_ID('HrPayrolls') IS NULL
    CREATE TABLE HrPayrolls (
      Id INT IDENTITY(1,1) PRIMARY KEY,
      YearMonth CHAR(7) NOT NULL,
      Status VARCHAR(10) NOT NULL CONSTRAINT DF_HrPayrolls_Status DEFAULT 'draft',
      TotalNet DECIMAL(18,0) NOT NULL CONSTRAINT DF_HrPayrolls_Total DEFAULT 0,
      CashVoucherId INT NULL,
      ComputedBy NVARCHAR(100) NULL,
      ComputedAt DATETIME2 NULL,
      PublishedBy NVARCHAR(100) NULL,
      PublishedAt DATETIME2 NULL,
      PaidBy NVARCHAR(100) NULL,
      PaidAt DATETIME2 NULL,
      CONSTRAINT UX_HrPayrolls_Month UNIQUE (YearMonth)
    );
  IF OBJECT_ID('HrPayslips') IS NULL
    CREATE TABLE HrPayslips (
      Id INT IDENTITY(1,1) PRIMARY KEY,
      PayrollId INT NOT NULL,
      UserId INT NOT NULL,
      UserName NVARCHAR(100) NOT NULL,
      Gross DECIMAL(18,0) NOT NULL,
      Deductions DECIMAL(18,0) NOT NULL,
      Net DECIMAL(18,0) NOT NULL,
      Detail NVARCHAR(MAX) NOT NULL,
      EmployeeStatus VARCHAR(10) NULL,
      EmployeeNote NVARCHAR(500) NULL,
      EmployeeAt DATETIME2 NULL,
      CONSTRAINT UX_HrPayslips UNIQUE (PayrollId, UserId)
    );
  IF OBJECT_ID('HrPayAdjustments') IS NULL
    CREATE TABLE HrPayAdjustments (
      Id INT IDENTITY(1,1) PRIMARY KEY,
      YearMonth CHAR(7) NOT NULL,
      UserId INT NOT NULL,
      Kind VARCHAR(12) NOT NULL,
      Amount DECIMAL(18,0) NOT NULL,
      Note NVARCHAR(300) NOT NULL,
      CreatedBy NVARCHAR(100) NOT NULL,
      CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrPayAdjustments_At DEFAULT SYSUTCDATETIME()
    );
  IF OBJECT_ID('HrPushDevices') IS NULL
  BEGIN
    CREATE TABLE HrPushDevices (
      Id INT IDENTITY(1,1) PRIMARY KEY,
      Token NVARCHAR(700) NOT NULL,
      UserId INT NOT NULL,
      Platform VARCHAR(10) NOT NULL,
      DeviceName NVARCHAR(300) NULL,
      CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrPushDevices_At DEFAULT SYSUTCDATETIME()
    );
    CREATE UNIQUE INDEX UX_HrPushDevices_Token ON HrPushDevices (Token);
  END
  IF OBJECT_ID('HrReminderLog') IS NULL
    CREATE TABLE HrReminderLog (
      UserId INT NOT NULL,
      WorkDate DATE NOT NULL,
      ShiftId INT NOT NULL,
      Kind VARCHAR(5) NOT NULL,
      SentAt DATETIME2 NOT NULL CONSTRAINT DF_HrReminderLog_At DEFAULT SYSUTCDATETIME(),
      CONSTRAINT PK_HrReminderLog PRIMARY KEY (UserId, WorkDate, ShiftId, Kind)
    );
  IF COL_LENGTH('HrEmployees', 'SalaryType') IS NULL
    ALTER TABLE HrEmployees ADD
      SalaryType VARCHAR(10) NULL, BaseSalary DECIMAL(18,0) NULL, HourlyRate DECIMAL(18,0) NULL,
      Allowances NVARCHAR(MAX) NULL, InsuranceSalary DECIMAL(18,0) NULL,
      Gender VARCHAR(10) NULL, IdNumber NVARCHAR(20) NULL, IdIssueDate DATE NULL, IdIssuePlace NVARCHAR(100) NULL,
      TaxCode NVARCHAR(20) NULL, BankName NVARCHAR(100) NULL, BankAccount NVARCHAR(30) NULL, BankHolder NVARCHAR(100) NULL,
      EmergencyName NVARCHAR(100) NULL, EmergencyPhone NVARCHAR(20) NULL,
      ContractNo NVARCHAR(50) NULL, ContractStart DATE NULL, ContractEnd DATE NULL, EndDate DATE NULL;
  IF COL_LENGTH('HrEmployees', 'Profile') IS NULL
    ALTER TABLE HrEmployees ADD Profile NVARCHAR(MAX) NULL;
  IF COL_LENGTH('HrEmployees', 'Dependents') IS NULL
    ALTER TABLE HrEmployees ADD Dependents INT NULL, LifeInsurance DECIMAL(18,0) NULL;
  IF COL_LENGTH('HrRequests', 'Attachments') IS NULL
    ALTER TABLE HrRequests ADD
      Attachments NVARCHAR(MAX) NULL, CreatedBy NVARCHAR(100) NULL,
      OtFrom CHAR(5) NULL, OtTo CHAR(5) NULL, BreakMinutes INT NULL;
  IF COL_LENGTH('HrShifts', 'BreakStart') IS NULL
    ALTER TABLE HrShifts ADD BreakStart CHAR(5) NULL, BreakEnd CHAR(5) NULL;
  IF COL_LENGTH('HrShifts', 'NoPunch') IS NULL
    ALTER TABLE HrShifts ADD NoPunch BIT NOT NULL CONSTRAINT DF_HrShifts_NoPunch DEFAULT 0;
  IF COL_LENGTH('HrPayslips', 'TransferredAt') IS NULL
    ALTER TABLE HrPayslips ADD TransferredAt DATETIME2 NULL, TransferredBy NVARCHAR(100) NULL, TransferInfo NVARCHAR(300) NULL;
  IF COL_LENGTH('Users', 'HrExcluded') IS NULL
    ALTER TABLE Users ADD HrExcluded BIT NOT NULL CONSTRAINT DF_Users_HrExcluded DEFAULT 0;
  IF OBJECT_ID('HrStatusHistory') IS NULL
    CREATE TABLE HrStatusHistory (
      Id INT IDENTITY(1,1) PRIMARY KEY,
      UserId INT NOT NULL,
      Kind VARCHAR(10) NOT NULL,
      EffectiveDate DATE NOT NULL,
      Reason NVARCHAR(500) NULL,
      PrevStartDate DATE NULL,
      PrevEndDate DATE NULL,
      CreatedBy NVARCHAR(100) NOT NULL,
      CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_HrStatusHistory_At DEFAULT SYSUTCDATETIME()
    );`;

/** JSON trong cột NVARCHAR → mảng số (lỗi / trống → null). */
export function parseIdList(raw: unknown): number[] | null {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(v)) return null;
    return Array.from(new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0)));
  } catch {
    return null;
  }
}

export function parseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback;
  try {
    return typeof raw === 'string' ? (JSON.parse(raw) as T) : (raw as T);
  } catch {
    return fallback;
  }
}
