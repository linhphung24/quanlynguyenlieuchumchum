import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../api.dart';
import '../config.dart';
import '../models.dart';
import '../session.dart';
import 'task_detail_screen.dart';
import 'widgets.dart';

/// Vi phạm theo công việc được giao (server: src/lib/production/violations.ts).
/// Quản lý ghi vi phạm trên việc → mặc định lỗi thuộc TỔ của việc. Mọi người "Phản ánh" (bình luận + chỉ ra tổ / nhân sự khác)
/// cho tới khi quản lý "Chốt lỗi" cho 1 tổ hoặc 1 nhân sự.

final _money = NumberFormat.decimalPattern('vi');
String _vnd(num? v) => v == null || v == 0 ? '' : '${_money.format(v >= 0 ? (v - 1e-6).ceil() : -((-v - 1e-6).ceil()))}đ';
DateTime? _dt(dynamic v) => v == null ? null : DateTime.tryParse('$v')?.toLocal();

class Violation {
  Violation(this.j);
  final Map<String, dynamic> j;
  int get id => (j['Id'] as num).toInt();
  int get taskId => (j['TaskId'] as num).toInt();
  String get taskCode => '${j['TaskCode'] ?? ''}';
  String get taskTitle => '${j['TaskTitle'] ?? ''}';
  String get content => '${j['Content'] ?? ''}';
  num? get penalty => j['Penalty'] as num?;
  String? get groupName => j['GroupName'] as String?;
  String get status => '${j['Status'] ?? 'open'}';
  String get statusLabel => '${j['StatusLabel'] ?? status}';
  bool get isActive => status == 'open' || status == 'disputed';
  String? get responsibleType => j['ResponsibleType'] as String?;
  String? get responsibleGroupName => j['ResponsibleGroupName'] as String?;
  String? get responsibleUser => j['ResponsibleUser'] as String?;
  String get responsible => responsibleType == 'user'
      ? (responsibleUser ?? '')
      : responsibleGroupName != null
      ? 'Tổ $responsibleGroupName'
      : '';
  String? get resolveNote => j['ResolveNote'] as String?;
  String? get resolvedBy => j['ResolvedBy'] as String?;
  DateTime? get resolvedAt => _dt(j['ResolvedAt']);
  String get createdBy => '${j['CreatedBy'] ?? ''}';
  DateTime? get createdAt => _dt(j['CreatedAt']);
  int get commentCount => (j['CommentCount'] as num?)?.toInt() ?? 0;
}

class ViolationComment {
  ViolationComment(this.j);
  final Map<String, dynamic> j;
  String get user => '${j['UserName'] ?? ''}';
  String get body => '${j['Body'] ?? ''}';
  bool get isSystem => j['IsSystem'] == true;
  DateTime? get createdAt => _dt(j['CreatedAt']);
  String get suggest => j['SuggestType'] == 'group'
      ? 'Tổ ${j['SuggestGroupName'] ?? ''}'
      : j['SuggestType'] == 'user'
      ? '${j['SuggestUser'] ?? ''}'
      : '';
}

/// Tổ + nhân sự để chọn (GET /api/production/workers): nhân sự = người làm được việc bếp + thành viên các tổ.
class _People {
  _People(this.groups, this.users);
  final List<WorkerGroup> groups;
  final List<String> users;

  static _People? _cache;
  static DateTime? _at;
  static Future<_People> load(BuildContext context) async {
    if (_cache != null && _at != null && DateTime.now().difference(_at!).inMinutes < 5) return _cache!;
    final d = await AppScope.of(context).api.get('/api/production/workers');
    final groups = ((d['groups'] as List?) ?? const [])
        .whereType<Map>()
        .map((g) => WorkerGroup(g.cast<String, dynamic>()))
        .toList();
    final users = <String>{
      for (final w in (d['workers'] as List? ?? const [])) '${(w as Map)['name'] ?? ''}',
      for (final g in groups) ...g.members,
    }.where((n) => n.isNotEmpty).toList()..sort();
    _at = DateTime.now();
    return _cache = _People(groups, users);
  }
}

