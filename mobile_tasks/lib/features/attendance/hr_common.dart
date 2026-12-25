import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../api.dart';
import '../../config.dart';
import '../sales/sales_format.dart';
import 'attendance_screen.dart';
import 'hr_contracts_screen.dart';
import 'hr_payslips_screen.dart';
import 'hr_requests_screen.dart';

// Dùng chung cho các màn Nhân sự (bố cục theo app HappyTime: đầu trang nâu, thẻ trắng bo tròn, nút chính nâu đậm).

/// Nền nâu đầu trang (cùng màu nền icon app).
const hrHeaderColor = Color(0xFF351500);
const hrBrand = Color(Brand.orange);
const hrBg = Color(Brand.bg);

final hrDm = DateFormat('dd/MM');
final hrDmy = DateFormat('dd/MM/yyyy');
final hrYmd = DateFormat('yyyy-MM-dd');
final hrHm = DateFormat('HH:mm');

String hrDate(String? ymd) {
  final d = DateTime.tryParse(ymd ?? '');
  return d == null ? '' : hrDm.format(d);
}

/// 1 → "1", 1.5 → "1,5"
String hrNum(num v) =>
    v == v.roundToDouble() ? '${v.toInt()}' : v.toStringAsFixed(2).replaceAll(RegExp(r'0+$'), '').replaceAll('.', ',');

String hrHours(int minutes) {
  if (minutes <= 0) return '0';
  return hrNum((minutes / 60 * 100).round() / 100);
}

String hrApiError(Object e) =>
    e is ApiException && e.status == 404 ? 'Server chưa hỗ trợ tính năng này, cần cập nhật server' : errorMessage(e);

List<Map<String, dynamic>> hrList(dynamic v) => [
  for (final x in (v as List? ?? const [])) (x as Map).cast<String, dynamic>(),
];

/// Thanh tiêu đề nâu + logo tiệm ở góc phải (giống các màn con của HappyTime).
PreferredSizeWidget hrAppBar(String title, {List<Widget>? actions, PreferredSizeWidget? bottom}) => AppBar(
  backgroundColor: hrHeaderColor,
  foregroundColor: Colors.white,
  title: Text(
    title,
    style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700),
  ),
  actions: [
    ...?actions,
    Padding(
      padding: const EdgeInsets.only(right: 12, left: 4),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(6),
        child: Image.asset('assets/icon/app_icon.png', width: 34, height: 34),
      ),
    ),
  ],
  bottom: bottom,
);

/// TabBar nền trắng dưới thanh nâu (gạch chân cam).
PreferredSizeWidget hrTabBar(List<String> tabs) => PreferredSize(
  preferredSize: const Size.fromHeight(48),
  child: Material(
    color: Colors.white,
    child: TabBar(
      isScrollable: true,
      tabAlignment: TabAlignment.start,
      labelColor: const Color(Brand.brown),
      unselectedLabelColor: Color(Brand.muted),
      indicatorColor: hrBrand,
      indicatorWeight: 3,
      labelStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
      tabs: [for (final t in tabs) Tab(text: t)],
    ),
  ),
);

/// Thẻ trắng bo tròn.
class HrCard extends StatelessWidget {
  const HrCard({super.key, required this.child, this.padding = const EdgeInsets.all(16), this.onTap});
  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Material(
    color: Colors.white,
    borderRadius: BorderRadius.circular(20),
    clipBehavior: Clip.antiAlias,
    child: InkWell(
      onTap: onTap,
      child: Padding(padding: padding, child: child),
    ),
  );
}

/// Ô ứng dụng: icon trên nền màu nhạt + nhãn (lưới "Ứng dụng").
class HrAppIcon extends StatelessWidget {
  const HrAppIcon({super.key, required this.icon, required this.label, this.onTap, this.badge = 0});
  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final int badge;

  @override
  Widget build(BuildContext context) => InkWell(
    borderRadius: BorderRadius.circular(14),
    onTap: onTap,
    child: Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Badge(
            isLabelVisible: badge > 0,
            label: Text(badge > 99 ? '99+' : '$badge'),
            child: Container(
              width: 56,
              height: 56,
              decoration: BoxDecoration(color: const Color(Brand.warnBg), borderRadius: BorderRadius.circular(16)),
              child: Icon(icon, color: const Color(Brand.warn), size: 28),
            ),
          ),
          const SizedBox(height: 8),
          Text(
            label,
            maxLines: 2,
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w500, height: 1.2),
          ),
        ],
      ),
    ),
  );
}

