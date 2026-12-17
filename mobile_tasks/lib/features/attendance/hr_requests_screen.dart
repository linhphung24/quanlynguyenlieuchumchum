import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';

import '../../config.dart';

import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';

import '../../api.dart';
import '../../session.dart';
import '../../ui/widgets.dart';
import '../sales/sales_format.dart';
import 'hr_common.dart';

// Đơn từ (bố cục HappyTime): tab Của tôi / Cần duyệt / Tất cả, Bộ lọc + tìm mã đơn, nút + → Tạo đơn mới / Tạo đơn hộ.
// Server: GET/POST /api/hr/requests, POST /api/hr/requests/:id, GET /api/hr/employees (tạo hộ).

class RequestTypeMeta {
  const RequestTypeMeta(this.label, this.title, this.icon, this.color);
  final String label;
  final String title;
  final IconData icon;
  final Color color;
}

const requestTypes = <String, RequestTypeMeta>{
  'leave': RequestTypeMeta('Nghỉ phép năm', 'Tạo đơn nghỉ phép', Icons.beach_access_outlined, Color(0xFF7C3AED)),
  'unpaid': RequestTypeMeta(
    'Nghỉ không lương',
    'Tạo đơn nghỉ không lương',
    Icons.event_busy_outlined,
    Color(0xFF64748B),
  ),
  'late_early': RequestTypeMeta(
    'Đi muộn / về sớm',
    'Tạo đơn đi muộn / về sớm',
    Icons.schedule_outlined,
    Color(0xFFEA580C),
  ),
  'missing_punch': RequestTypeMeta('Quên chấm công', 'Tạo đơn quên chấm công', Icons.fingerprint, Color(0xFFDC2626)),
  'shift_change': RequestTypeMeta('Đổi ca', 'Tạo đơn đổi ca', Icons.swap_horiz, Color(0xFF0891B2)),
  'overtime': RequestTypeMeta('Làm thêm giờ', 'Tạo đơn làm thêm giờ', Icons.more_time, Color(0xFF059669)),
  'business': RequestTypeMeta('Công tác', 'Tạo đơn công tác', Icons.work_outline, Color(0xFF2563EB)),
};

const requestStatusLabels = {
  'pending': 'Chờ duyệt',
  'approved': 'Đã duyệt',
  'rejected': 'Từ chối',
  'cancelled': 'Đã huỷ',
};
const _dayTypes = {'leave', 'unpaid', 'business'};

Color requestStatusColor(String s) => switch (s) {
  'pending' => const Color(0xFFD97706),
  'approved' => Color(Brand.good),
  'rejected' => Color(Brand.danger),
  _ => Color(Brand.muted),
};

/// Mô tả ngắn 1 đơn (giống describeRequest trên web).
String describeRequest(Map<String, dynamic> r) {
  final from = '${r['FromDate']}';
  final to = '${r['ToDate']}';
  final range = from == to ? hrDate(from) : '${hrDate(from)} – ${hrDate(to)}';
  final out = r['PunchKind'] == 'out';
  return switch ('${r['Type']}') {
    'leave' ||
    'unpaid' ||
    'business' => '$range · ${hrNum(asNum(r['Days']))} ngày${r['HalfDay'] == true ? ' (nửa ngày)' : ''}',
    'missing_punch' =>
      '$range · ${out ? 'Giờ ra' : 'Giờ vào'} ${r['PunchTime'] ?? ''}${r['ShiftName'] != null ? ' · ${r['ShiftName']}' : ''}',
    'late_early' => '$range · ${out ? 'Về sớm' : 'Đi muộn'}${r['Minutes'] != null ? ' ${r['Minutes']} phút' : ''}',
    'overtime' =>
      '$range${r['OtFrom'] != null ? ' · ${r['OtFrom']}–${r['OtTo']}' : ''} · ${hrHours(hrInt(r['Minutes']))} giờ'
          '${hrInt(r['BreakMinutes']) > 0 ? ' (nghỉ ${r['BreakMinutes']} phút)' : ''}',
    'shift_change' => '$range · sang ${r['ShiftName'] ?? 'ca khác'}',
    _ => range,
  };
}

// ───────────────────────── Danh sách ─────────────────────────

class RequestsScreen extends StatefulWidget {
  const RequestsScreen({super.key, this.initialTab});

  /// `mine` (mặc định) | `approve` | `all`
  final String? initialTab;

  @override
  State<RequestsScreen> createState() => _RequestsScreenState();
}

