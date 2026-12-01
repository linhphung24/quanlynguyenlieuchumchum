import 'package:intl/intl.dart';

final _money = NumberFormat('#,##0', 'vi');
final _dt = DateFormat('dd/MM HH:mm', 'vi');
final _hm = DateFormat('HH:mm', 'vi');
final _d = DateFormat('dd/MM/yyyy', 'vi');

num asNum(dynamic v) => v is num ? v : (num.tryParse('${v ?? ''}') ?? 0);

/// "1.250.000đ"
String fmtMoney(dynamic v) => '${_money.format(asNum(v).round())}đ';

/// "1,2tr" / "350k" — dùng cho ô số lớn trên dashboard.
String fmtMoneyShort(dynamic v) {
  final n = asNum(v).toDouble();
  if (n.abs() >= 1000000) {
    final s = (n / 1000000).toStringAsFixed(n.abs() >= 10000000 ? 0 : 1).replaceAll('.', ',');
    return '${s.endsWith(',0') ? s.substring(0, s.length - 2) : s}tr';
  }
  if (n.abs() >= 1000) return '${(n / 1000).round()}k';
  return '${n.round()}đ';
}

/// Giờ server trả dạng ISO → giờ máy (giống `new Date(v).toLocaleString` trên web).
DateTime? parseTime(dynamic v) => v == null ? null : DateTime.tryParse('$v')?.toLocal();

String fmtDT(dynamic v) {
  final d = parseTime(v);
  return d == null ? '—' : _dt.format(d);
}

String fmtHM(dynamic v) {
  final d = parseTime(v);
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
