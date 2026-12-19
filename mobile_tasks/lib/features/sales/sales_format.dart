import 'package:intl/intl.dart';

final _money = NumberFormat('#,##0', 'vi');
final _dt = DateFormat('dd/MM HH:mm', 'vi');
final _hm = DateFormat('HH:mm', 'vi');
final _d = DateFormat('dd/MM/yyyy', 'vi');

num asNum(dynamic v) => v is num ? v : (num.tryParse('${v ?? ''}') ?? 0);

/// Tiền hiển thị: làm tròn LÊN tới đồng, không phần thập phân (bỏ sai số dấu phẩy động trước khi làm tròn).
/// Giống `ceilMoney` ở web (`src/lib/utils.ts`).
int ceilMoney(dynamic v) {
  final n = asNum(v).toDouble();
  if (!n.isFinite) return 0;
  return n >= 0 ? (n - 1e-6).ceil() : -((-n - 1e-6).ceil());
}

/// "1.250.000" (đã làm tròn lên).
String fmtVnd(dynamic v) => _money.format(ceilMoney(v));

/// "1.250.000đ"
String fmtMoney(dynamic v) => '${fmtVnd(v)}đ';

/// "1.251k" / "350k" — dùng cho ô số nhỏ trên dashboard (làm tròn lên tới nghìn, không phần thập phân).
String fmtMoneyShort(dynamic v) {
  final n = ceilMoney(v);
  if (n.abs() >= 1000) {
    final k = n >= 0 ? (n / 1000).ceil() : -((-n / 1000).ceil());
    return '${_money.format(k)}k';
  }
  return '${_money.format(n)}đ';
}

/// Giờ server trả dạng ISO → giờ máy (giống `new Date(v).toLocaleString` trên web).
DateTime? parseTime(dynamic v) => v == null ? null : DateTime.tryParse('$v')?.toLocal();

/// Giờ POS (ca, đơn, phiếu chi...) lưu bằng GETDATE() = GIỜ VN nhưng driver trả kèm "Z" như UTC
/// → đọc nguyên giờ ghi trong chuỗi, KHÔNG đổi múi giờ (giống fmtDateTime đọc getUTC* ở PosShiftsPage web).
DateTime? parseWall(dynamic v) {
  final d = v == null ? null : DateTime.tryParse('$v');
  if (d == null) return null;
  return d.isUtc ? DateTime(d.year, d.month, d.day, d.hour, d.minute, d.second) : d;
}

/// Ngày giờ POS (giờ VN lưu sẵn) — xem [parseWall].
String fmtDT(dynamic v) {
  final d = parseWall(v);
  return d == null ? '—' : _dt.format(d);
}

String fmtHM(dynamic v) {
  final d = parseWall(v);
  return d == null ? '—' : _hm.format(d);
}

String fmtD(DateTime d) => _d.format(d);

String ymd(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

String paymentLabel(dynamic m) => switch ('$m') {
  'cash' => 'Tiền mặt',
  'qr_transfer' => 'Chuyển khoản',
  'card' => 'Thẻ',
  '' || 'null' => '—',
  final o => o,
};