Color _statusColor(String s) => switch (s) {
  'final' => Color(Brand.good),
  'cancelled' => Color(Brand.muted),
  'disputed' => const Color(Brand.warn),
  _ => Color(Brand.danger),
};

class _StatusChip extends StatelessWidget {
  const _StatusChip(this.v);
  final Violation v;
  @override
  Widget build(BuildContext context) {
    final c = _statusColor(v.status);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: c.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(10)),
      child: Text(
        v.statusLabel,
        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: c),
      ),
    );
  }
}

/// Danh sách vi phạm (menu "+" ở màn Công việc).
class ViolationsScreen extends StatefulWidget {
  const ViolationsScreen({super.key});
  @override
  State<ViolationsScreen> createState() => _ViolationsScreenState();
}

class _ViolationsScreenState extends State<ViolationsScreen> {
  bool _final = false;
  bool _mine = true;
  List<Violation> _list = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final d = await AppScope.of(context).api.get(
        '/api/production/violations',
        query: {'status': _final ? 'final' : 'active', if (_final) 'days': '60', if (_mine) 'mine': '1'},
      );
      if (!mounted) return;
      setState(() {
        _list = ((d['violations'] as List?) ?? const [])
            .map((e) => Violation((e as Map).cast<String, dynamic>()))
            .toList();
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _open(Violation v) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ViolationDetailScreen(id: v.id)));
    _load();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Vi phạm')),
      body: Column(
        children: [
          Container(
            color: Colors.white,
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
            child: Row(
              children: [
                Expanded(
                  child: SegmentedButton<bool>(
                    showSelectedIcon: false,
                    segments: const [
                      ButtonSegment(value: false, label: Text('Đang xử lý')),
                      ButtonSegment(value: true, label: Text('Đã chốt')),
                    ],
                    selected: {_final},
                    onSelectionChanged: (v) {
                      setState(() => _final = v.first);
                      _load();
                    },
                  ),
                ),
                const SizedBox(width: 8),
                FilterChip(
                  label: const Text('Liên quan tôi'),
                  selected: _mine,
                  onSelected: (v) {
                    setState(() => _mine = v);
                    _load();
                  },
                ),
              ],
            ),
          ),
          if (_error != null)
            MaterialBanner(
              content: Text(_error!),
              actions: [TextButton(onPressed: _load, child: const Text('Thử lại'))],
            ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: _load,
              child: _loading && _list.isEmpty
                  ? ListView(
                      children: const [
                        SizedBox(height: 160),
                        Center(child: CircularProgressIndicator()),
                      ],
                    )
                  : _list.isEmpty
                  ? ListView(
                      children: [
                        const SizedBox(height: 120),
                        const Icon(Icons.gavel_outlined, size: 48, color: Colors.black26),
                        const SizedBox(height: 12),
                        Text(
                          _final ? 'Chưa có vi phạm nào được chốt (60 ngày)' : 'Không có vi phạm đang xử lý',
                          textAlign: TextAlign.center,
                          style: const TextStyle(color: Color(Brand.muted)),
                        ),
                      ],
                    )
                  : ListView(
                      padding: const EdgeInsets.only(top: 8, bottom: 32),
                      children: [for (final v in _list) ViolationCard(v: v, onTap: () => _open(v))],
                    ),
            ),
          ),
        ],
      ),
    );
  }
}

class ViolationCard extends StatelessWidget {
  const ViolationCard({super.key, required this.v, required this.onTap, this.showTask = true, this.margin});
  final Violation v;
  final EdgeInsets? margin;
  final VoidCallback onTap;
  final bool showTask;

