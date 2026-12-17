import 'package:flutter/material.dart';

import '../api.dart';
import '../config.dart';
import '../models.dart';
import '../session.dart';
import 'product_picker.dart' show foldVi;
import 'widgets.dart';

/// Món Menu bán kèm tồn kho thành phẩm tại kho đi (GET /api/production/menu-items?stockOf=).
class _StockItem {
  _StockItem(this.j);
  final Map<String, dynamic> j;
  int get id => (j['id'] as num).toInt();
  String get code => '${j['code'] ?? ''}';
  String get name => '${j['name'] ?? ''}';
  String get category => '${j['category'] ?? ''}';
  String get unit => '${j['unit'] ?? ''}';
  num get stock => (j['stock'] as num?) ?? 0;
}

class _Line {
  _Line(this.m, {num? qty}) : qty = TextEditingController(text: qty == null || qty <= 0 ? '' : _fmt(qty));
  final _StockItem m;
  final TextEditingController qty;
}

String _fmt(num v) =>
    v == v.roundToDouble() ? v.toInt().toString() : v.toStringAsFixed(2).replaceFirst(RegExp(r'\.?0+$'), '');

/// Chuyển hàng giữa các kho (xưởng → cửa hàng, cửa hàng ↔ cửa hàng) — KHÔNG giấy tờ:
/// tạo việc "Chuyển hàng", kho đi soạn + giao (trừ kho), cửa hàng nhận chụp ảnh + đếm số thực nhận (cộng kho).
/// Lệch → việc được đánh dấu và báo quản lý xử lý. Biên bản in được trên web khi cần.
class TransferScreen extends StatefulWidget {
  const TransferScreen({super.key});

  @override
  State<TransferScreen> createState() => _TransferScreenState();
}

