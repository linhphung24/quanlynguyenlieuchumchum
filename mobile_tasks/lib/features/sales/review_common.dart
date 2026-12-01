import 'package:flutter/material.dart';

import 'sales_format.dart';

/// Trạng thái duyệt hóa đơn điện tử của đơn POS (giống `lib/einvoice/review.ts` trên server).
const reviewStateLabels = {
  'awaiting': 'Chờ duyệt',
  'awaiting_replace': 'Chờ duyệt thay thế',
  'publishing': 'Đang phát hành',
  'published': 'Đã xuất',
  'error': 'Lỗi phát hành',
  'skipped': 'Không xuất',
};

/// Các trạng thái cần người duyệt bấm (giống NEEDS_APPROVAL trên web).
const needsApproval = {'awaiting', 'awaiting_replace', 'error'};

/// Chiết khấu từng món từ mức này trở lên → "Cần xem kỹ" (giống HIGH_DISCOUNT trên web).
const highDiscountPercent = 30;

/// Lý do cần xem kỹ trước khi duyệt.
List<String> reviewWarnings(Map<String, dynamic> r) => [
  if (asNum(r['EditCount']) > 0) 'Đã sửa ${asNum(r['EditCount']).toInt()} lần',
  if (r['ManualTransfer'] == true) 'CK xác nhận tay',
  if (asNum(r['MaxDiscountPercent']) >= highDiscountPercent) 'CK ${_pct(r['MaxDiscountPercent'])}%',
  if (asNum(r['DiscountAmount']) > 0) 'Giảm đơn ${fmtMoney(r['DiscountAmount'])}',
];

String _pct(dynamic v) {
  final n = asNum(v);
  return n == n.roundToDouble() ? '${n.toInt()}' : n.toStringAsFixed(1);
}

class ReviewStateChip extends StatelessWidget {
  const ReviewStateChip(this.state, {super.key});
  final String state;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (state) {
      'published' => (Colors.green.shade50, Colors.green.shade800),
      'publishing' => (Colors.blueGrey.shade50, Colors.blueGrey.shade700),
      'error' => (Colors.red.shade50, Colors.red.shade700),
      'skipped' => (Colors.grey.shade200, Colors.grey.shade700),
      _ => (Colors.amber.shade50, Colors.amber.shade900),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(20)),
      child: Text(
        reviewStateLabels[state] ?? state,
        style: TextStyle(color: fg, fontSize: 12, fontWeight: FontWeight.w600),
      ),
    );
  }
}

class WarnChip extends StatelessWidget {
  const WarnChip(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
    decoration: BoxDecoration(color: Colors.red.shade50, borderRadius: BorderRadius.circular(6)),
    child: Text(text, style: TextStyle(color: Colors.red.shade700, fontSize: 11)),
  );
}

/// Hộp nhập lý do (bắt buộc ≥ 3 ký tự). Trả null nếu huỷ.
Future<String?> askReason(BuildContext context, {required String title, String hint = '', String ok = 'Lưu'}) {
  final ctl = TextEditingController();
  return showDialog<String>(
    context: context,
    builder: (c) => StatefulBuilder(
      builder: (c, set) => AlertDialog(
        title: Text(title),
        content: TextField(
          controller: ctl,
          autofocus: true,
          maxLines: 3,
          minLines: 1,
          decoration: InputDecoration(hintText: hint, border: const OutlineInputBorder()),
          onChanged: (_) => set(() {}),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c), child: const Text('Huỷ')),
          FilledButton(
            onPressed: ctl.text.trim().length < 3 ? null : () => Navigator.pop(c, ctl.text.trim()),
            child: Text(ok),
          ),
        ],
      ),
    ),
  );
}

/// Kết quả duyệt nhiều đơn (server trả từng đơn: ok + message).
Future<void> showApproveResults(BuildContext context, List<dynamic> results) {
  final list = results.whereType<Map>().toList();
  final ok = list.where((r) => r['ok'] == true).length;
  return showDialog<void>(
    context: context,
    builder: (c) => AlertDialog(
      title: Text('Đã xử lý $ok/${list.length} đơn'),
      content: SizedBox(
        width: double.maxFinite,
        child: ListView(
          shrinkWrap: true,
          children: [
            for (final r in list)
              ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                leading: Icon(
                  r['ok'] == true ? Icons.check_circle_outline : Icons.error_outline,
                  color: r['ok'] == true ? Colors.green.shade700 : Colors.red.shade700,
                ),
                title: Text('${r['code'] ?? ''}'),
                subtitle: Text('${r['message'] ?? ''}'),
              ),
          ],
        ),
      ),
      actions: [FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Đóng'))],
    ),
  );
}