  @override
  Widget build(BuildContext context) {
    final who = v.status == 'final' ? v.responsible : (v.groupName != null ? 'Tổ ${v.groupName}' : 'Chưa gắn tổ');
    return Card(
      margin: margin ?? const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  if (showTask)
                    Expanded(
                      child: Text(
                        '${v.taskCode} · ${v.taskTitle}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
                      ),
                    )
                  else
                    const Spacer(),
                  const SizedBox(width: 8),
                  _StatusChip(v),
                ],
              ),
              const SizedBox(height: 6),
              Text(v.content, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
              const SizedBox(height: 6),
              Row(
                children: [
                  Icon(
                    v.responsibleType == 'user' ? Icons.person_outline : Icons.groups_outlined,
                    size: 16,
                    color: const Color(Brand.sub),
                  ),
                  const SizedBox(width: 4),
                  Expanded(
                    child: Text(
                      [
                        if (v.status == 'final') 'Chịu lỗi: $who' else 'Mặc định: $who',
                        if (_vnd(v.penalty).isNotEmpty) 'phạt ${_vnd(v.penalty)}',
                      ].join(' · '),
                      style: const TextStyle(fontSize: 13, color: Color(Brand.sub)),
                    ),
                  ),
                  if (v.commentCount > 0) ...[
                    const Icon(Icons.forum_outlined, size: 15, color: Color(Brand.muted)),
                    const SizedBox(width: 3),
                    Text('${v.commentCount}', style: const TextStyle(fontSize: 12, color: Color(Brand.muted))),
                  ],
                ],
              ),
              const SizedBox(height: 4),
              Text(
                '${v.createdBy} · ${fmtDateTime(v.createdAt)}',
                style: const TextStyle(fontSize: 12, color: Color(Brand.faint)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Chi tiết vi phạm: thông tin, các phản ánh, nút Phản ánh (mọi người) / Chốt lỗi (quản lý).
class ViolationDetailScreen extends StatefulWidget {
  const ViolationDetailScreen({super.key, required this.id});
  final int id;
  @override
  State<ViolationDetailScreen> createState() => _ViolationDetailScreenState();
}

class _ViolationDetailScreenState extends State<ViolationDetailScreen> {
  Violation? _v;
  List<ViolationComment> _comments = [];
  bool _canManage = false;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  void _apply(dynamic d) {
    setState(() {
      _v = Violation((d['violation'] as Map).cast<String, dynamic>());
      _comments = ((d['comments'] as List?) ?? const [])
          .map((e) => ViolationComment((e as Map).cast<String, dynamic>()))
          .toList();
      if (d['canManage'] is bool) _canManage = d['canManage'] as bool;
      _error = null;
    });
  }

  Future<void> _load() async {
    try {
      final d = await AppScope.of(context).api.get('/api/production/violations/${widget.id}');
      if (mounted) _apply(d);
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    }
  }

  Future<void> _post(Map<String, dynamic> body, String ok) async {
    setState(() => _busy = true);
    try {
      final d = await AppScope.of(context).api.post('/api/production/violations/${widget.id}', data: body);
      if (!mounted) return;
      _apply(d);
      showSnack(context, ok);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _dispute() async {
    final r = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (_) => const _DisputeSheet(),
    );
    if (r != null) await _post({'action': 'comment', ...r}, 'Đã gửi phản ánh');
  }

  Future<void> _resolve() async {
    final r = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _ResolveSheet(v: _v!, comments: _comments),
    );
    if (r != null) await _post({'action': 'resolve', ...r}, 'Đã chốt lỗi');
  }

  Future<void> _statusAction(String action) async {
    final ctl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(action == 'cancel' ? 'Huỷ vi phạm này?' : 'Mở lại để phản ánh tiếp?'),
        content: TextField(
          controller: ctl,
          maxLines: 2,
          decoration: InputDecoration(labelText: action == 'cancel' ? 'Lý do huỷ *' : 'Lý do (không bắt buộc)'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Không')),
          FilledButton(
            onPressed: () => Navigator.pop(c, true),
            child: Text(action == 'cancel' ? 'Huỷ vi phạm' : 'Mở lại'),
          ),
        ],
      ),
    );
    if (ok == true) {
      await _post({'action': action, 'reason': ctl.text.trim()}, action == 'cancel' ? 'Đã huỷ vi phạm' : 'Đã mở lại');
    }
  }

  @override
  Widget build(BuildContext context) {
    final v = _v;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Vi phạm'),
        actions: [
          if (v != null && _canManage && v.status != 'cancelled')
            PopupMenuButton<String>(
              onSelected: _statusAction,
              itemBuilder: (_) => [
                if (v.status == 'final') const PopupMenuItem(value: 'reopen', child: Text('Mở lại để phản ánh tiếp')),
                const PopupMenuItem(value: 'cancel', child: Text('Huỷ vi phạm (ghi nhầm)')),
              ],
            ),
        ],
      ),
      body: v == null
          ? Center(child: _error != null ? Text(_error!) : const CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 120),
                children: [
                  Row(
                    children: [
                      _StatusChip(v),
                      const Spacer(),
                      TextButton.icon(
                        onPressed: () =>
                            Navigator.of(context)
                                .push(MaterialPageRoute<void>(builder: (_) => TaskDetailScreen(taskId: v.taskId))),
                        icon: const Icon(Icons.open_in_new, size: 16),
                        label: Text(v.taskCode.isEmpty ? 'Xem việc' : v.taskCode),
                      ),
                    ],
                  ),
                  Text(v.taskTitle, style: const TextStyle(color: Color(Brand.muted))),
                  const SizedBox(height: 8),
                  Text(
                    v.content,
                    style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: Color(Brand.brown)),
                  ),
                  const SizedBox(height: 10),
                  _line(
                    Icons.groups_outlined,
                    'Lỗi mặc định: ${v.groupName != null ? 'Tổ ${v.groupName}' : 'chưa gắn tổ'}',
                  ),
                  if (_vnd(v.penalty).isNotEmpty) _line(Icons.payments_outlined, 'Phạt: ${_vnd(v.penalty)}'),
                  _line(Icons.edit_note, 'Ghi bởi ${v.createdBy} · ${fmtDateTime(v.createdAt)}'),
                  if (v.status == 'final')
                    Container(
                      margin: const EdgeInsets.only(top: 10),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: const Color(Brand.goodBg),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Chốt: ${v.responsible} chịu trách nhiệm',
                            style: const TextStyle(fontWeight: FontWeight.w800, color: Color(Brand.good)),
                          ),
                          if ((v.resolveNote ?? '').isNotEmpty) Text(v.resolveNote!),
                          Text(
                            '${v.resolvedBy ?? ''} · ${fmtDateTime(v.resolvedAt)}',
                            style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
                          ),
                        ],
                      ),
                    ),
                  const SizedBox(height: 18),
                  Text(
                    'PHẢN ÁNH (${_comments.where((c) => !c.isSystem).length})',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(Brand.muted)),
                  ),
                  const SizedBox(height: 6),
                  if (_comments.isEmpty)
                    const Text(
                      'Chưa có phản ánh. Nếu lỗi thuộc tổ / người khác, bấm "Phản ánh" để chỉ ra.',
                      style: TextStyle(color: Color(Brand.muted)),
                    ),
                  for (final c in _comments) _comment(c),
                ],
              ),
            ),
      bottomNavigationBar: v == null || !v.isActive
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                child: Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: _busy ? null : _dispute,
                        icon: const Icon(Icons.record_voice_over_outlined),
                        label: const Text('Phản ánh'),
                      ),
                    ),
                    if (_canManage) ...[
                      const SizedBox(width: 10),
                      Expanded(
                        child: FilledButton.icon(
                          onPressed: _busy ? null : _resolve,
                          icon: const Icon(Icons.gavel),
                          label: const Text('Chốt lỗi'),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
    );
  }

  Widget _line(IconData icon, String text) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 3),
    child: Row(
      children: [
        Icon(icon, size: 18, color: const Color(Brand.muted)),
        const SizedBox(width: 8),
        Expanded(child: Text(text)),
      ],
    ),
  );

  Widget _comment(ViolationComment c) {
    if (c.isSystem) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Text(
          '${c.user}: ${c.body} · ${fmtDateTime(c.createdAt)}',
          style: const TextStyle(fontSize: 12, fontStyle: FontStyle.italic, color: Color(Brand.muted)),
        ),
      );
    }
    return Container(
      margin: const EdgeInsets.symmetric(vertical: 4),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(c.user, style: const TextStyle(fontWeight: FontWeight.w700)),
              ),
              Text(fmtDateTime(c.createdAt), style: const TextStyle(fontSize: 12, color: Color(Brand.faint))),
            ],
          ),
          if (c.suggest.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                decoration: BoxDecoration(color: const Color(Brand.warnBg), borderRadius: BorderRadius.circular(8)),
                child: Text(
                  'Chỉ ra lỗi thuộc: ${c.suggest}',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(Brand.warn)),
                ),
              ),
            ),
          const SizedBox(height: 4),
          Text(c.body),
        ],
      ),
    );
  }
}

