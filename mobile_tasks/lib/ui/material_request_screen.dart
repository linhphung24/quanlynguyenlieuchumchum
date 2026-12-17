import 'package:flutter/material.dart';

import '../api.dart';
import '../config.dart';
import '../models.dart';
import '../session.dart';
import 'product_picker.dart' show foldVi;
import 'widgets.dart';

/// Nguyên liệu trong danh mục kho (GET /api/production/materials).
class RawMaterial {
  RawMaterial(this.j);
  final Map<String, dynamic> j;
  int get id => (j['Id'] as num).toInt();
  String get code => '${j['Code'] ?? ''}';
  String get name => '${j['Name'] ?? ''}';
  String get category => '${j['Category'] ?? ''}';
  String get unit => '${j['Unit'] ?? ''}';
  num get stock => (j['StockQty'] as num?) ?? 0;
}

class _Line {
  _Line(this.m) : qty = TextEditingController();
  final RawMaterial m;
  final TextEditingController qty;
}

String _fmt(num v) =>
    v == v.roundToDouble() ? v.toInt().toString() : v.toStringAsFixed(2).replaceFirst(RegExp(r'\.?0+$'), '');

/// Báo gọi nguyên liệu: chọn NVL trong danh mục kho + số lượng → việc vào Công việc của Tổ kho (thông báo cho kho).
/// Kho bàn giao xong → người gọi nhận thông báo, chụp ảnh + xác nhận số lượng → phiếu xuất kho chờ kế toán duyệt.
class MaterialRequestScreen extends StatefulWidget {
  const MaterialRequestScreen({super.key});

  @override
  State<MaterialRequestScreen> createState() => _MaterialRequestScreenState();
}

class _MaterialRequestScreenState extends State<MaterialRequestScreen> {
  final List<_Line> _lines = [];
  final _note = TextEditingController();
  int _priority = 1;
  bool _sending = false;

  @override
  void dispose() {
    _note.dispose();
    for (final l in _lines) {
      l.qty.dispose();
    }
    super.dispose();
  }

  Future<void> _add() async {
    final m = await showModalBottomSheet<RawMaterial>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _MaterialSheet(exclude: _lines.map((l) => l.m.id).toSet()),
    );
    if (m != null && mounted) setState(() => _lines.add(_Line(m)));
  }

  Future<void> _submit() async {
    if (_lines.isEmpty) {
      showSnack(context, 'Chọn ít nhất 1 nguyên liệu', error: true);
      return;
    }
    final items = <Map<String, dynamic>>[];
    for (final l in _lines) {
      final q = num.tryParse(l.qty.text.trim().replaceAll(',', '.'));
      if (q == null || q <= 0) {
        showSnack(context, 'Nhập số lượng cho "${l.m.name}"', error: true);
        return;
      }
      items.add({'productId': l.m.id, 'name': l.m.name, 'unit': l.m.unit, 'qty': q});
    }
    setState(() => _sending = true);
    try {
      final d = await AppScope.of(context).api.post(
        '/api/production/tasks',
        data: {'kind': 'material', 'items': items, 'detail': _note.text.trim(), 'priority': _priority},
      );
      if (!mounted) return;
      final code = d is Map && d['task'] is Map ? '${(d['task'] as Map)['Code'] ?? ''}' : '';
      showSnack(context, 'Đã gửi phiếu gọi nguyên liệu $code cho kho');
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() => _sending = false);
        showSnack(context, errorMessage(e), error: true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Gọi nguyên liệu')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: const Color(Brand.cream), borderRadius: BorderRadius.circular(10)),
            child: const Text(
              'Phiếu gọi gửi cho Tổ kho. Kho bàn giao xong bạn sẽ nhận thông báo để chụp ảnh và xác nhận số lượng — '
              'hệ thống tự lập phiếu xuất kho chờ kế toán duyệt.',
              style: TextStyle(color: Color(Brand.brown)),
            ),
          ),
          const SizedBox(height: 16),
          for (var i = 0; i < _lines.length; i++) _lineRow(i),
          OutlinedButton.icon(
            onPressed: _sending ? null : _add,
            style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
            icon: const Icon(Icons.add),
            label: const Text('Thêm nguyên liệu'),
          ),
          const SizedBox(height: 20),
          const Text('Mức ưu tiên', style: TextStyle(fontWeight: FontWeight.w600)),
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            children: [
              for (final p in [1, 2, 3])
                ChoiceChip(
                  label: Text(priorityLabels[p]),
                  selected: _priority == p,
                  onSelected: _sending ? null : (_) => setState(() => _priority = p),
                ),
            ],
          ),
          const SizedBox(height: 16),
          TextField(
            controller: _note,
            enabled: !_sending,
            minLines: 1,
            maxLines: 3,
            decoration: const InputDecoration(
              labelText: 'Ghi chú cho kho',
              hintText: 'vd: làm 20 gato sinh nhật chiều nay',
              border: OutlineInputBorder(),
            ),
          ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
          child: FilledButton.icon(
            onPressed: _sending || _lines.isEmpty ? null : _submit,
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
            icon: _sending
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                  )
                : const Icon(Icons.send),
            label: Text('Gửi kho (${_lines.length})'),
          ),
        ),
      ),
    );
  }

  Widget _lineRow(int i) {
    final l = _lines[i];
    final q = num.tryParse(l.qty.text.trim().replaceAll(',', '.')) ?? 0;
    final over = q > l.m.stock;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(l.m.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                Text(
                  'Tồn kho ${_fmt(l.m.stock)} ${l.m.unit}${over ? ' — gọi nhiều hơn tồn' : ''}',
                  style: TextStyle(fontSize: 12, color: over ? Color(Brand.danger) : Color(Brand.muted)),
                ),
              ],
            ),
          ),
          SizedBox(
            width: 100,
            child: TextField(
              controller: l.qty,
              enabled: !_sending,
              autofocus: l.qty.text.isEmpty,
              textAlign: TextAlign.right,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                isDense: true,
                border: const OutlineInputBorder(),
                hintText: 'SL',
                suffixText: l.m.unit,
              ),
            ),
          ),
          IconButton(
            tooltip: 'Bỏ',
            onPressed: _sending
                ? null
                : () => setState(() {
                    _lines.removeAt(i).qty.dispose();
                  }),
            icon: Icon(Icons.delete_outline, color: Color(Brand.dangerMid)),
          ),
        ],
      ),
    );
  }
}