class _RequestsScreenState extends State<RequestsScreen> {
  Map<String, dynamic>? _meta; // GET mine: balance, shifts, approver, canAll, canCreateFor
  String? _error;
  bool _fabOpen = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadMeta());
  }

  Future<void> _loadMeta() async {
    try {
      final d = await AppScope.of(context).api.get('/api/hr/requests');
      if (mounted) setState(() => _meta = (d as Map).cast<String, dynamic>());
    } catch (e) {
      if (mounted) setState(() => _error = hrApiError(e));
    }
  }

  final _reload = ValueNotifier<int>(0);

  Future<void> _create({required bool forOther}) async {
    setState(() => _fabOpen = false);
    final meta = _meta;
    if (meta == null) return;
    Map<String, dynamic>? target;
    if (forOther) {
      target = await Navigator.of(context)
          .push<Map<String, dynamic>>(MaterialPageRoute(builder: (_) => const _EmployeePickerScreen()));
      if (target == null || !mounted) return;
    }
    final ok = await startCreateRequest(context, meta: meta, forEmployee: target);
    if (ok == true) {
      _reload.value++;
      _loadMeta();
    }
  }

  @override
  Widget build(BuildContext context) {
    final meta = _meta;
    if (meta == null) {
      return Scaffold(
        appBar: hrAppBar('Đơn từ'),
        body: _error != null ? hrErrorView(_error!, _loadMeta) : const Center(child: CircularProgressIndicator()),
      );
    }
    final tabs = <(String, String)>[
      ('mine', 'Của tôi'),
      if (meta['approver'] == true) ('approve', 'Cần duyệt'),
      if (meta['canAll'] == true) ('all', 'Tất cả'),
    ];
    final idx = tabs.indexWhere((t) => t.$1 == widget.initialTab);
    final canFor = meta['canCreateFor'] == true;
    return DefaultTabController(
      length: tabs.length,
      initialIndex: idx < 0 ? 0 : idx,
      child: Scaffold(
        backgroundColor: hrBg,
        appBar: hrAppBar('Đơn từ', bottom: hrTabBar([for (final t in tabs) t.$2])),
        body: Stack(
          children: [
            TabBarView(
              children: [for (final t in tabs) _RequestList(scope: t.$1, meta: meta, reload: _reload)],
            ),
            if (_fabOpen)
              Positioned.fill(
                child: GestureDetector(
                  onTap: () => setState(() => _fabOpen = false),
                  child: Container(color: Color(Brand.muted)),
                ),
              ),
            if (_fabOpen)
              Positioned(
                right: 16,
                bottom: 96,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    _FabItem(label: 'Tạo đơn mới', icon: Icons.edit_outlined, onTap: () => _create(forOther: false)),
                    if (canFor) ...[
                      const SizedBox(height: 12),
                      _FabItem(
                        label: 'Tạo đơn hộ',
                        icon: Icons.person_add_alt_outlined,
                        onTap: () => _create(forOther: true),
                      ),
                    ],
                  ],
                ),
              ),
          ],
        ),
        floatingActionButton: FloatingActionButton(
          backgroundColor: hrBrand,
          foregroundColor: Colors.white,
          shape: const CircleBorder(),
          onPressed: () => canFor ? setState(() => _fabOpen = !_fabOpen) : _create(forOther: false),
          child: Icon(_fabOpen ? Icons.close : Icons.add, size: 30),
        ),
      ),
    );
  }
}

class _FabItem extends StatelessWidget {
  const _FabItem({required this.label, required this.icon, required this.onTap});
  final String label;
  final IconData icon;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Material(
    color: Colors.white,
    borderRadius: BorderRadius.circular(30),
    elevation: 2,
    child: InkWell(
      borderRadius: BorderRadius.circular(30),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 14),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(label, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w500)),
            const SizedBox(width: 14),
            Icon(icon, color: hrBrand),
          ],
        ),
      ),
    ),
  );
}

class _RequestList extends StatefulWidget {
  const _RequestList({required this.scope, required this.meta, required this.reload});
  final String scope;
  final Map<String, dynamic> meta;
  final ValueNotifier<int> reload;

  @override
  State<_RequestList> createState() => _RequestListState();
}

