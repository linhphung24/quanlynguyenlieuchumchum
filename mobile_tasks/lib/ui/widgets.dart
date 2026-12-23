import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../config.dart';
import '../models.dart';

final _hm = DateFormat('HH:mm', 'vi');
final _dm = DateFormat('dd/MM', 'vi');
final _wd = DateFormat('EEE dd/MM', 'vi');

DateTime _day(DateTime d) => DateTime(d.year, d.month, d.day);

/// "Hôm nay 14:30", "Mai 09:00", "T6 21/11 08:00"
String fmtDue(DateTime? d) {
  if (d == null) return 'Chưa hẹn giờ';
  final diff = _day(d).difference(_day(DateTime.now())).inDays;
  final time = _hm.format(d);
  if (diff == 0) return 'Hôm nay $time';
  if (diff == 1) return 'Mai $time';
  if (diff == -1) return 'Hôm qua $time';
  return '${_wd.format(d)} $time';
}

String fmtDateTime(DateTime? d) => d == null ? '' : '${_dm.format(d)} ${_hm.format(d)}';

/// Còn bao lâu tới giờ nhận: "còn 2 giờ 15 phút" / "trễ 30 phút".
String fmtCountdown(DateTime? d) {
  if (d == null) return '';
  final diff = d.difference(DateTime.now());
  final late = diff.isNegative;
  final m = diff.inMinutes.abs();
  final text = m >= 1440
      ? '${m ~/ 1440} ngày ${(m % 1440) ~/ 60} giờ'
      : m >= 60
      ? '${m ~/ 60} giờ ${m % 60} phút'
      : '$m phút';
  return late ? 'trễ $text' : 'còn $text';
}

String fmtQty(num q) => q == q.roundToDouble() ? q.toInt().toString() : q.toString();

/// "5 hộp Crep sầu"
String fmtItem(TaskItem i) => '${fmtQty(i.qty)}${(i.unit ?? '').isEmpty ? ' ×' : ' ${i.unit}'} ${i.name}';

/// Màu theo mức ưu tiên: Gấp đỏ, Cao cam, Bình thường xám, Thấp xám nhạt.
(Color fg, Color bg) priorityColors(int p) => switch (p) {
  >= 3 => (Color(Brand.danger), Color(Brand.dangerBgLight)),
  2 => (const Color(Brand.warn), const Color(Brand.warnBg)),
  0 => (Color(Brand.sub), Color(Brand.surface100)),
  _ => (const Color(Brand.sub), const Color(Brand.surface100)),
};

/// Nhãn ưu tiên. Mặc định ẩn mức "Bình thường" để thẻ gọn ([showNormal] = true để luôn hiện).
class PriorityChip extends StatelessWidget {
  const PriorityChip(this.priority, {super.key, this.showNormal = false});
  final int priority;
  final bool showNormal;

  @override
  Widget build(BuildContext context) {
    if (priority == 1 && !showNormal) return const SizedBox.shrink();
    final (fg, bg) = priorityColors(priority);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(20)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (priority >= 2) ...[
            Icon(priority >= 3 ? Icons.priority_high : Icons.arrow_upward, size: 13, color: fg),
            const SizedBox(width: 2),
          ],
          Text(
            priorityLabels[priority.clamp(0, 3)],
            style: TextStyle(color: fg, fontSize: 12, fontWeight: FontWeight.w700),
          ),
        ],
      ),
    );
  }
}

class StatusChip extends StatelessWidget {
  const StatusChip(this.task, {super.key});
  final ProductionTask task;

  @override
  Widget build(BuildContext context) {
    final (Color fg, Color bg) = switch (task.status) {
      'doing' => (const Color(Brand.warn), const Color(Brand.warnBg)),
      'done' => (Color(Brand.good), Color(Brand.goodBg)),
      'received' => (Color(Brand.good), Color(Brand.goodBg)),
      'delivered' => (Color(Brand.sub), Color(Brand.surface100)),
      'cancelled' => (Color(Brand.sub), Color(Brand.line)),
      _ => (const Color(Brand.sub), const Color(Brand.surface100)),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(20)),
      child: Text(
        task.steps.isEmpty ? (taskStatusLabels[task.status] ?? task.status) : task.currentStepLabel,
        style: TextStyle(color: fg, fontSize: 12, fontWeight: FontWeight.w600),
      ),
    );
  }
}

