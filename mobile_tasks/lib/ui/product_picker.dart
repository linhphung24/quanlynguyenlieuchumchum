import 'package:flutter/material.dart';

import '../api.dart';
import '../config.dart';
import '../models.dart';
import '../session.dart';

/// Danh sách sản phẩm (Menu bán) giữ 5 phút trong app để mở chọn nhanh.
List<MenuItem>? _cache;
DateTime? _cacheAt;

Future<List<MenuItem>> loadMenuItems(ApiClient api, {bool force = false}) async {
  if (!force && _cache != null && _cacheAt != null && DateTime.now().difference(_cacheAt!).inMinutes < 5) {
    return _cache!;
  }
  dynamic d;
  try {
    d = await api.get('/api/production/menu-items');
  } on ApiException catch (e) {
    // Server chưa có route mới (404) → dùng danh sách Menu bán của POS (có từ trước, chỉ cần đăng nhập)
    if (e.status != 404 && e.status != 403) rethrow;
    d = await api.get('/api/pos/menu', query: {'onlyActive': 'true'});
  }
  final raw = d is Map ? d['items'] : null;
  if (raw is! List) throw ApiException('Server trả danh sách sản phẩm không hợp lệ');
  _cache = raw
      .whereType<Map>()
      .map((e) => MenuItem(e.cast<String, dynamic>()))
      .where((m) => m.id > 0 && m.name.isNotEmpty)
      .toList();
  _cacheAt = DateTime.now();
  return _cache!;
}

/// Bỏ dấu tiếng Việt để tìm "banh bong lan" ra "Bánh bông lan".
String foldVi(String s) {
  const from = 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ';
  const to = 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd';
  final lower = s.toLowerCase();
  final b = StringBuffer();
  for (final ch in lower.split('')) {
    final i = from.indexOf(ch);
    b.write(i >= 0 ? to[i] : ch);
  }
  return b.toString();
}

/// Mở bảng chọn sản phẩm. Trả món được chọn (null = huỷ).
Future<MenuItem?> pickMenuItem(BuildContext context, {bool showPrice = false}) => showModalBottomSheet<MenuItem>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  builder: (_) => _ProductSheet(showPrice: showPrice),
);

class _ProductSheet extends StatefulWidget {
  const _ProductSheet({required this.showPrice});
  final bool showPrice;

  @override
  State<_ProductSheet> createState() => _ProductSheetState();
}

class _ProductSheetState extends State<_ProductSheet> {
  List<MenuItem>? _items;
  String? _error;
  String _q = '';
  String? _cat;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load({bool force = false}) async {
    try {
      final list = await loadMenuItems(AppScope.of(context).api, force: force);
      if (mounted) {
        setState(() {
          _items = list;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final all = _items ?? const <MenuItem>[];
    final cats = <String>{for (final m in all) m.category}.where((c) => c.isNotEmpty).toList();
    final q = foldVi(_q.trim());
    final shown = all.where((m) {
      if (_cat != null && m.category != _cat) return false;
      if (q.isEmpty) return true;
      return foldVi('${m.name} ${m.code}').contains(q);
    }).toList();

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.85,
      maxChildSize: 0.95,
      builder: (_, scroll) => Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 8, 4),
            child: Row(
              children: [
                const Expanded(
                  child: Text('Chọn sản phẩm', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                ),
                IconButton(tooltip: 'Tải lại', onPressed: () => _load(force: true), icon: const Icon(Icons.refresh)),
                IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.close)),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: TextField(
              autofocus: true,
              onChanged: (v) => setState(() => _q = v),
              decoration: const InputDecoration(
                hintText: 'Tìm tên hoặc mã sản phẩm',
                prefixIcon: Icon(Icons.search),
                border: OutlineInputBorder(),
                isDense: true,
              ),
            ),
          ),
          if (cats.length > 1)
            SizedBox(
              height: 48,
              child: ListView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                children: [
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    child: ChoiceChip(
                      label: const Text('Tất cả'),
                      selected: _cat == null,
                      onSelected: (_) => setState(() => _cat = null),
                    ),
                  ),
                  for (final c in cats)
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      child: ChoiceChip(
                        label: Text(c),
                        selected: _cat == c,
                        onSelected: (_) => setState(() => _cat = _cat == c ? null : c),
                      ),
                    ),
                ],
              ),
            ),
          const Divider(height: 1),
          Expanded(
            child: _items == null
                ? Center(
                    child: _error == null
                        ? const CircularProgressIndicator()
                        : Padding(
                            padding: const EdgeInsets.all(24),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  'Không tải được menu: $_error',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(color: Color(Brand.danger)),
                                ),
                                const SizedBox(height: 12),
                                OutlinedButton.icon(
                                  onPressed: () {
                                    setState(() => _error = null);
                                    _load(force: true);
                                  },
                                  icon: const Icon(Icons.refresh),
                                  label: const Text('Thử lại'),
                                ),
                              ],
                            ),
                          ),
                  )
                : shown.isEmpty
                ? const Center(
                    child: Text('Không có sản phẩm phù hợp', style: TextStyle(color: Color(Brand.muted))),
                  )
                : ListView.separated(
                    controller: scroll,
                    itemCount: shown.length,
                    separatorBuilder: (_, _) => const Divider(height: 1, indent: 16),
                    itemBuilder: (_, i) {
                      final m = shown[i];
                      return ListTile(
                        title: Text(m.name),
                        subtitle: Text(
                          [m.category, if (m.unit.isNotEmpty) m.unit, if (m.code.isNotEmpty) m.code].join(' · '),
                          style: const TextStyle(fontSize: 12),
                        ),
                        trailing: widget.showPrice && m.price > 0
                            ? Text(
                                fmtMoney(m.price),
                                style: const TextStyle(fontWeight: FontWeight.w600, color: Color(Brand.brown)),
                              )
                            : null,
                        onTap: () => Navigator.pop(context, m),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

/// 350000 → "350k", 1250000 → "1.250k"
String fmtMoney(num v) {
  final k = v >= 0 ? (v / 1000 - 1e-9).ceil() : -((-v / 1000 - 1e-9).ceil());
  final s = k.toString().replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => '.');
  return '${s}k';
}