class _RequestListState extends State<_RequestList> with AutomaticKeepAliveClientMixin {
  List<Map<String, dynamic>>? _list;
  String? _error;
  final _search = TextEditingController();
  late String _status = widget.scope == 'approve' ? 'pending' : '';
  String _type = '';
  String _period = '3m'; // 1m | 3m | 12m | all

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    widget.reload.addListener(_load);
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    widget.reload.removeListener(_load);
    _search.dispose();
    super.dispose();
  }

  String? get _from {
    final now = DateTime.now();
    return switch (_period) {
      '1m' => hrYmd.format(DateTime(now.year, now.month, 1)),
      '3m' => hrYmd.format(DateTime(now.year, now.month - 2, 1)),
      '12m' => hrYmd.format(DateTime(now.year, now.month - 11, 1)),
      _ => null,
    };
  }

  Future<void> _load() async {
    try {
      final d = await AppScope.of(context).api.get(
        '/api/hr/requests',
        query: {'scope': widget.scope, if (_status.isNotEmpty) 'status': _status, 'from': ?_from},
      );
      if (!mounted) return;
      setState(() {
        _list = hrList(d['requests']);
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = hrApiError(e));
    }
  }

  Future<void> _filter() async {
    var status = _status;
    var type = _type;
    var period = _period;
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (c) => StatefulBuilder(
        builder: (c, set) {
          Widget group(String title, Map<String, String> opts, String value, ValueChanged<String> on) => Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 14, bottom: 8),
                child: Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
              ),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final e in opts.entries)
                    ChoiceChip(
                      label: Text(e.value),
                      selected: value == e.key,
                      selectedColor: hrBrand.withValues(alpha: 0.15),
                      onSelected: (_) => set(() => on(e.key)),
                    ),
                ],
              ),
            ],
          );
          return SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 16),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Bộ lọc', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                  group('Trạng thái', {'': 'Tất cả', ...requestStatusLabels}, status, (v) => status = v),
                  group(
                    'Loại đơn',
                    {'': 'Tất cả', for (final e in requestTypes.entries) e.key: e.value.label},
                    type,
                    (v) => type = v,
                  ),
                  group(
                    'Thời gian',
                    const {'1m': 'Tháng này', '3m': '3 tháng gần nhất', '12m': '12 tháng', 'all': 'Tất cả'},
                    period,
                    (v) => period = v,
                  ),
                  const SizedBox(height: 20),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          onPressed: () => set(() {
                            status = '';
                            type = '';
                            period = '3m';
                          }),
                          child: const Text('Đặt lại'),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: FilledButton(
                          style: FilledButton.styleFrom(backgroundColor: hrBrand),
                          onPressed: () => Navigator.pop(c, true),
                          child: const Text('Áp dụng'),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
    if (ok != true) return;
    setState(() {
      _status = status;
      _type = type;
      _period = period;
      _list = null;
    });
    _load();
  }

  int get _filterCount => (_status.isNotEmpty ? 1 : 0) + (_type.isNotEmpty ? 1 : 0) + (_period != '3m' ? 1 : 0);

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final q = _search.text.trim().toLowerCase().replaceAll('#', '');
    final rows = (_list ?? const <Map<String, dynamic>>[])
        .where((r) => _type.isEmpty || r['Type'] == _type)
        .where(
          (r) =>
              q.isEmpty ||
              '${r['Id']}' == q ||
              '${r['UserName']} ${r['TypeLabel']} ${r['Reason']}'.toLowerCase().contains(q),
        )
        .toList();
    final b = (widget.meta['balance'] as Map?)?.cast<String, dynamic>();
    return Column(
      children: [
        Container(
          color: Colors.white,
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
          child: Row(
            children: [
              OutlinedButton.icon(
                onPressed: _filter,
                icon: const Icon(Icons.tune),
                label: Text(_filterCount > 0 ? 'Bộ lọc ($_filterCount)' : 'Bộ lọc'),
                style: OutlinedButton.styleFrom(
                  foregroundColor: Colors.black87,
                  minimumSize: const Size(0, 46),
                  shape: const StadiumBorder(),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _search,
                  onChanged: (_) => setState(() {}),
                  decoration: InputDecoration(
                    hintText: 'Mã đơn, tên, lý do',
                    isDense: true,
                    suffixIcon: const Icon(Icons.search),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: _error != null && _list == null
              ? hrErrorView(_error!, _load)
              : _list == null
              ? const Center(child: CircularProgressIndicator())
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(12, 12, 12, 96),
                    children: [
                      if (widget.scope == 'mine' && b != null && b['eligible'] == true)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: HrCard(
                            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                            child: Row(
                              children: [
                                const Icon(Icons.beach_access_outlined, color: Color(0xFF7C3AED)),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    'Phép năm ${b['year']}: còn ${hrNum(asNum(b['remaining']))} / ${hrNum(asNum(b['entitlement']))} ngày'
                                    '${asNum(b['pending']) > 0 ? ' · ${hrNum(asNum(b['pending']))} chờ duyệt' : ''}',
                                    style: const TextStyle(fontWeight: FontWeight.w600),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      if (rows.isEmpty) const HrEmpty('Không tìm thấy đơn nào'),
                      for (final r in rows)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: RequestCard(
                            r: r,
                            showName: widget.scope != 'mine',
                            onTap: () async {
                              final changed = await Navigator.of(context).push<bool>(
                                MaterialPageRoute(
                                  builder: (_) => RequestDetailScreen(r: r, canDecide: widget.scope == 'approve'),
                                ),
                              );
                              if (changed == true) _load();
                            },
                          ),
                        ),
                    ],
                  ),
                ),
        ),
      ],
    );
  }
}

class RequestCard extends StatelessWidget {
  const RequestCard({super.key, required this.r, this.showName = false, this.onTap});
  final Map<String, dynamic> r;
  final bool showName;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final meta = requestTypes['${r['Type']}'];
    final status = '${r['Status']}';
    final created = parseTime(r['CreatedAt']);
    final atts = (r['Attachments'] as List? ?? const []).length;
    return HrCard(
      onTap: onTap,
      padding: const EdgeInsets.all(14),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(
              color: (meta?.color ?? hrBrand).withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Icon(meta?.icon ?? Icons.description_outlined, color: meta?.color ?? hrBrand),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        showName ? '${r['UserName']}' : '${r['TypeLabel']}',
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: requestStatusColor(status).withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(20),
                      ),
                      child: Text(
                        requestStatusLabels[status] ?? status,
                        style: TextStyle(color: requestStatusColor(status), fontSize: 12, fontWeight: FontWeight.w600),
                      ),
                    ),
                  ],
                ),
                if (showName) Text('${r['TypeLabel']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                const SizedBox(height: 2),
                Text(describeRequest(r)),
                Text(
                  '${r['Reason']}',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(color: Color(Brand.muted), fontSize: 13),
                ),
                const SizedBox(height: 4),
                Text(
                  [
                    '#${r['Id']}',
                    if (created != null) 'Tạo ${DateFormat('dd/MM HH:mm').format(created)}',
                    if (r['CreatedBy'] != null) 'tạo hộ bởi ${r['CreatedBy']}',
                    if (atts > 0) '$atts ảnh',
                  ].join(' · '),
                  style: const TextStyle(color: Color(Brand.faint), fontSize: 12),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// ───────────────────────── Chi tiết ─────────────────────────

class RequestDetailScreen extends StatefulWidget {
  const RequestDetailScreen({super.key, required this.r, this.canDecide = false});
  final Map<String, dynamic> r;
  final bool canDecide;

  @override
  State<RequestDetailScreen> createState() => _RequestDetailScreenState();
}

class _RequestDetailScreenState extends State<RequestDetailScreen> {
  bool _busy = false;

  Future<void> _act(String action) async {
    final r = widget.r;
    String? note;
    if (action == 'reject' || action == 'cancel') {
      final c = TextEditingController();
      note = await showDialog<String>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(action == 'reject' ? 'Lý do từ chối' : 'Huỷ đơn?'),
          content: TextField(
            controller: c,
            autofocus: true,
            decoration: InputDecoration(hintText: action == 'reject' ? 'Bắt buộc' : 'Ghi chú (không bắt buộc)'),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Đóng')),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, c.text.trim()),
              child: Text(action == 'reject' ? 'Từ chối' : 'Huỷ đơn'),
            ),
          ],
        ),
      );
      if (note == null || (action == 'reject' && note.isEmpty)) return;
    }
    if (!mounted) return;
    setState(() => _busy = true);
    try {
      await AppScope.of(context).api.post('/api/hr/requests/${r['Id']}', data: {'action': action, 'note': note});
      if (!mounted) return;
      showSnack(context, switch (action) {
        'approve' => 'Đã duyệt đơn',
        'reject' => 'Đã từ chối đơn',
        _ => 'Đã huỷ đơn',
      });
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = widget.r;
    final s = AppScope.of(context);
    final status = '${r['Status']}';
    final meta = requestTypes['${r['Type']}'];
    final mine = asNum(r['UserId']).toInt() == asNum(s.user['Id']).toInt();
    final created = parseTime(r['CreatedAt']);
    final decided = parseTime(r['DecidedAt']);
    final atts = [for (final a in (r['Attachments'] as List? ?? const [])) '$a'];
    Widget row(String label, String value) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 120,
            child: Text(label, style: const TextStyle(color: Color(Brand.muted))),
          ),
          Expanded(
            child: Text(value, style: const TextStyle(fontWeight: FontWeight.w500)),
          ),
        ],
      ),
    );
    final canCancel = status == 'pending' && (mine || widget.canDecide) || (status == 'approved' && widget.canDecide);
    return Scaffold(
      backgroundColor: hrBg,
      appBar: hrAppBar('Đơn #${r['Id']}'),
      body: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          HrCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(meta?.icon ?? Icons.description_outlined, color: meta?.color ?? hrBrand, size: 28),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        '${r['TypeLabel']}',
                        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
                      ),
                    ),
                    Text(
                      requestStatusLabels[status] ?? status,
                      style: TextStyle(color: requestStatusColor(status), fontWeight: FontWeight.w700),
                    ),
                  ],
                ),
                const Divider(height: 24),
                row('Người làm đơn', '${r['UserName']}'),
                if (r['CreatedBy'] != null) row('Tạo hộ bởi', '${r['CreatedBy']}'),
                row('Nội dung', describeRequest(r)),
                row('Lý do', '${r['Reason']}'),
                if (created != null) row('Ngày tạo', DateFormat('dd/MM/yyyy HH:mm').format(created)),
                if (r['DecidedBy'] != null)
                  row(
                    status == 'cancelled' ? 'Người huỷ' : 'Người duyệt',
                    '${r['DecidedBy']}${decided != null ? ' · ${DateFormat('dd/MM HH:mm').format(decided)}' : ''}',
                  ),
                if ('${r['DecisionNote'] ?? ''}'.isNotEmpty) row('Ghi chú', '${r['DecisionNote']}'),
              ],
            ),
          ),
          if (atts.isNotEmpty) ...[
            const SizedBox(height: 12),
            HrCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Ảnh đính kèm', style: TextStyle(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [for (final a in atts) NetPhoto(url: s.absoluteUrl(a)!, size: 84)],
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
      bottomNavigationBar: widget.canDecide && status == 'pending'
          ? SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                child: Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52)),
                        onPressed: _busy ? null : () => _act('reject'),
                        child: const Text('Từ chối'),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: FilledButton(
                        style: FilledButton.styleFrom(backgroundColor: hrBrand, minimumSize: const Size.fromHeight(52)),
                        onPressed: _busy ? null : () => _act('approve'),
                        child: const Text('Duyệt'),
                      ),
                    ),
                  ],
                ),
              ),
            )
          : canCancel
          ? SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                child: OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size.fromHeight(52),
                    foregroundColor: Color(Brand.danger),
                  ),
                  onPressed: _busy ? null : () => _act('cancel'),
                  child: const Text('Huỷ đơn'),
                ),
              ),
            )
          : null,
    );
  }
}