class KindChip extends StatelessWidget {
  const KindChip(this.task, {super.key});
  final ProductionTask task;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Icon(
        task.isOrder
            ? Icons.receipt_long_outlined
            : task.isWholesale
            ? Icons.local_shipping_outlined
            : task.kind == 'ready'
            ? Icons.cake_outlined
            : task.kind == 'waste'
            ? Icons.delete_sweep_outlined
            : task.kind == 'material'
            ? Icons.inventory_2_outlined
            : task.kind == 'stocktake'
            ? Icons.fact_check_outlined
            : Icons.bakery_dining_outlined,
        size: 14,
        color: task.kind == 'waste' ? Color(Brand.danger) : Color(Brand.muted),
      ),
      const SizedBox(width: 4),
      Text(
        taskKindLabels[task.kind] ?? task.kind,
        style: TextStyle(fontSize: 12, color: task.kind == 'waste' ? Color(Brand.danger) : Color(Brand.muted)),
      ),
    ],
  );
}

/// Ảnh từ server, bấm để xem toàn màn hình.
class NetPhoto extends StatelessWidget {
  const NetPhoto({super.key, required this.url, this.size = 96});
  final String url;
  final double size;

  @override
  Widget build(BuildContext context) => GestureDetector(
    onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => PhotoViewer(url: url))),
    child: ClipRRect(
      borderRadius: BorderRadius.circular(8),
      child: CachedNetworkImage(
        imageUrl: url,
        width: size,
        height: size,
        fit: BoxFit.cover,
        placeholder: (_, _) => Container(width: size, height: size, color: Color(Brand.line)),
        errorWidget: (_, _, _) => Container(
          width: size,
          height: size,
          color: Color(Brand.line),
          child: const Icon(Icons.broken_image_outlined),
        ),
      ),
    ),
  );
}

class PhotoViewer extends StatelessWidget {
  const PhotoViewer({super.key, required this.url});
  final String url;

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Colors.black,
    appBar: AppBar(backgroundColor: Colors.black, foregroundColor: Colors.white),
    body: Center(
      child: InteractiveViewer(
        maxScale: 5,
        child: CachedNetworkImage(imageUrl: url, fit: BoxFit.contain),
      ),
    ),
  );
}

void showSnack(BuildContext context, String text, {bool error = false}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: Text(text),
        backgroundColor: error ? Color(Brand.danger) : null,
        behavior: SnackBarBehavior.floating,
      ),
    );
}

/// Thanh tiến độ quy trình: mỗi đoạn = 1 bước, tô cam bước đã làm + "2/4 · Gato đã xong, tiếp: Cửa hàng đã nhận".
class StepProgress extends StatelessWidget {
  const StepProgress(this.task, {super.key});
  final ProductionTask task;

  @override
  Widget build(BuildContext context) {
    final steps = task.steps;
    final next = task.nextSteps;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            for (var i = 0; i < steps.length; i++)
              if (!steps[i].notApplicable) ...[
                if (i > 0) const SizedBox(width: 3),
                Expanded(
                  child: Container(
                    height: 4,
                    decoration: BoxDecoration(
                      color: i <= task.stepIndex ? const Color(Brand.orange) : Color(Brand.line),
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                ),
              ],
          ],
        ),
        const SizedBox(height: 4),
        Text(
          '${steps.take(task.stepIndex + 1).where((s) => !s.notApplicable).length}/${steps.where((s) => !s.notApplicable).length} · ${task.currentStepLabel}${next.isNotEmpty ? ', tiếp: ${next.first.label}' : ''}',
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
        ),
      ],
    );
  }
}