/// Chọn tổ hoặc nhân sự (dùng cho phản ánh + chốt lỗi).
class _WhoPicker extends StatelessWidget {
  const _WhoPicker({
    required this.people,
    required this.type,
    required this.groupId,
    required this.user,
    required this.onChanged,
    this.allowNone = true,
  });
  final _People? people;
  final String type; // '' | 'group' | 'user'
  final int? groupId;
  final String? user;
  final bool allowNone;
  final void Function(String type, int? groupId, String? user) onChanged;

  @override
  Widget build(BuildContext context) {
    final p = people;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SegmentedButton<String>(
          showSelectedIcon: false,
          segments: [
            if (allowNone) const ButtonSegment(value: '', label: Text('Không chỉ ra')),
            const ButtonSegment(value: 'group', label: Text('Tổ')),
            const ButtonSegment(value: 'user', label: Text('Nhân sự')),
          ],
          selected: {type},
          onSelectionChanged: (v) => onChanged(v.first, groupId, user),
        ),
        const SizedBox(height: 10),
        if (p == null && type.isNotEmpty)
          const Center(
            child: Padding(padding: EdgeInsets.all(8), child: CircularProgressIndicator()),
          )
        else if (type == 'group')
          DropdownButtonFormField<int>(
            initialValue: p!.groups.any((g) => g.id == groupId) ? groupId : null,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Tổ chịu lỗi'),
            items: [for (final g in p.groups) DropdownMenuItem(value: g.id, child: Text(g.name))],
            onChanged: (v) => onChanged(type, v, user),
          )
        else if (type == 'user')
          Autocomplete<String>(
            initialValue: TextEditingValue(text: user ?? ''),
            optionsBuilder: (t) {
              final q = t.text.trim().toLowerCase();
              return p!.users.where((u) => q.isEmpty || u.toLowerCase().contains(q)).take(30);
            },
            onSelected: (v) => onChanged(type, groupId, v),
            fieldViewBuilder: (context, ctl, focus, submit) => TextField(
              controller: ctl,
              focusNode: focus,
              decoration: const InputDecoration(labelText: 'Nhân sự chịu lỗi', prefixIcon: Icon(Icons.person_search)),
              onChanged: (v) => onChanged(type, groupId, v.trim()),
            ),
          ),
      ],
    );
  }
}