// ───────────────────────── Tạo đơn ─────────────────────────

/// Chọn loại đơn rồi mở form. `meta` = GET /api/hr/requests (phép năm, ca). `forEmployee` = tạo hộ.
Future<bool?> startCreateRequest(
  BuildContext context, {
  required Map<String, dynamic> meta,
  Map<String, dynamic>? forEmployee,
  DateTime? date,
}) async {
  final type = await showModalBottomSheet<String>(
    context: context,
    backgroundColor: Colors.white,
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    builder: (c) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              forEmployee == null ? 'Chọn loại đơn' : 'Tạo đơn hộ ${forEmployee['Name']}',
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 12),
            GridView.count(
              shrinkWrap: true,
              crossAxisCount: 4,
              childAspectRatio: 0.78,
              physics: const NeverScrollableScrollPhysics(),
              children: [
                for (final e in requestTypes.entries)
                  HrAppIcon(
                    icon: e.value.icon,
                    label: e.value.label,
                    color: e.value.color,
                    onTap: () => Navigator.pop(c, e.key),
                  ),
              ],
            ),
          ],
        ),
      ),
    ),
  );
  if (type == null || !context.mounted) return null;
  return Navigator.of(context).push<bool>(
    MaterialPageRoute(
      builder: (_) => CreateRequestScreen(type: type, meta: meta, forEmployee: forEmployee, date: date),
    ),
  );
}

