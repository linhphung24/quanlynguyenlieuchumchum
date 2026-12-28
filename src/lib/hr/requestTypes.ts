/** Loại đơn từ + dữ liệu 1 đơn (dùng chung cho xử lý đơn, bảng công, báo nhóm Zalo). */
export const REQUEST_TYPES = {
  leave: 'Nghỉ phép năm',
  unpaid: 'Nghỉ không lương',
  late_early: 'Xin đi muộn / về sớm',
  missing_punch: 'Quên chấm công',
  shift_change: 'Đổi ca',
  overtime: 'Làm thêm giờ',
  business: 'Công tác',
} as const;
export type RequestType = keyof typeof REQUEST_TYPES;
/** Loại đơn tính theo khoảng ngày (trừ ngày công). */
export const DAY_TYPES: RequestType[] = ['leave', 'unpaid', 'business'];

export interface HrRequest {
  Id: number;
  UserId: number;
  UserName: string;
  Type: RequestType;
  TypeLabel: string;
  FromDate: string;
  ToDate: string;
  HalfDay: boolean;
  Days: number;
  PunchKind: 'in' | 'out' | null;
  PunchTime: string | null;
  ShiftId: number | null;
  ShiftName: string | null;
  Minutes: number | null;
  Reason: string;
  Status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  DecidedBy: string | null;
  DecidedAt: string | null;
  DecisionNote: string | null;
  CreatedAt: string;
  /** Ảnh đính kèm (URL `/api/chat/files/...`). */
  Attachments: string[];
  /** Người tạo hộ (null = tự tạo). */
  CreatedBy: string | null;
  /** Đơn làm thêm giờ: khoảng giờ + nghỉ giữa giờ (phút). */
  OtFrom: string | null;
  OtTo: string | null;
  BreakMinutes: number | null;
}