class _DisputeSheet extends StatefulWidget {
  const _DisputeSheet();
  @override
  State<_DisputeSheet> createState() => _DisputeSheetState();
}

class _DisputeSheetState extends State<_DisputeSheet> {
  final _text = TextEditingController();
  _People? _people;
  String _type = '';
  int? _groupId;
  String? _user;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      try {
        final p = await _People.load(context);
        if (mounted) setState(() => _people = p);
      } catch (_) {}
    });
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.of(context).viewInsets.bottom + 16),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Phản ánh vi phạm', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            const SizedBox(height: 4),
            const Text(
              'Giải thích + chỉ ra lỗi thuộc tổ / nhân sự nào (nếu có). Quản lý xem các phản ánh rồi chốt.',
              style: TextStyle(color: Color(Brand.muted)),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _text,
              autofocus: true,
              minLines: 2,
              maxLines: 5,
              decoration: const InputDecoration(labelText: 'Nội dung phản ánh *'),
            ),
            const SizedBox(height: 12),
            _WhoPicker(
              people: _people,
              type: _type,
              groupId: _groupId,
              user: _user,
              onChanged: (t, g, u) => setState(() {
                _type = t;
                _groupId = g;
                _user = u;
              }),
            ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: () {
                final text = _text.text.trim();
                if (text.isEmpty) {
                  showSnack(context, 'Nhập nội dung phản ánh', error: true);
                  return;
                }
                if (_type == 'group' && _groupId == null) {
                  showSnack(context, 'Chọn tổ', error: true);
                  return;
                }
                if (_type == 'user' && (_user ?? '').isEmpty) {
                  showSnack(context, 'Chọn nhân sự', error: true);
                  return;
                }
                Navigator.pop(context, {
                  'body': text,
                  if (_type.isNotEmpty) 'suggest': {'type': _type, 'groupId': _groupId, 'user': _user},
                });
              },
              child: const Text('Gửi phản ánh'),
            ),
          ],
        ),
      ),
    );
  }
}