class CreateRequestScreen extends StatefulWidget {
  const CreateRequestScreen({super.key, required this.type, required this.meta, this.forEmployee, this.date});
  final String type;
  final Map<String, dynamic> meta;
  final Map<String, dynamic>? forEmployee;
  final DateTime? date;

  @override
  State<CreateRequestScreen> createState() => _CreateRequestScreenState();
}

class _CreateRequestScreenState extends State<CreateRequestScreen> {
  late String _type = widget.type;
  DateTime? _from;
  DateTime? _to;
  bool _half = false;
  String _kind = 'in';
  TimeOfDay? _time;
  TimeOfDay? _otFrom;
  TimeOfDay? _otTo;
  bool _hasBreak = false;
  TimeOfDay? _brFrom;
  TimeOfDay? _brTo;
  int? _shiftId;
  final _minutes = TextEditingController();
  final _reason = TextEditingController();
  final List<XFile> _photos = [];
  bool _busy = false;
  Map<String, dynamic>? _balance;

  bool get _isDay => _dayTypes.contains(_type);
  bool get _isLeave => _type == 'leave' || _type == 'unpaid';

  List<Map<String, dynamic>> get _shifts => hrList(widget.meta['shifts']);

  @override
  void initState() {
    super.initState();
    if (widget.date != null) _from = _to = widget.date;
    _balance = widget.forEmployee == null ? (widget.meta['balance'] as Map?)?.cast<String, dynamic>() : null;
    if (widget.forEmployee != null) WidgetsBinding.instance.addPostFrameCallback((_) => _loadBalance());
  }

  Future<void> _loadBalance() async {
    try {
      final d = await AppScope.of(context).api
          .get('/api/hr/employees', query: {'leave': '${widget.forEmployee!['UserId']}'});
      if (mounted) setState(() => _balance = (d['balance'] as Map?)?.cast<String, dynamic>());
    } catch (_) {}
  }

  @override
  void dispose() {
    _minutes.dispose();
    _reason.dispose();
    super.dispose();
  }

  String _t(TimeOfDay t) => '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
  int _toMin(TimeOfDay t) => t.hour * 60 + t.minute;

  int? get _otMinutes {
    if (_otFrom == null || _otTo == null) return null;
    var span = _toMin(_otTo!) - _toMin(_otFrom!);
    if (span <= 0) span += 24 * 60;
    var br = 0;
    if (_hasBreak && _brFrom != null && _brTo != null) {
      br = _toMin(_brTo!) - _toMin(_brFrom!);
      if (br < 0) br += 24 * 60;
    }
    return (span - br).clamp(0, 24 * 60);
  }

  Future<(TimeOfDay, TimeOfDay)?> _pickRange(TimeOfDay? a, TimeOfDay? b, String title) async {
    final from = await showTimePicker(
      context: context,
      initialTime: a ?? const TimeOfDay(hour: 17, minute: 0),
      helpText: '$title — TỪ',
    );
    if (from == null || !mounted) return null;
    final to = await showTimePicker(
      context: context,
      initialTime: b ?? TimeOfDay(hour: (from.hour + 2) % 24, minute: from.minute),
      helpText: '$title — ĐẾN',
    );
    if (to == null) return null;
    return (from, to);
  }

  Future<void> _pickDates() async {
    final now = DateTime.now();
    if (_isDay) {
      final r = await showDateRangePicker(
        context: context,
        firstDate: now.subtract(const Duration(days: 62)),
        lastDate: now.add(const Duration(days: 366)),
        initialDateRange: _from == null ? null : DateTimeRange(start: _from!, end: _to ?? _from!),
        helpText: 'Chọn ngày',
      );
      if (r != null) {
        setState(() {
          _from = r.start;
          _to = r.end;
          if (hrYmd.format(r.start) != hrYmd.format(r.end)) _half = false;
        });
      }
    } else {
      final d = await showDatePicker(
        context: context,
        initialDate: _from ?? now,
        firstDate: now.subtract(const Duration(days: 62)),
        lastDate: now.add(const Duration(days: 366)),
      );
      if (d != null) setState(() => _from = _to = d);
    }
  }

  Future<void> _addPhotos() async {
    final picked = await ImagePicker().pickMultiImage(maxWidth: 1600, imageQuality: 80, limit: 5);
    if (picked.isEmpty) return;
    setState(() {
      _photos.addAll(picked);
      if (_photos.length > 5) _photos.removeRange(5, _photos.length);
    });
  }

