import 'package:flutter/material.dart';

import '../api.dart';
import '../config.dart';
import '../models.dart';
import '../session.dart';
import 'violations_screen.dart';
import 'widgets.dart';

/// Kiểm kê lệch: quản lý chọn cách xử lý từng món + ghi ý kiến, xác nhận 1 lần → kho thành phẩm đổi theo.
/// Quy tắc: src/lib/production/stocktakeRules.ts (server kiểm tra lại).
class StocktakeReviewBox extends StatefulWidget {
  const StocktakeReviewBox({super.key, required this.task, required this.onChanged});
  final ProductionTask task;
  final ValueChanged<ProductionTask> onChanged;

  @override
  State<StocktakeReviewBox> createState() => _StocktakeReviewBoxState();
}

class _StocktakeReviewBoxState extends State<StocktakeReviewBox> {
  final _pick = <int, String>{};
  final _note = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _submit(List<TaskItem> diffs) async {
    setState(() => _busy = true);
    try {
      final d = await AppScope.of(context).api.patch(
        '/api/production/tasks/${widget.task.id}',
        data: {
          'action': 'resolve_stocktake',
          'lines': [
            for (var i = 0; i < diffs.length; i++)
              {'menuItemId': diffs[i].menuItemId, 'name': diffs[i].name, 'action': _pick[i]},
          ],
          'note': _note.text.trim(),
        },
      );
      if (!mounted) return;
      final warning = '${d['warning'] ?? ''}';
      showSnack(context, warning.isEmpty ? 'Đã xử lý kiểm kê lệch' : 'Đã xử lý. $warning');
      widget.onChanged(ProductionTask((d['task'] as Map).cast<String, dynamic>()));
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  static String _delta(num v) => '${v < 0 ? 'thiếu' : 'thừa'} ${fmtQty(v.abs())}';

  @override
  Widget build(BuildContext context) {
    final t = widget.task;
    final state = t.stocktakeState;
    if (state != 'pending' && state != 'resolved') return const SizedBox.shrink();
    final review = t.stocktakeReview;
    final canResolve = AppScope.of(context).canAssign;
    final pending = state == 'pending';
    return Container(
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Color(pending ? Brand.dangerBgLight : Brand.goodBg),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: Color(pending ? Brand.dangerSoft : Brand.goodSoft)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            stocktakeStateLabels[state]!,
            style: TextStyle(fontWeight: FontWeight.w800, color: Color(pending ? Brand.danger : Brand.good)),
          ),
          if (t.stepLog.isNotEmpty && (t.stepLog.last.note ?? '').isNotEmpty)
            Text('${t.stepLog.last.by} ghi lý do: ${t.stepLog.last.note}'),
          const SizedBox(height: 6),
          if (review != null) ..._resolved(review, canResolve) else ..._form(canResolve),
        ],
      ),
    );
  }

  List<Widget> _resolved(Map<String, dynamic> review, bool canResolve) {
    final lines = [for (final l in (review['lines'] as List? ?? const [])) (l as Map).cast<String, dynamic>()];
    num n(dynamic v) => v as num? ?? 0;
    final lost = lines.where((l) => n(l['delta']) < 0 && l['action'] != 'miscount').toList();
    return [
      for (final l in lines)
        Text('${l['name']}, ${_delta(n(l['delta']))}: ${stocktakeActionLabels[l['action']] ?? l['action']}'),
      const SizedBox(height: 4),
      Text('${review['by']}: ${review['note']}', style: const TextStyle(color: Color(Brand.sub))),
      if (canResolve && lost.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: OutlinedButton.icon(
            onPressed: () async {
              final ok = await createViolation(
                context,
                widget.task,
                content:
                    '${widget.task.title}: thiếu ${lost.map((l) => '${fmtQty(n(l['delta']).abs())} ${l['name']}').join(', ')}',
                amount: lost.fold<num>(0, (a, l) => a - n(l['delta']) * n(l['price'])),
              );
              if (ok && mounted) widget.onChanged(widget.task);
            },
            icon: const Icon(Icons.gavel_outlined, size: 18),
            label: const Text('Ghi vi phạm cho số hàng thiếu'),
          ),
        ),
    ];
  }

  List<Widget> _form(bool canResolve) {
    final diffs = widget.task.items.where((i) => i.countedQty != null && i.countedQty != i.qty).toList();
    if (!canResolve) {
      return [
        for (final d in diffs) Text('${d.name}, ${_delta(d.countedQty! - d.qty)}'),
        const SizedBox(height: 4),
        const Text('Quản lý sẽ xem và xử lý. Kho chưa thay đổi.', style: TextStyle(color: Color(Brand.sub))),
      ];
    }
    final left = diffs.length - _pick.length;
    return [
      for (var i = 0; i < diffs.length; i++)
        Padding(
          padding: const EdgeInsets.only(top: 10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                '${diffs[i].name}, ${_delta(diffs[i].countedQty! - diffs[i].qty)}',
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 4),
              DropdownButtonFormField<String>(
                initialValue: _pick[i],
                isExpanded: true,
                decoration: const InputDecoration(filled: true, fillColor: Colors.white),
                hint: const Text('Chọn cách xử lý'),
                items: [
                  for (final a in stocktakeActionsFor(diffs[i].countedQty! - diffs[i].qty))
                    DropdownMenuItem(value: a, child: Text(stocktakeActionLabels[a]!)),
                ],
                onChanged: _busy ? null : (v) => setState(() => _pick[i] = v!),
              ),
            ],
          ),
        ),
      const SizedBox(height: 12),
      TextField(
        controller: _note,
        minLines: 1,
        maxLines: 3,
        onChanged: (_) => setState(() {}),
        decoration: const InputDecoration(labelText: 'Ý kiến của quản lý *', filled: true, fillColor: Colors.white),
      ),
      const SizedBox(height: 6),
      const Text(
        'Hỏng, vỡ ghi vào sổ huỷ hàng. Mất hoặc nhập thiếu sẽ điều chỉnh tồn kho. Đếm sai thì kho giữ nguyên. '
        'Xác nhận xong không hoàn tác được.',
        style: TextStyle(fontSize: 13, color: Color(Brand.sub)),
      ),
      const SizedBox(height: 8),
      FilledButton(
        onPressed: _busy || left > 0 || _note.text.trim().isEmpty ? null : () => _submit(diffs),
        child: Text(left > 0 ? 'Còn $left món chưa chọn' : 'Xác nhận xử lý'),
      ),
    ];
  }
}
