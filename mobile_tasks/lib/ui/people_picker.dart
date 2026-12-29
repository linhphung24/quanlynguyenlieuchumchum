import 'package:flutter/material.dart';

import '../config.dart';
import '../models.dart';
import '../session.dart';

/// Tổ + nhân sự để chọn (GET /api/production/workers).
class PeopleData {
  PeopleData(this.groups, this.users, this.workers, this.onShift);
  final List<WorkerGroup> groups;

  /// Mọi người xem được Công việc (gồm nhân viên quầy) — ghi / chốt vi phạm
  final List<String> users;

  /// Người nhận việc được — gọi hỗ trợ
  final List<String> workers;
  final Set<String> onShift;

  static PeopleData? _cache;
  static DateTime? _at;
  static String? _of;

  static Future<PeopleData> load(BuildContext context) async {
    final session = AppScope.of(context);
    // Đổi tài khoản / công ty → không dùng danh sách cũ
    final key = '${session.baseUrl}|${session.user['Username']}';
    if (_cache != null && _of == key && DateTime.now().difference(_at!).inMinutes < 5) return _cache!;
    final d = await session.api.get('/api/production/workers');
    final groups = ((d['groups'] as List?) ?? const [])
        .whereType<Map>()
        .map((g) => WorkerGroup(g.cast<String, dynamic>()))
        .toList();
    final workers = [
      for (final w in (d['workers'] as List? ?? const []))
        if ('${(w as Map)['name'] ?? ''}'.isNotEmpty) '${w['name']}',
    ];
    final users = <String>{
      // Server cũ chưa có `people` → người nhận việc được + thành viên các tổ
      for (final n in (d['people'] as List? ?? const [])) '$n',
      ...workers,
      for (final g in groups) ...g.members,
    }.where((n) => n.isNotEmpty).toList()..sort();
    _at = DateTime.now();
    _of = key;
    return _cache = PeopleData(groups, users, workers, {for (final n in (d['onShift'] as List? ?? const [])) '$n'});
  }
}

const _marks = {
  'a': 'àáạảãâầấậẩẫăằắặẳẵ',
  'e': 'èéẹẻẽêềếệểễ',
  'i': 'ìíịỉĩ',
  'o': 'òóọỏõôồốộổỗơờớợởỡ',
  'u': 'ùúụủũưừứựửữ',
  'y': 'ỳýỵỷỹ',
  'd': 'đ',
};
String _plain(String s) {
  var r = s.toLowerCase();
  _marks.forEach((k, v) {
    for (final c in v.split('')) {
      r = r.replaceAll(c, k);
    }
  });
  return r;
}

/// Mở danh sách chọn nhiều người. Trả null = bỏ qua.
Future<List<String>?> pickPeople(
  BuildContext context, {
  required String title,
  required List<String> selected,
  bool workersOnly = false,
}) => showModalBottomSheet<List<String>>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  builder: (_) => _PeopleSheet(title: title, selected: selected, workersOnly: workersOnly),
);

class _PeopleSheet extends StatefulWidget {
  const _PeopleSheet({required this.title, required this.selected, required this.workersOnly});
  final String title;
  final List<String> selected;
  final bool workersOnly;
  @override
  State<_PeopleSheet> createState() => _PeopleSheetState();
}

class _PeopleSheetState extends State<_PeopleSheet> {
  late final Set<String> _sel = {...widget.selected};
  PeopleData? _data;
  String? _error;
  String _q = '';
  int _group = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final d = await PeopleData.load(context);
      if (mounted) setState(() => _data = d);
    } catch (_) {
      if (mounted) setState(() => _error = 'Không tải được danh sách nhân sự');
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = _data;
    final members = _group == 0 ? null : d?.groups.where((g) => g.id == _group).firstOrNull?.members.toSet();
    final q = _plain(_q.trim());
    final list = <String>{
      if (d != null) ...(widget.workersOnly ? d.workers : d.users),
      ...widget.selected,
    }.where((n) => (members == null || members.contains(n)) && (q.isEmpty || _plain(n).contains(q))).toList();
    int rank(String n) => (d?.onShift.contains(n) ?? false) ? 0 : 1;
    list.sort((a, b) => rank(a) != rank(b) ? rank(a) - rank(b) : a.compareTo(b));
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.75,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
              child: Text(widget.title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: TextField(
                decoration: const InputDecoration(hintText: 'Tìm tên', prefixIcon: Icon(Icons.search)),
                onChanged: (v) => setState(() => _q = v),
              ),
            ),
            if (d != null && d.groups.isNotEmpty)
              SizedBox(
                height: 52,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                  children: [
                    for (final g in [(0, 'Mọi tổ'), for (final g in d.groups) (g.id, g.name)])
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ChoiceChip(
                          label: Text(g.$2),
                          selected: _group == g.$1,
                          onSelected: (_) => setState(() => _group = g.$1),
                        ),
                      ),
                  ],
                ),
              ),
            Expanded(
              child: _error != null
                  ? Center(child: Text(_error!))
                  : d == null
                  ? const Center(child: CircularProgressIndicator())
                  : list.isEmpty
                  ? const Center(
                      child: Text('Không có ai phù hợp', style: TextStyle(color: Color(Brand.muted))),
                    )
                  : ListView(
                      children: [
                        for (final n in list)
                          CheckboxListTile(
                            value: _sel.contains(n),
                            title: Text(n),
                            subtitle: d.onShift.contains(n)
                                ? const Text('Đang trong ca', style: TextStyle(color: Color(Brand.good)))
                                : null,
                            onChanged: (v) => setState(() => v == true ? _sel.add(n) : _sel.remove(n)),
                          ),
                      ],
                    ),
            ),
            Padding(
              padding: const EdgeInsets.all(16),
              child: FilledButton(
                onPressed: () => Navigator.pop(context, _sel.toList()),
                child: Text(_sel.isEmpty ? 'Xong' : 'Chọn ${_sel.length} người'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Thẻ tên người đã chọn + nút thêm.
class PeopleField extends StatelessWidget {
  const PeopleField({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.addLabel = 'Thêm người',
    this.workersOnly = false,
  });
  final String label;
  final List<String> value;
  final ValueChanged<List<String>> onChanged;
  final String addLabel;
  final bool workersOnly;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(label, style: Theme.of(context).textTheme.labelLarge),
      const SizedBox(height: 6),
      Wrap(
        spacing: 6,
        runSpacing: 4,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          for (final n in value)
            InputChip(
              label: Text(n),
              onDeleted: () => onChanged([
                for (final x in value)
                  if (x != n) x,
              ]),
            ),
          OutlinedButton.icon(
            onPressed: () async {
              final r = await pickPeople(context, title: label, selected: value, workersOnly: workersOnly);
              if (r != null) onChanged(r);
            },
            icon: const Icon(Icons.person_add_alt, size: 18),
            label: Text(addLabel),
          ),
        ],
      ),
    ],
  );
}