  Future<void> _submit() async {
    if (_from == null) return showSnack(context, _isDay ? 'Chọn ngày nghỉ' : 'Chọn ngày', error: true);
    var reason = _reason.text.trim();
    if (reason.isEmpty) {
      if (_isLeave) {
        reason = requestTypes[_type]!.label;
      } else {
        return showSnack(context, 'Nhập lý do', error: true);
      }
    }
    final body = <String, dynamic>{
      'Type': _type,
      'FromDate': hrYmd.format(_from!),
      'ToDate': hrYmd.format(_isDay ? (_to ?? _from!) : _from!),
      'Reason': reason,
      if (widget.forEmployee != null) 'forUserId': widget.forEmployee!['UserId'],
    };
    if (_isDay) body['HalfDay'] = _half && body['FromDate'] == body['ToDate'];
    if (_type == 'late_early' || _type == 'missing_punch') body['PunchKind'] = _kind;
    if (_type == 'missing_punch') {
      if (_time == null) return showSnack(context, 'Chọn giờ thực tế', error: true);
      body['PunchTime'] = _t(_time!);
      if (_shiftId != null) body['ShiftId'] = _shiftId;
    }
    if (_type == 'shift_change') {
      if (_shiftId == null) return showSnack(context, 'Chọn ca muốn đổi sang', error: true);
      body['ShiftId'] = _shiftId;
    }
    if (_type == 'late_early') body['Minutes'] = int.tryParse(_minutes.text.trim());
    if (_type == 'overtime') {
      final m = _otMinutes;
      if (m == null) return showSnack(context, 'Chọn thời gian làm thêm', error: true);
      if (m < 15) return showSnack(context, 'Thời gian làm thêm tối thiểu 15 phút', error: true);
      body['OtFrom'] = _t(_otFrom!);
      body['OtTo'] = _t(_otTo!);
      body['Minutes'] = m;
      if (_hasBreak && _brFrom != null && _brTo != null) {
        var br = _toMin(_brTo!) - _toMin(_brFrom!);
        if (br < 0) br += 24 * 60;
        body['BreakMinutes'] = br;
      }
    }
    setState(() => _busy = true);
    try {
      final api = AppScope.of(context).api;
      if (_photos.isEmpty) {
        await api.post('/api/hr/requests', data: body);
      } else {
        await preloadFiles(_photos);
        await api.postForm(
          '/api/hr/requests',
          () => FormData.fromMap({
            'data': jsonEncode(body),
            'photos': [for (final p in _photos) xfilePart(p)],
          }),
        );
      }
      if (!mounted) return;
      showSnack(
        context,
        widget.forEmployee == null ? 'Đã gửi đơn — chờ duyệt' : 'Đã tạo đơn hộ ${widget.forEmployee!['Name']}',
      );
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _tile({
    required IconData icon,
    required String label,
    required String? value,
    String hint = 'Chọn...',
    VoidCallback? onTap,
    Widget? leading,
  }) => Material(
    color: Colors.white,
    child: InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        child: Row(
          children: [
            leading ?? Icon(icon, color: Color(Brand.muted), size: 28),
            const SizedBox(width: 16),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(label, style: const TextStyle(fontSize: 15, color: Color(Brand.muted))),
                  const SizedBox(height: 2),
                  Text(
                    value ?? hint,
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: value == null ? FontWeight.normal : FontWeight.w600,
                      color: value == null ? Color(Brand.faint) : Colors.black87,
                    ),
                  ),
                ],
              ),
            ),
            if (onTap != null) const Icon(Icons.chevron_right, color: Color(Brand.faint)),
          ],
        ),
      ),
    ),
  );

  Widget _section(List<Widget> children) => Container(
    color: Colors.white,
    margin: const EdgeInsets.only(bottom: 10),
    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children),
  );

  Widget _label(String text, {bool required = false, Widget? trailing}) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
    child: Row(
      children: [
        Text(text, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
        if (required)
          const Text(
            ' *',
            style: TextStyle(color: Color(Brand.dangerMid), fontWeight: FontWeight.w700),
          ),
        const Spacer(),
        ?trailing,
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final b = _balance;
    final range = _from == null
        ? null
        : (_isDay && _to != null && hrYmd.format(_to!) != hrYmd.format(_from!))
        ? '${hrDmy.format(_from!)} – ${hrDmy.format(_to!)}'
        : DateFormat('EEEE, dd/MM/yyyy', 'vi').format(_from!);
    final single = _from != null && (_to == null || hrYmd.format(_to!) == hrYmd.format(_from!));
    final ot = _otMinutes;
    return Scaffold(
      backgroundColor: hrBg,
      appBar: hrAppBar(requestTypes[_type]?.title ?? 'Tạo đơn'),
      body: ListView(
        padding: const EdgeInsets.only(bottom: 16),
        children: [
          if (widget.forEmployee != null)
            Container(
              color: const Color(0xFFFFF7ED),
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              margin: const EdgeInsets.only(bottom: 10),
              child: Text(
                'Tạo đơn hộ: ${widget.forEmployee!['Name']}',
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
            ),
          if (_type == 'leave' && b != null)
            _section([
              Padding(
                padding: const EdgeInsets.all(16),
                child: Text(
                  b['eligible'] == true
                      ? 'Còn ${hrNum(asNum(b['remaining']))} phép khả dụng'
                      : 'Phép năm: ${b['note'] ?? 'không áp dụng'}',
                  style: const TextStyle(fontSize: 16),
                ),
              ),
            ]),
          _section([
            _tile(
              icon: Icons.calendar_month_outlined,
              label: switch (_type) {
                'leave' || 'unpaid' => 'Ngày nghỉ',
                'business' => 'Ngày công tác',
                'overtime' => 'Ngày làm thêm giờ',
                _ => 'Ngày',
              },
              value: range,
              hint: 'Chọn ngày...',
              onTap: _pickDates,
            ),
            if (_isDay && single) ...[
              const Divider(height: 1),
              SwitchListTile(
                value: _half,
                activeThumbColor: hrBrand,
                onChanged: (v) => setState(() => _half = v),
                title: const Text('Nghỉ nửa ngày'),
              ),
            ],
            if (_type == 'overtime') ...[
              const Divider(height: 1),
              _tile(
                icon: Icons.schedule,
                label: 'Thời gian làm thêm',
                value: _otFrom == null ? null : '${_t(_otFrom!)} – ${_t(_otTo!)}',
                hint: 'Chọn khoảng giờ ...',
                onTap: () async {
                  final r = await _pickRange(_otFrom, _otTo, 'Làm thêm');
                  if (r != null) {
                    setState(() {
                      _otFrom = r.$1;
                      _otTo = r.$2;
                    });
                  }
                },
              ),
              const Divider(height: 1),
              _tile(
                icon: Icons.free_breakfast_outlined,
                leading: Checkbox(
                  value: _hasBreak,
                  activeColor: hrBrand,
                  onChanged: (v) => setState(() => _hasBreak = v ?? false),
                ),
                label: 'Thời gian nghỉ giữa giờ',
                value: _hasBreak && _brFrom != null ? '${_t(_brFrom!)} – ${_t(_brTo!)}' : null,
                hint: 'Chọn khoảng giờ ...',
                onTap: () async {
                  final r = await _pickRange(_brFrom, _brTo, 'Nghỉ giữa giờ');
                  if (r != null) {
                    setState(() {
                      _hasBreak = true;
                      _brFrom = r.$1;
                      _brTo = r.$2;
                    });
                  }
                },
              ),
              const Divider(height: 1),
              Padding(
                padding: const EdgeInsets.all(16),
                child: Text(
                  'Tổng giờ làm thêm thực tế: ${ot == null ? '' : '${hrHours(ot)} giờ'}',
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w500),
                ),
              ),
            ],
          ]),
          if (_isLeave)
            _section([
              _label('Lý do', required: true),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
                child: DropdownButtonFormField<String>(
                  initialValue: _type,
                  decoration: InputDecoration(
                    filled: true,
                    fillColor: const Color(0xFFF7F7F8),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(14),
                      borderSide: BorderSide(color: Color(Brand.lineStrong)),
                    ),
                  ),
                  items: const [
                    DropdownMenuItem(value: 'leave', child: Text('Nghỉ phép năm')),
                    DropdownMenuItem(value: 'unpaid', child: Text('Nghỉ không lương')),
                  ],
                  onChanged: (v) => setState(() => _type = v ?? 'leave'),
                ),
              ),
              if (_type == 'leave' && b?['eligible'] == true) ...[
                _label('Nguồn phép'),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                      decoration: BoxDecoration(
                        border: Border.all(color: hrBrand, width: 1.5),
                        borderRadius: BorderRadius.circular(30),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            'Phép năm (${hrNum(asNum(b!['remaining']))} ngày)',
                            style: const TextStyle(color: hrBrand, fontSize: 15),
                          ),
                          const SizedBox(width: 6),
                          Icon(Icons.check, color: Color(Brand.goodMid), size: 20),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ]),
          if (_type == 'late_early' || _type == 'missing_punch')
            _section([
              Padding(
                padding: const EdgeInsets.all(16),
                child: SegmentedButton<String>(
                  segments: _type == 'late_early'
                      ? const [
                          ButtonSegment(value: 'in', label: Text('Đi muộn')),
                          ButtonSegment(value: 'out', label: Text('Về sớm')),
                        ]
                      : const [
                          ButtonSegment(value: 'in', label: Text('Quên chấm vào')),
                          ButtonSegment(value: 'out', label: Text('Quên chấm ra')),
                        ],
                  selected: {_kind},
                  onSelectionChanged: (v) => setState(() => _kind = v.first),
                ),
              ),
              if (_type == 'missing_punch') ...[
                const Divider(height: 1),
                _tile(
                  icon: Icons.access_time,
                  label: 'Giờ thực tế',
                  value: _time == null ? null : _t(_time!),
                  hint: 'Chọn giờ ...',
                  onTap: () async {
                    final t = await showTimePicker(
                      context: context,
                      initialTime: _time ?? const TimeOfDay(hour: 8, minute: 0),
                    );
                    if (t != null) setState(() => _time = t);
                  },
                ),
              ],
              if (_type == 'late_early')
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                  child: TextField(
                    controller: _minutes,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Số phút (không bắt buộc)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                ),
            ]),
          if (_type == 'missing_punch' || _type == 'shift_change')
            _section([
              _label(
                _type == 'shift_change' ? 'Đổi sang ca' : 'Ca (không bắt buộc)',
                required: _type == 'shift_change',
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                child: DropdownButtonFormField<int?>(
                  initialValue: _shiftId,
                  decoration: const InputDecoration(border: OutlineInputBorder()),
                  items: [
                    if (_type == 'missing_punch') const DropdownMenuItem<int?>(value: null, child: Text('Tự xác định')),
                    for (final s in _shifts)
                      DropdownMenuItem<int?>(
                        value: hrInt(s['Id']),
                        child: Text(
                          s['Kind'] == 'flex' ? '${s['Name']}' : '${s['Name']} ${s['StartTime']}–${s['EndTime']}',
                        ),
                      ),
                  ],
                  onChanged: (v) => setState(() => _shiftId = v),
                ),
              ),
            ]),
          _section([
            _label(_isLeave ? 'Chi tiết lý do' : 'Lý do tạo đơn', required: !_isLeave),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
              child: TextField(
                controller: _reason,
                maxLines: 5,
                maxLength: 500,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  hintText: _isLeave ? 'Nhập thông tin...' : 'Nhập lý do',
                  filled: true,
                  fillColor: const Color(0xFFF3F4F6),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
                ),
              ),
            ),
          ]),
          _section([
            _label(
              'Ảnh đính kèm',
              trailing: FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: hrBrand, visualDensity: VisualDensity.compact),
                onPressed: _photos.length >= 5 ? null : _addPhotos,
                icon: const Icon(Icons.cloud_upload_outlined, size: 18),
                label: const Text('Tải lên'),
              ),
            ),
            if (_photos.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                child: Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final (i, p) in _photos.indexed)
                      Stack(
                        children: [
                          ClipRRect(
                            borderRadius: BorderRadius.circular(10),
                            child: xfileImage(p, width: 84, height: 84, fit: BoxFit.cover),
                          ),
                          Positioned(
                            right: 0,
                            top: 0,
                            child: InkWell(
                              onTap: () => setState(() => _photos.removeAt(i)),
                              child: Container(
                                decoration: const BoxDecoration(color: Color(Brand.muted), shape: BoxShape.circle),
                                child: const Icon(Icons.close, size: 18, color: Colors.white),
                              ),
                            ),
                          ),
                        ],
                      ),
                  ],
                ),
              )
            else
              const Padding(
                padding: EdgeInsets.fromLTRB(16, 0, 16, 16),
                child: Text(
                  'Giấy khám bệnh, ảnh xác nhận... (tối đa 5 ảnh)',
                  style: TextStyle(color: Color(Brand.faint)),
                ),
              ),
          ]),
        ],
      ),
      bottomNavigationBar: hrBottomButton(label: 'Gửi đơn', onPressed: _submit, busy: _busy),
    );
  }
}