class _ResolveSheet extends StatefulWidget {
  const _ResolveSheet({required this.v, required this.comments});
  final Violation v;
  final List<ViolationComment> comments;
  @override
  State<_ResolveSheet> createState() => _ResolveSheetState();
}

class _ResolveSheetState extends State<_ResolveSheet> {
  final _note = TextEditingController();
  late final _penalty = TextEditingController(text: widget.v.penalty == null ? '' : '${widget.v.penalty!.round()}');
  _People? _people;
  String _type = 'group';
  int? _groupId;
  String? _user;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      try {
        final p = await _People.load(context);
        if (!mounted) return;
        setState(() {
          _people = p;
          // Mặc định = tổ ghi lúc đầu
          final name = widget.v.groupName;
          _groupId = p.groups.where((g) => g.name == name).firstOrNull?.id;
        });
      } catch (_) {}
    });
  }

  @override
  Widget build(BuildContext context) {
    final suggestions = widget.comments
        .where((c) => c.suggest.isNotEmpty)
        .map((c) => '${c.suggest} (${c.user})')
        .toList();
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.of(context).viewInsets.bottom + 16),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Chốt lỗi', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            if (suggestions.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text('Phản ánh chỉ ra: ${suggestions.join(', ')}', style: const TextStyle(color: Color(Brand.muted))),
            ],
            const SizedBox(height: 12),
            _WhoPicker(
              people: _people,
              type: _type,
              groupId: _groupId,
              user: _user,
              allowNone: false,
              onChanged: (t, g, u) => setState(() {
                _type = t;
                _groupId = g;
                _user = u;
              }),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _penalty,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Tiền phạt (đ, để trống = không phạt)'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _note,
              maxLines: 2,
              decoration: const InputDecoration(labelText: 'Ghi chú'),
            ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: () {
                if (_type == 'group' && _groupId == null) {
                  showSnack(context, 'Chọn tổ', error: true);
                  return;
                }
                if (_type == 'user' && (_user ?? '').isEmpty) {
                  showSnack(context, 'Chọn nhân sự', error: true);
                  return;
                }
                final p = _penalty.text.replaceAll(RegExp(r'[^0-9]'), '');
                Navigator.pop(context, {
                  'type': _type,
                  'groupId': _groupId,
                  'user': _user,
                  'penalty': p.isEmpty ? null : int.parse(p),
                  'note': _note.text.trim(),
                });
              },
              child: const Text('Chốt lỗi'),
            ),
          ],
        ),
      ),
    );
  }
}

/// Mục "Vi phạm" trong chi tiết việc: danh sách + nút "Ghi vi phạm" (quản lý).
class ViolationsSection extends StatefulWidget {
  const ViolationsSection({super.key, required this.task});
  final ProductionTask task;
  @override
  State<ViolationsSection> createState() => _ViolationsSectionState();
}