/// Bảng chọn nguyên liệu (tìm bỏ dấu, hiện tồn kho).
class _MaterialSheet extends StatefulWidget {
  const _MaterialSheet({required this.exclude});
  final Set<int> exclude;

  @override
  State<_MaterialSheet> createState() => _MaterialSheetState();
}

class _MaterialSheetState extends State<_MaterialSheet> {
  List<RawMaterial>? _all;
  String? _error;
  String _q = '';

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_all == null && _error == null) _load();
  }

  Future<void> _load() async {
    try {
      final ApiClient api = AppScope.of(context).api;
      final d = await api.get('/api/production/materials');
      final raw = d is Map ? d['items'] : null;
      if (!mounted) return;
      setState(() {
        _all = (raw is List ? raw : const [])
            .whereType<Map>()
            .map((e) => RawMaterial(e.cast<String, dynamic>()))
            .toList();
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final q = foldVi(_q.trim());
    final list = (_all ?? const <RawMaterial>[])
        .where(
          (m) =>
              !widget.exclude.contains(m.id) && (q.isEmpty || foldVi('${m.code} ${m.name} ${m.category}').contains(q)),
        )
        .take(200)
        .toList();
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.85,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
              child: TextField(
                autofocus: true,
                onChanged: (v) => setState(() => _q = v),
                decoration: const InputDecoration(
                  prefixIcon: Icon(Icons.search),
                  hintText: 'Tìm mã, tên nguyên liệu...',
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
              ),
            ),
            Expanded(
              child: _error != null
                  ? Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(_error!, textAlign: TextAlign.center),
                          TextButton(onPressed: _load, child: const Text('Thử lại')),
                        ],
                      ),
                    )
                  : _all == null
                  ? const Center(child: CircularProgressIndicator())
                  : ListView.separated(
                      itemCount: list.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: (_, i) {
                        final m = list[i];
                        return ListTile(
                          title: Text(m.name),
                          subtitle: Text([m.code, m.category].where((x) => x.isNotEmpty).join(' · ')),
                          trailing: Text(
                            '${_fmt(m.stock)} ${m.unit}',
                            style: TextStyle(color: m.stock <= 0 ? Color(Brand.danger) : Color(Brand.muted)),
                          ),
                          onTap: () => Navigator.pop(context, m),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