/// Ô số liệu xám nhạt (Tổng đơn / Đã duyệt...).
class HrStatBox extends StatelessWidget {
  const HrStatBox({super.key, required this.value, required this.label, this.color, this.onTap});
  final String value;
  final String label;
  final Color? color;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Expanded(
    child: Material(
      color: const Color(Brand.surface50),
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 4),
          child: Column(
            children: [
              Text(
                value,
                style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: color ?? const Color(Brand.brown)),
              ),
              const SizedBox(height: 2),
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

/// Trạng thái trống (thư mục rỗng).
class HrEmpty extends StatelessWidget {
  const HrEmpty(this.text, {super.key, this.icon = Icons.folder_open_rounded});
  final String text;
  final IconData icon;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 56, horizontal: 24),
    child: Column(
      children: [
        Container(
          width: 88,
          height: 88,
          decoration: BoxDecoration(color: const Color(Brand.warnBg), borderRadius: BorderRadius.circular(44)),
          child: Icon(icon, size: 44, color: const Color(Brand.warn)),
        ),
        const SizedBox(height: 16),
        Text(
          text,
          textAlign: TextAlign.center,
          style: const TextStyle(color: Color(Brand.muted), fontSize: 15),
        ),
      ],
    ),
  );
}

Widget hrErrorView(String msg, VoidCallback retry) => ListView(
  padding: const EdgeInsets.all(24),
  children: [
    Text(msg, style: TextStyle(color: Color(Brand.danger))),
    const SizedBox(height: 8),
    Align(
      alignment: Alignment.centerLeft,
      child: OutlinedButton(onPressed: retry, child: const Text('Thử lại')),
    ),
  ],
);

/// Nút chính to ở đáy màn (Gửi đơn...).
Widget hrBottomButton({required String label, required VoidCallback? onPressed, bool busy = false}) => SafeArea(
  top: false,
  child: Padding(
    padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
    child: FilledButton(
      onPressed: busy ? null : onPressed,
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(54),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        textStyle: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
      ),
      child: busy
          ? const SizedBox(
              width: 22,
              height: 22,
              child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white),
            )
          : Text(label),
    ),
  ),
);

/// Mở đúng màn Nhân sự theo thông báo đẩy / ô Dashboard: attendance | requests | approvals | payslip | contracts.
Future<void> openHrTarget(BuildContext context, String? tab) {
  final Widget screen = switch (tab) {
    'requests' => const RequestsScreen(),
    'approvals' => const RequestsScreen(initialTab: 'approve'),
    'payslip' => const PayslipsScreen(),
    'contracts' => const ExpiringContractsScreen(),
    _ => const AttendanceScreen(),
  };
  return Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen));
}

/// Chọn tháng (lưới 12 tháng + đổi năm).
Future<DateTime?> pickMonth(BuildContext context, DateTime initial) {
  var year = initial.year;
  return showDialog<DateTime>(
    context: context,
    builder: (c) => StatefulBuilder(
      builder: (c, set) => AlertDialog(
        titlePadding: const EdgeInsets.fromLTRB(8, 12, 8, 0),
        title: Row(
          children: [
            IconButton(icon: const Icon(Icons.chevron_left), onPressed: () => set(() => year--)),
            Expanded(child: Text('Năm $year', textAlign: TextAlign.center)),
            IconButton(icon: const Icon(Icons.chevron_right), onPressed: () => set(() => year++)),
          ],
        ),
        content: SizedBox(
          width: 300,
          child: GridView.count(
            shrinkWrap: true,
            crossAxisCount: 3,
            childAspectRatio: 2,
            mainAxisSpacing: 8,
            crossAxisSpacing: 8,
            children: [
              for (var m = 1; m <= 12; m++)
                OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    backgroundColor: year == initial.year && m == initial.month ? const Color(Brand.brown) : null,
                    foregroundColor: year == initial.year && m == initial.month ? Colors.white : null,
                    padding: EdgeInsets.zero,
                  ),
                  onPressed: () => Navigator.pop(c, DateTime(year, m)),
                  child: Text('Th $m'),
                ),
            ],
          ),
        ),
      ),
    ),
  );
}

/// Số trong JSON → int.
int hrInt(dynamic v) => asNum(v).toInt();