class _ViolationsSectionState extends State<ViolationsSection> {
  List<Violation> _list = [];
  bool _canManage = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final d = await AppScope.of(context).api
          .get('/api/production/violations', query: {'taskId': '${widget.task.id}', 'status': 'all'});
      if (!mounted) return;
      setState(() {
        _list = ((d['violations'] as List?) ?? const [])
            .map((e) => Violation((e as Map).cast<String, dynamic>()))
            .toList();
        _canManage = d['canManage'] == true;
      });
    } catch (_) {}
  }

  Future<void> _create() async {
    final r = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _CreateSheet(task: widget.task),
    );
    if (r == null || !mounted) return;
    try {
      await AppScope.of(context).api.post('/api/production/violations', data: {'taskId': widget.task.id, ...r});
      if (mounted) showSnack(context, 'Đã ghi vi phạm');
      _load();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_list.isEmpty && !_canManage) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 18, bottom: 4),
          child: Row(
            children: [
              Text(
                'VI PHẠM${_list.isEmpty ? '' : ' (${_list.length})'}',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: Color(Brand.muted),
                  letterSpacing: 0.6,
                ),
              ),
              const Spacer(),
              if (_canManage)
                TextButton.icon(
                  onPressed: _create,
                  icon: const Icon(Icons.gavel_outlined, size: 18),
                  label: const Text('Ghi vi phạm'),
                ),
            ],
          ),
        ),
        for (final v in _list)
          ViolationCard(
            v: v,
            showTask: false,
            margin: const EdgeInsets.symmetric(vertical: 4),
            onTap: () async {
              await Navigator.of(context)
                  .push(MaterialPageRoute<void>(builder: (_) => ViolationDetailScreen(id: v.id)));
              _load();
            },
          ),
      ],
    );
  }
}

class _CreateSheet extends StatefulWidget {
  const _CreateSheet({required this.task});
  final ProductionTask task;
  @override
  State<_CreateSheet> createState() => _CreateSheetState();
}

class _CreateSheetState extends State<_CreateSheet> {
  final _content = TextEditingController();
  final _penalty = TextEditingController();
  _People? _people;
  int? _groupId;

  @override
  void initState() {
    super.initState();
    _groupId = widget.task.assignedGroupId ?? widget.task.stepGroupId;
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      try {
        final p = await _People.load(context);
        if (mounted) setState(() => _people = p);
      } catch (_) {}
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = _people;
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.of(context).viewInsets.bottom + 16),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('Ghi vi phạm', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            Text('${widget.task.code} · ${widget.task.title}', style: const TextStyle(color: Color(Brand.muted))),
            const SizedBox(height: 12),
            TextField(
              controller: _content,
              autofocus: true,
              minLines: 2,
              maxLines: 4,
              decoration: const InputDecoration(
                labelText: 'Nội dung vi phạm *',
                hintText: 'vd: Giao trễ 30 phút, sai chữ trên bánh',
              ),
            ),
            const SizedBox(height: 10),
            if (p == null)
              const LinearProgressIndicator()
            else
              DropdownButtonFormField<int?>(
                initialValue: p.groups.any((g) => g.id == _groupId) ? _groupId : null,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Tổ chịu lỗi (mặc định = tổ của việc)',
                  helperText: 'Mọi người có thể phản ánh nếu lỗi thuộc tổ / người khác',
                ),
                items: [
                  const DropdownMenuItem<int?>(value: null, child: Text('Theo tổ của việc')),
                  for (final g in p.groups) DropdownMenuItem<int?>(value: g.id, child: Text(g.name)),
                ],
                onChanged: (v) => setState(() => _groupId = v),
              ),
            const SizedBox(height: 10),
            TextField(
              controller: _penalty,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Tiền phạt dự kiến (đ, không bắt buộc)'),
            ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: () {
                final c = _content.text.trim();
                if (c.isEmpty) {
                  showSnack(context, 'Nhập nội dung vi phạm', error: true);
                  return;
                }
                final pen = _penalty.text.replaceAll(RegExp(r'[^0-9]'), '');
                Navigator.pop(context, {
                  'content': c,
                  'groupId': _groupId,
                  'penalty': pen.isEmpty ? null : int.parse(pen),
                });
              },
              child: const Text('Ghi vi phạm'),
            ),
          ],
        ),
      ),
    );
  }
}