// ───────────────────────── Chọn nhân viên (tạo hộ) ─────────────────────────

class _EmployeePickerScreen extends StatefulWidget {
  const _EmployeePickerScreen();

  @override
  State<_EmployeePickerScreen> createState() => _EmployeePickerScreenState();
}

class _EmployeePickerScreenState extends State<_EmployeePickerScreen> {
  List<Map<String, dynamic>>? _list;
  String? _error;
  String _q = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final d = await AppScope.of(context).api.get('/api/hr/employees');
      if (!mounted) return;
      setState(() => _list = hrList(d['employees']).where((e) => e['Enabled'] == true).toList());
    } catch (e) {
      // Trưởng tổ không có quyền xem danh sách nhân viên → dùng danh sách hôm nay (chỉ người mình quản lý được server kiểm tra lại)
      try {
        final d = await AppScope.of(context).api.get('/api/hr/attendance', query: {'board': '1'});
        if (mounted) setState(() => _list = hrList(d['board']));
      } catch (_) {
        if (mounted) setState(() => _error = hrApiError(e));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final q = _q.toLowerCase();
    final rows = (_list ?? const <Map<String, dynamic>>[])
        .where(
          (e) =>
              q.isEmpty || '${e['Name']} ${e['Department'] ?? ''} ${e['EmployeeCode'] ?? ''}'.toLowerCase().contains(q),
        )
        .toList();
    return Scaffold(
      appBar: hrAppBar('Tạo đơn hộ'),
      body: _error != null
          ? hrErrorView(_error!, _load)
          : _list == null
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                Padding(
                  padding: const EdgeInsets.all(12),
                  child: TextField(
                    autofocus: true,
                    onChanged: (v) => setState(() => _q = v.trim()),
                    decoration: InputDecoration(
                      hintText: 'Tìm nhân viên',
                      prefixIcon: const Icon(Icons.search),
                      isDense: true,
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                ),
                Expanded(
                  child: ListView.separated(
                    itemCount: rows.length,
                    separatorBuilder: (_, _) => const Divider(height: 1),
                    itemBuilder: (context, i) {
                      final e = rows[i];
                      return ListTile(
                        title: Text('${e['Name']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: '${e['Department'] ?? ''}'.isEmpty ? null : Text('${e['Department']}'),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () => Navigator.pop(context, {'UserId': e['UserId'], 'Name': e['Name']}),
                      );
                    },
                  ),
                ),
              ],
            ),
    );
  }
}