class _TransferScreenState extends State<TransferScreen> {
  final List<_Line> _lines = [];
  final _note = TextEditingController();
  int? _from;
  int? _to;
  List<_StockItem>? _items;
  String? _error;
  bool _sending = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_from != null) return;
    final s = AppScope.of(context);
    final stores = s.stores;
    final prod = stores.where((x) => x.isProduction).toList();
    _from = prod.isNotEmpty ? prod.first.id : s.storeId ?? (stores.isNotEmpty ? stores.first.id : null);
    final cur = s.currentStore;
    final shops = stores.where((x) => !x.isProduction && x.id != _from).toList();
    _to = cur != null && !cur.isProduction && cur.id != _from ? cur.id : (shops.isNotEmpty ? shops.first.id : null);
    _load();
  }

  @override
  void dispose() {
    _note.dispose();
    for (final l in _lines) {
      l.qty.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    final from = _from;
    if (from == null) return;
    setState(() {
      _items = null;
      _error = null;
    });
    try {
      final d = await AppScope.of(context).api.get('/api/production/menu-items', query: {'stockOf': '$from'});
      final raw = d is Map ? d['items'] : null;
      if (!mounted || from != _from) return;
      final list = (raw is List ? raw : const [])
          .whereType<Map>()
          .map((e) => _StockItem(e.cast<String, dynamic>()))
          .toList();
      setState(() {
        _items = list;
        // Đổi kho đi → cập nhật tồn của các dòng đã chọn
        final byId = {for (final i in list) i.id: i};
        for (var k = 0; k < _lines.length; k++) {
          final n = byId[_lines[k].m.id];
          if (n != null) _lines[k] = _Line(n, qty: num.tryParse(_lines[k].qty.text.replaceAll(',', '.')));
        }
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    }
  }

  Future<void> _add() async {
    final all = _items;
    if (all == null) return;
    final m = await showModalBottomSheet<_StockItem>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _ItemSheet(items: all, exclude: _lines.map((l) => l.m.id).toSet()),
    );
    if (m != null && mounted) setState(() => _lines.add(_Line(m)));
  }

  void _addAllInStock() {
    final have = _lines.map((l) => l.m.id).toSet();
    final add = (_items ?? const <_StockItem>[]).where((i) => i.stock > 0 && !have.contains(i.id)).toList();
    if (add.isEmpty) {
      showSnack(context, 'Kho đi không còn món nào có tồn');
      return;
    }
    setState(() => _lines.addAll(add.map((i) => _Line(i, qty: i.stock))));
  }

  Future<void> _submit() async {
    if (_from == null || _to == null || _from == _to) {
      showSnack(context, 'Chọn kho đi và kho đến khác nhau', error: true);
      return;
    }
    if (_lines.isEmpty) {
      showSnack(context, 'Chọn ít nhất 1 món', error: true);
      return;
    }
    final items = <Map<String, dynamic>>[];
    for (final l in _lines) {
      final q = num.tryParse(l.qty.text.trim().replaceAll(',', '.'));
      if (q == null || q <= 0) {
        showSnack(context, 'Nhập số lượng cho "${l.m.name}"', error: true);
        return;
      }
      items.add({'menuItemId': l.m.id, 'name': l.m.name, 'unit': l.m.unit, 'qty': q});
    }
    final over = _lines.where((l) => (num.tryParse(l.qty.text.replaceAll(',', '.')) ?? 0) > l.m.stock).toList();
    if (over.isNotEmpty) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: const Text('Chuyển nhiều hơn tồn kho?'),
          content: Text(
            '${over.map((l) => l.m.name).join(', ')} đang chuyển nhiều hơn tồn kho đi theo dữ liệu. '
            'Vẫn tạo việc chuyển hàng?',
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Xem lại')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Vẫn chuyển')),
          ],
        ),
      );
      if (ok != true || !mounted) return;
    }
    setState(() => _sending = true);
    try {
      final d = await AppScope.of(context).api.post(
        '/api/production/tasks',
        data: {'kind': 'transfer', 'fromStoreId': _from, 'storeId': _to, 'items': items, 'detail': _note.text.trim()},
      );
      if (!mounted) return;
      final code = d is Map && d['task'] is Map ? '${(d['task'] as Map)['Code'] ?? ''}' : '';
      showSnack(context, 'Đã tạo việc chuyển hàng $code');
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() => _sending = false);
        showSnack(context, errorMessage(e), error: true);
      }
    }
  }

  Widget _storeDropdown(String label, int? value, List<StoreBrief> options, ValueChanged<int?> onChanged) {
    return DropdownButtonFormField<int>(
      initialValue: value,
      isExpanded: true,
      decoration: InputDecoration(labelText: label, border: const OutlineInputBorder(), isDense: true),
      items: [
        for (final st in options)
          DropdownMenuItem(
            value: st.id,
            child: Text(st.isProduction ? '${st.name} (xưởng)' : st.name, overflow: TextOverflow.ellipsis),
          ),
      ],
      onChanged: _sending ? null : onChanged,
    );
  }

  @override
  Widget build(BuildContext context) {
    final stores = AppScope.of(context).stores;
    final toOptions = stores.where((x) => !x.isProduction && x.id != _from).toList();
    return Scaffold(
      appBar: AppBar(title: const Text('Chuyển hàng')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: const Color(Brand.cream), borderRadius: BorderRadius.circular(10)),
            child: const Text(
              'Không cần giấy tờ: kho đi soạn và giao hàng trên app (trừ kho), cửa hàng nhận chụp ảnh + đếm số thực nhận '
              '(cộng kho). Nhận lệch sẽ được đánh dấu và báo quản lý.',
              style: TextStyle(color: Color(Brand.brown)),
            ),
          ),
          const SizedBox(height: 16),
          _storeDropdown('Kho đi', _from, stores, (v) {
            if (v == null || v == _from) return;
            setState(() {
              _from = v;
              if (_to == v) _to = null;
            });
            _load();
          }),
          const SizedBox(height: 12),
          _storeDropdown(
            'Kho đến (cửa hàng)',
            toOptions.any((x) => x.id == _to) ? _to : null,
            toOptions,
            (v) => setState(() => _to = v),
          ),
          const SizedBox(height: 16),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Row(
                children: [
                  Expanded(
                    child: Text(_error!, style: TextStyle(color: Color(Brand.danger))),
                  ),
                  TextButton(onPressed: _load, child: const Text('Thử lại')),
                ],
              ),
            ),
          for (var i = 0; i < _lines.length; i++) _lineRow(i),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _sending || _items == null ? null : _add,
                  style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                  icon: _items == null && _error == null
                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Icon(Icons.add),
                  label: const Text('Thêm món'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _sending || _items == null ? null : _addAllInStock,
                  style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                  icon: const Icon(Icons.playlist_add),
                  label: const Text('Mọi món còn tồn'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          TextField(
            controller: _note,
            enabled: !_sending,
            minLines: 1,
            maxLines: 3,
            decoration: const InputDecoration(labelText: 'Ghi chú', border: OutlineInputBorder()),
          ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
          child: FilledButton.icon(
            onPressed: _sending || _lines.isEmpty || _to == null ? null : _submit,
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
            icon: _sending
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                  )
                : const Icon(Icons.local_shipping_outlined),
            label: Text('Tạo việc chuyển hàng (${_lines.length})'),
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
                  'Tồn kho đi ${_fmt(l.m.stock)} ${l.m.unit}${over ? ' — nhiều hơn tồn' : ''}',
                  style: TextStyle(fontSize: 12, color: over ? Color(Brand.danger) : Color(Brand.muted)),
                ),
              ],
            ),
          ),
          if (l.m.stock > 0)
            TextButton(
              onPressed: _sending ? null : () => setState(() => l.qty.text = _fmt(l.m.stock)),
              child: const Text('Hết'),
            ),
          SizedBox(
            width: 90,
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

/// Bảng chọn món (tìm bỏ dấu, món còn tồn lên trước).
class _ItemSheet extends StatefulWidget {
  const _ItemSheet({required this.items, required this.exclude});
  final List<_StockItem> items;
  final Set<int> exclude;

  @override
  State<_ItemSheet> createState() => _ItemSheetState();
}

class _ItemSheetState extends State<_ItemSheet> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final q = foldVi(_q.trim());
    final list =
        widget.items
            .where(
              (m) =>
                  !widget.exclude.contains(m.id) &&
                  (q.isEmpty || foldVi('${m.code} ${m.name} ${m.category}').contains(q)),
            )
            .toList()
          ..sort((a, b) => (b.stock > 0 ? 1 : 0) - (a.stock > 0 ? 1 : 0));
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
                  hintText: 'Tìm mã, tên món...',
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
              ),
            ),
            Expanded(
              child: ListView.separated(
                itemCount: list.length > 200 ? 200 : list.length,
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
