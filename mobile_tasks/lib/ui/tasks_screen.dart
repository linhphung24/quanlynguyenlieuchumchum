import 'dart:async';

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../config.dart';
import '../features/delivery/call_ship_screen.dart';
import '../models.dart';
import '../session.dart';
import 'create_task_screen.dart';
import 'finished_tasks_screen.dart';
import 'material_request_screen.dart';
import 'transfer_screen.dart';
import 'violations_screen.dart';
import 'settings_screen.dart';
import 'step_screen.dart';
import 'task_detail_screen.dart';
import 'widgets.dart';
import 'notifications_screen.dart';

/// Tab của bảng — cấu hình ở web: Quản trị → App Bếp: tab & nhóm (server trả `board` + `BoardTab` cho mỗi việc).
/// Server cũ / chưa cấu hình: 7 tab mặc định giống bảng Trello "GATO HÀNG ĐẶT".
/// Mỗi việc chạy theo QUY TRÌNH gắn lúc tạo (Quản trị → Quy trình sản xuất trên web): mỗi bước đưa việc sang 1 tab.
class BoardColumn {
  const BoardColumn(this.id, this.label, this.icon, {this.ship = false});
  final String id;
  final String label;
  final IconData icon;

  /// Tab giao hàng → chia "Sẵn sàng đi giao" / "Dự kiến", thẻ ưu tiên địa chỉ giao
  final bool ship;
}

/// Tên biểu tượng (web chọn) → icon Flutter. Khớp BOARD_ICONS ở src/lib/production/board.ts.
const boardIcons = <String, IconData>{
  'event': Icons.event_outlined,
  'store': Icons.storefront_outlined,
  'ship': Icons.local_shipping_outlined,
  'fire': Icons.whatshot_outlined,
  'check': Icons.check_circle_outline,
  'inventory': Icons.inventory_2_outlined,
  'done': Icons.task_alt,
  'cake': Icons.cake_outlined,
  'bakery': Icons.bakery_dining_outlined,
  'clock': Icons.schedule,
  'star': Icons.star_outline,
  'list': Icons.list_alt,
  'receipt': Icons.receipt_long_outlined,
  'bolt': Icons.bolt,
  'group': Icons.groups_outlined,
};

const otherTabId = '_other';

const _statusRank = {'doing': 0, 'todo': 0, 'done': 1, 'received': 1, 'delivered': 2};

/// Thứ tự việc trong 1 tab — giống compareBoardTasks ở src/lib/production/board.ts (sửa thì sửa cả 2):
/// việc chưa xong trước; rồi GIỜ CẦN LẤY sớm nhất lên đầu (chưa hẹn giờ xuống cuối), cùng giờ → ưu tiên cao trước;
/// đã giao: giao mới nhất lên đầu.
int compareBoardTasks(ProductionTask a, ProductionTask b) {
  final sr = (_statusRank[a.status] ?? 1) - (_statusRank[b.status] ?? 1);
  if (sr != 0) return sr;
  if (a.status == 'delivered' && b.status == 'delivered') {
    return (b.deliveredAt ?? DateTime(0)).compareTo(a.deliveredAt ?? DateTime(0));
  }
  final ad = a.dueAt;
  final bd = b.dueAt;
  if (ad != bd) {
    if (ad == null) return 1;
    if (bd == null) return -1;
    final c = ad.compareTo(bd);
    if (c != 0) return c;
  }
  if (a.priority != b.priority) return b.priority - a.priority;
  return a.id - b.id;
}

/// Nhóm hiển thị trong 1 tab (tiêu đề chỉ hiện khi tab có ≥ 2 nhóm).
String _sectionOf(ProductionTask t) {
  final r = _statusRank[t.status] ?? 1;
  if (r == 2) return 'delivered';
  if (r == 1) return 'finished';
  return 'open';
}

const _sectionLabels = {'open': 'Cần làm · giờ lấy sớm trước', 'finished': 'Đã xong', 'delivered': 'Đã giao'};

/// Chế độ "Đang làm · Chờ nhận việc · Dự kiến" (server `board.sections = 'priority'`): mỗi tab chia 3 phần theo ưu tiên.
/// Giống priorityBucket ở src/lib/production/board.ts: 2 = Cao (Cao + Gấp), 1 = Bình thường, 0 = Thấp.
int priorityBucket(int p) => p >= 2 ? 2 : (p <= 0 ? 0 : 1);
const _priorityLabels = {2: 'Ưu tiên cao', 1: 'Bình thường', 0: 'Ưu tiên thấp'};
const otherColumn = BoardColumn(otherTabId, 'Khác', Icons.more_horiz);

/// Server cũ (chưa trả cấu hình tab). Không còn tab "Đã giao": việc xong nằm ở màn "Đã hoàn thành".
const boardColumns = [
  BoardColumn('later', 'Hôm sau', Icons.event_outlined),
  BoardColumn('pickup', 'Tại CH · hôm nay', Icons.storefront_outlined),
  BoardColumn('ship', 'Đi ship · hôm nay', Icons.local_shipping_outlined),
  BoardColumn('doing', 'Đang làm', Icons.whatshot_outlined),
  BoardColumn('done', 'Đã xong', Icons.check_circle_outline),
  BoardColumn('received', 'CH đã nhận', Icons.inventory_2_outlined),
];

/// Việc thuộc cột nào. Việc chưa làm: hạn sau hôm nay → "Hôm sau"; hôm nay / trễ / chưa hẹn → theo hình thức nhận.
String columnOf(ProductionTask t) {
  switch (t.status) {
    case 'doing':
    case 'done':
    case 'received':
    case 'delivered':
      return t.status;
  }
  final d = t.dueAt;
  if (d != null) {
    final now = DateTime.now();
    final endOfToday = DateTime(now.year, now.month, now.day + 1);
    if (!d.isBefore(endOfToday)) return 'later';
  }
  return t.isShip ? 'ship' : 'pickup';
}

class TasksScreen extends StatefulWidget {
  const TasksScreen({super.key});

  @override
  State<TasksScreen> createState() => _TasksScreenState();
}

class _TasksScreenState extends State<TasksScreen> with WidgetsBindingObserver, TickerProviderStateMixin {
  /// Tab đang dùng (theo cấu hình server). Đổi danh sách tab → dựng lại TabController, giữ tab đang xem.
  List<BoardColumn> _cols = boardColumns;
  String _initialTab = 'pickup';
  late TabController _tabs = TabController(length: boardColumns.length, vsync: this, initialIndex: 1);
  bool _tabsFromServer = false;

  /// Tab chia 3 phần theo mức ưu tiên (chế độ Đang làm · Chờ nhận việc · Dự kiến)
  bool _prioritySections = false;

  /// Tìm theo tên việc, nội dung, bình luận, tên món / loại bánh (server lọc, không phân biệt dấu)
  final _search = TextEditingController();
  Timer? _searchDebounce;
  String _query = '';
  bool _mine = false;
  List<ProductionTask> _tasks = [];
  bool _loading = true;
  String? _error;
  Timer? _timer;
  final Set<int> _busyIds = {};

  /// Tab Giao hàng: false = "Sẵn sàng đi giao", true = "Dự kiến"
  bool _shipExpected = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _load();
      AppScope.of(context).loadStores().then((_) {
        if (mounted) setState(() {});
      });
      // Có thông báo việc lúc app đang mở (HubShell nhận) → tải lại
      _pushTick = AppScope.of(context).taskPushTick..addListener(_onPushTick);
    });
    _timer = Timer.periodic(const Duration(seconds: 60), (_) => _load(silent: true));
  }

  ValueNotifier<int>? _pushTick;
  void _onPushTick() => _load(silent: true);

  @override
  void dispose() {
    _pushTick?.removeListener(_onPushTick);
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    _searchDebounce?.cancel();
    _search.dispose();
    _tabs.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _load(silent: true);
  }

  Future<void> _load({bool silent = false}) async {
    if (!mounted) return;
    if (!silent) setState(() => _loading = true);
    final api = AppScope.of(context).api;
    try {
      final d = await api.get(
        '/api/production/tasks',
        query: {'status': 'board', if (_query.isNotEmpty) 'q': _query, if (_mine) 'mine': '1'},
      );
      if (!mounted) return;
      if (d['rights'] is Map)
        AppScope.of(context).rights = TaskRights.fromJson((d['rights'] as Map).cast<String, dynamic>());
      // Việc đã xong bước cuối quy trình → không nằm trên bảng (xem ở màn "Đã hoàn thành")
      final tasks = ((d['tasks'] as List?) ?? const [])
          .map((e) => ProductionTask((e as Map).cast<String, dynamic>()))
          .where((t) => !t.isFinished)
          .toList();
      setState(() {
        _tasks = tasks;
        _error = null;
      });
      _applyBoard(d['board'], tasks);
    } catch (e) {
      if (mounted && !silent) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted && !silent) setState(() => _loading = false);
    }
  }

  /// Đọc cấu hình tab từ server; có việc không khớp tab nào → thêm tab "Khác".
  void _applyBoard(dynamic board, List<ProductionTask> tasks) {
    var cols = _cols;
    var initial = _initialTab;
    if (board is Map && board['tabs'] is List) {
      _tabsFromServer = true;
      _prioritySections = board['sections'] == 'priority';
      cols = [
        for (final e in board['tabs'] as List)
          if (e is Map && '${e['id'] ?? ''}'.isNotEmpty && e['finishedOnly'] != true)
            BoardColumn(
              '${e['id']}',
              '${e['label'] ?? ''}',
              boardIcons['${e['icon']}'] ?? Icons.list_alt,
              ship: e['ship'] == true,
            ),
      ];
      if (cols.isEmpty) cols = boardColumns;
      initial = '${board['initialTab'] ?? cols.first.id}';
    }
    cols = cols.where((c) => c.id != otherTabId).toList();
    if (_tabsFromServer && tasks.any((t) => t.boardTab == otherTabId)) cols = [...cols, otherColumn];
    _setColumns(cols, initial);
  }

  void _setColumns(List<BoardColumn> cols, String initial) {
    final firstLoad = !_tabsFromServerApplied && _tabsFromServer;
    final sameIds =
        cols.length == _cols.length &&
        [for (var i = 0; i < cols.length; i++) cols[i].id == _cols[i].id].every((x) => x);
    if (sameIds) {
      setState(() {
        _cols = cols; // tên / icon có thể đổi
        _initialTab = initial;
      });
      if (firstLoad) {
        final i = cols.indexWhere((c) => c.id == initial);
        if (i >= 0) _tabs.index = i;
        _tabsFromServerApplied = true;
      }
      return;
    }
    // Giữ tab đang xem nếu còn; mở app lần đầu → tab mở sẵn theo cấu hình
    final currentId = _cols.isNotEmpty && _tabs.index < _cols.length ? _cols[_tabs.index].id : null;
    var idx = cols.indexWhere((c) => c.id == (firstLoad ? initial : currentId));
    if (idx < 0) idx = cols.indexWhere((c) => c.id == initial);
    final old = _tabs;
    setState(() {
      _cols = cols;
      _initialTab = initial;
      _tabs = TabController(length: cols.length, vsync: this, initialIndex: idx < 0 ? 0 : idx);
    });
    _tabsFromServerApplied = true;
    WidgetsBinding.instance.addPostFrameCallback((_) => old.dispose());
  }

  bool _tabsFromServerApplied = false;

  Map<String, List<ProductionTask>> get _byColumn {
    final m = {for (final c in _cols) c.id: <ProductionTask>[]};
    for (final t in _tasks) {
      // Server mới gắn sẵn BoardTab; server cũ → tự chia như trước
      final id = _tabsFromServer ? (t.boardTab ?? otherTabId) : columnOf(t);
      (m[id] ?? m[otherTabId])?.add(t);
    }
    for (final list in m.values) {
      list.sort(
        _prioritySections
            ? (a, b) {
                final p = priorityBucket(b.priority) - priorityBucket(a.priority);
                return p != 0 ? p : compareBoardTasks(a, b);
              }
            : compareBoardTasks,
      );
    }
    return m;
  }

  Future<void> _openTask(ProductionTask t) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => TaskDetailScreen(taskId: t.id, initial: t),
      ),
    );
    _load(silent: true);
  }

  /// Nút nhanh trên thẻ: bước tiếp theo của quy trình (bước cần ảnh mở màn chụp).
  Future<void> _quick(ProductionTask t, WorkflowStep step) async {
    setState(() => _busyIds.add(t.id));
    try {
      final updated = await runWorkflowStep(context, t, step);
      if (updated != null) await _load(silent: true);
    } finally {
      if (mounted) setState(() => _busyIds.remove(t.id));
    }
  }

  Future<void> _openFinished() async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const FinishedTasksScreen()));
    _load(silent: true);
  }

  Future<void> _create({bool wasteOnly = false}) async {
    final created = await Navigator.of(context)
        .push<bool>(MaterialPageRoute(builder: (_) => CreateTaskScreen(wasteOnly: wasteOnly), fullscreenDialog: true));
    if (created == true) _load();
  }

  Future<void> _transfer() async {
    final created = await Navigator.of(context)
        .push<bool>(MaterialPageRoute(builder: (_) => const TransferScreen(), fullscreenDialog: true));
    if (created == true) _load();
  }

  Future<void> _openViolations() async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const ViolationsScreen()));
  }

  /// Menu của nút "+": quản lý "Lên việc" (có cả Hủy hàng), nhân viên khác "Hủy hàng hỏng"; mọi người: gọi nguyên liệu,
  /// chuyển hàng (khi > 1 cửa hàng), việc đã hoàn thành, vi phạm.
  Future<void> _openMenu() async {
    final session = AppScope.of(context);
    final actions = <(IconData, String, String?, Color?, Future<void> Function())>[
      if (session.canAssign)
        (
          Icons.add_task,
          'Lên việc',
          'Bánh đặt, bánh lẻ, đơn sỉ, hủy hàng...',
          const Color(Brand.orange),
          () => _create(),
        )
      else
        (
          Icons.delete_sweep_outlined,
          'Hủy hàng hỏng',
          'Bánh hỏng chưa tới hạn',
          const Color(Brand.danger),
          () => _create(wasteOnly: true),
        ),
      (Icons.inventory_2_outlined, 'Gọi nguyên liệu', 'Bếp gọi hàng từ kho', null, _requestMaterial),
      if (session.stores.length > 1)
        (Icons.local_shipping_outlined, 'Chuyển hàng', 'Từ xưởng ra cửa hàng, giữa các cửa hàng', null, _transfer),
      (Icons.task_alt, 'Đã hoàn thành', 'Việc xong quy trình 3 ngày gần đây', null, _openFinished),
      (Icons.gavel_outlined, 'Vi phạm', 'Lỗi ghi trên từng việc, phản ánh, chốt lỗi', null, _openViolations),
    ];
    final picked = await showModalBottomSheet<int>(
      context: context,
      showDragHandle: true,
      builder: (c) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final (i, a) in actions.indexed)
              ListTile(
                leading: CircleAvatar(
                  backgroundColor: (a.$4 ?? const Color(Brand.brown)).withValues(alpha: 0.1),
                  foregroundColor: a.$4 ?? const Color(Brand.brown),
                  child: Icon(a.$1),
                ),
                title: Text(a.$2, style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: a.$3 == null ? null : Text(a.$3!),
                onTap: () => Navigator.pop(c, i),
              ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
    if (picked != null && mounted) await actions[picked].$5();
  }

  Future<void> _requestMaterial() async {
    final created = await Navigator.of(context)
        .push<bool>(MaterialPageRoute(builder: (_) => const MaterialRequestScreen(), fullscreenDialog: true));
    if (created == true) _load();
  }

  @override
  Widget build(BuildContext context) {
    final cols = _byColumn;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Công việc'),
        actions: [
          const NotificationBell(),
          IconButton(
            tooltip: 'Cài đặt',
            icon: const Icon(Icons.settings_outlined),
            onPressed: () =>
                Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const SettingsScreen())),
          ),
        ],
        bottom: TabBar(
          controller: _tabs,
          isScrollable: true,
          tabAlignment: TabAlignment.start,
          tabs: [
            for (final c in _cols)
              Tab(
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(c.icon, size: 18),
                    const SizedBox(width: 6),
                    Text(c.label),
                    if (cols[c.id]!.isNotEmpty) ...[const SizedBox(width: 6), _CountBadge(cols[c.id]!)],
                  ],
                ),
              ),
          ],
        ),
      ),
      // 1 nút "+" gọn ở góc phải dưới → menu: lên việc / hủy hàng, gọi NVL, chuyển hàng, đã hoàn thành, vi phạm
      floatingActionButton: FloatingActionButton(
        heroTag: 'fab-menu',
        tooltip: 'Thêm / mở rộng',
        onPressed: _openMenu,
        child: const Icon(Icons.add, size: 28),
      ),
      body: Column(
        children: [
          _filters(),
          if (_error != null)
            MaterialBanner(
              content: Text(_error!),
              actions: [TextButton(onPressed: _load, child: const Text('Thử lại'))],
            ),
          Expanded(
            child: _loading && _tasks.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : TabBarView(
                    controller: _tabs,
                    children: [for (final c in _cols) c.ship ? _shipTab(c, cols[c.id]!) : _columnList(c, cols[c.id]!)],
                  ),
          ),
        ],
      ),
    );
  }

  void _onSearchChanged(String v) {
    setState(() {}); // hiện / ẩn nút xoá
    _searchDebounce?.cancel();
    _searchDebounce = Timer(const Duration(milliseconds: 400), () {
      final q = v.trim();
      if (q == _query) return;
      _query = q;
      _load();
    });
  }

  void _clearSearch() {
    _search.clear();
    _searchDebounce?.cancel();
    setState(() {});
    if (_query.isEmpty) return;
    _query = '';
    _load();
  }

  Widget _filters() {
    return Container(
      color: Colors.white,
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
      child: Row(
        children: [
          Expanded(
            child: TextField(
              controller: _search,
              onChanged: _onSearchChanged,
              textInputAction: TextInputAction.search,
              onSubmitted: (v) {
                _searchDebounce?.cancel();
                _query = v.trim();
                _load();
              },
              decoration: InputDecoration(
                isDense: true,
                hintText: 'Tìm khách, món, nội dung',
                prefixIcon: const Icon(Icons.search, size: 20),
                suffixIcon: _search.text.isEmpty
                    ? null
                    : IconButton(icon: const Icon(Icons.close, size: 18), onPressed: _clearSearch),
              ),
            ),
          ),
          const SizedBox(width: 8),
          FilterChip(
            label: const Text('Của tôi'),
            selected: _mine,
            onSelected: (v) {
              setState(() => _mine = v);
              _load();
            },
          ),
        ],
      ),
    );
  }

  Widget _columnList(BoardColumn c, List<ProductionTask> list) {
    return RefreshIndicator(
      onRefresh: _load,
      child: list.isEmpty
          ? ListView(
              children: [
                const SizedBox(height: 120),
                Icon(c.icon, size: 48, color: Color(Brand.faint)),
                const SizedBox(height: 12),
                Text(
                  'Không có việc',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Color(Brand.muted)),
                ),
              ],
            )
          : ListView(
              padding: const EdgeInsets.only(top: 8, bottom: 96),
              children: [
                for (final (i, t) in list.indexed) ...[
                  if (_prioritySections)
                    if (i == 0 || priorityBucket(list[i - 1].priority) != priorityBucket(t.priority))
                      _PrioritySectionHeader(
                        bucket: priorityBucket(t.priority),
                        count: list.where((x) => priorityBucket(x.priority) == priorityBucket(t.priority)).length,
                      )
                    else
                      const SizedBox.shrink()
                  else if (list.map(_sectionOf).toSet().length > 1 &&
                      (i == 0 || _sectionOf(list[i - 1]) != _sectionOf(t)))
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 10, 16, 4),
                      child: Text(
                        _sectionLabels[_sectionOf(t)] ?? '',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(Brand.muted)),
                      ),
                    ),
                  _TaskCard(
                    task: t,
                    busy: _busyIds.contains(t.id),
                    rights: AppScope.of(context).effectiveRights,
                    onTap: () => _openTask(t),
                    onQuick: (s) => _quick(t, s),
                  ),
                ],
              ],
            ),
    );
  }

  /// Tab Giao hàng chia 2 phần:
  ///  - Sẵn sàng đi giao = hàng ship đã làm xong, chưa giao (việc của tab)
  ///  - Dự kiến = đơn ship còn đang chờ làm / đang làm (để shipper biết trước sắp đi đâu)
  /// Thẻ ưu tiên ĐỊA CHỈ giao (bấm mở bản đồ), rồi khách + SĐT (bấm gọi), giờ giao.
  Widget _shipTab(BoardColumn c, List<ProductionTask> ready) {
    final expected = _tasks.where((t) => t.isShip && t.isOpen).toList()..sort(compareBoardTasks);
    final list = _shipExpected ? expected : ready;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
          child: SizedBox(
            width: double.infinity,
            child: SegmentedButton<bool>(
              showSelectedIcon: false,
              segments: [
                ButtonSegment(value: false, label: Text('Sẵn sàng đi giao (${ready.length})')),
                ButtonSegment(value: true, label: Text('Dự kiến (${expected.length})')),
              ],
              selected: {_shipExpected},
              onSelectionChanged: (v) => setState(() => _shipExpected = v.first),
            ),
          ),
        ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: _load,
            child: list.isEmpty
                ? ListView(
                    children: [
                      const SizedBox(height: 100),
                      Icon(c.icon, size: 48, color: Color(Brand.faint)),
                      const SizedBox(height: 12),
                      Text(
                        _shipExpected ? 'Không có đơn ship nào đang chờ làm' : 'Chưa có hàng sẵn sàng đi giao',
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: Color(Brand.muted)),
                      ),
                    ],
                  )
                : ListView(
                    padding: const EdgeInsets.only(top: 4, bottom: 96),
                    children: [
                      for (final t in list)
                        _ShipCard(
                          task: t,
                          expected: _shipExpected,
                          busy: _busyIds.contains(t.id),
                          rights: AppScope.of(context).effectiveRights,
                          onTap: () => _openTask(t),
                          onQuick: (s) => _quick(t, s),
                          onCallShip: () async {
                            if (await openCallShip(context, t)) _load(silent: true);
                          },
                        ),
                    ],
                  ),
          ),
        ),
      ],
    );
  }
}

/// Thẻ đơn giao hàng: địa chỉ to nhất, bấm mở bản đồ; khách + SĐT bấm gọi.
class _ShipCard extends StatelessWidget {
  const _ShipCard({
    required this.task,
    required this.expected,
    required this.onTap,
    required this.onQuick,
    required this.rights,
    required this.onCallShip,
    this.busy = false,
  });
  final ProductionTask task;
  final bool expected;
  final VoidCallback onCallShip;
  final VoidCallback onTap;
  final void Function(WorkflowStep step) onQuick;
  final TaskRights rights;
  final bool busy;

  Future<void> _launch(BuildContext context, Uri uri) async {
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication).catchError((_) => false);
    if (!ok && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Không mở được ứng dụng trên máy')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = task;
    final address = (t.address ?? '').trim();
    final phone = (t.phone ?? '').replaceAll(RegExp(r'[^0-9+]'), '');
    final name = (t.customerName ?? '').trim();
    final items = t.items.map(fmtItem).join(' · ');
    final quickSteps = expected || t.status == 'todo'
        ? <WorkflowStep>[]
        : t.nextSteps.where(rights.canDo).take(2).toList();
    final due = t.dueAt;
    final late = due != null && due.isBefore(DateTime.now());

    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
      elevation: 0,
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: late && !expected ? Color(Brand.dangerSoft) : Color(Brand.line)),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // 1. Địa chỉ giao
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Icon(
                      Icons.location_on,
                      size: 22,
                      color: address.isEmpty ? Color(Brand.dangerMid) : const Color(Brand.orange),
                    ),
                  ),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      address.isEmpty ? 'Chưa có địa chỉ giao' : address,
                      style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w700,
                        height: 1.3,
                        color: address.isEmpty ? Color(Brand.danger) : Color(Brand.brown),
                      ),
                    ),
                  ),
                  if (address.isNotEmpty)
                    IconButton(
                      tooltip: 'Mở bản đồ',
                      visualDensity: VisualDensity.compact,
                      icon: const Icon(Icons.map_outlined, color: Color(Brand.orange)),
                      onPressed: () => _launch(
                        context,
                        Uri.https('www.google.com', '/maps/search/', {'api': '1', 'query': address}),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 6),
              // 2. Khách + SĐT
              Row(
                children: [
                  const Icon(Icons.person_outline, size: 18, color: Color(Brand.muted)),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      [if (name.isNotEmpty) name, if (phone.isNotEmpty) phone].join(' · ').ifEmpty(t.title),
                      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  if (phone.isNotEmpty)
                    IconButton(
                      tooltip: 'Gọi khách',
                      visualDensity: VisualDensity.compact,
                      icon: Icon(Icons.call, color: Color(Brand.good)),
                      onPressed: () => _launch(context, Uri(scheme: 'tel', path: phone)),
                    ),
                ],
              ),
              // 3. Giờ giao
              Row(
                children: [
                  Icon(Icons.schedule, size: 18, color: late ? Color(Brand.danger) : Color(Brand.muted)),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      due == null ? 'Chưa hẹn giờ giao' : 'Giao ${fmtDue(due)} (${fmtCountdown(due)})',
                      style: TextStyle(
                        fontSize: 14,
                        color: late ? Color(Brand.danger) : Color(Brand.brown),
                        fontWeight: late ? FontWeight.w600 : null,
                      ),
                    ),
                  ),
                ],
              ),
              const Divider(height: 18),
              // 4. Hàng + mã đơn + trạng thái
              Row(
                children: [
                  KindChip(t),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      t.orderCode ?? t.code,
                      style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  StatusChip(t),
                ],
              ),
              if (items.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(items, maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
              ],
              if (expected && t.steps.isNotEmpty) ...[const SizedBox(height: 8), StepProgress(t)],
              if (t.ship != null) ShipStatusBox(task: t, onChanged: () {}, compact: true),
              if (!expected && t.canCallShip) ...[
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: busy ? null : onCallShip,
                    icon: const Icon(Icons.local_shipping_outlined, size: 18),
                    label: const Text('Gọi ship (Ahamove / Lalamove)'),
                  ),
                ),
              ],
              if (quickSteps.isNotEmpty) ...[
                const SizedBox(height: 10),
                Row(
                  children: [
                    for (var i = 0; i < quickSteps.length; i++) ...[
                      if (i > 0) const SizedBox(width: 8),
                      Expanded(
                        child: (i == quickSteps.length - 1 ? FilledButton.tonalIcon : OutlinedButton.icon)(
                          onPressed: busy ? null : () => onQuick(quickSteps[i]),
                          icon: Icon(quickSteps[i].requirePhoto ? Icons.photo_camera_outlined : Icons.check, size: 18),
                          label: Text(quickSteps[i].label, overflow: TextOverflow.ellipsis),
                        ),
                      ),
                    ],
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

extension on String {
  String ifEmpty(String other) => isEmpty ? other : this;
}

/// Tiêu đề phần ưu tiên trong tab (Ưu tiên cao / Bình thường / Ưu tiên thấp).
class _PrioritySectionHeader extends StatelessWidget {
  const _PrioritySectionHeader({required this.bucket, required this.count});
  final int bucket;
  final int count;

  @override
  Widget build(BuildContext context) {
    final color = bucket == 2
        ? const Color(Brand.danger)
        : (bucket == 1 ? const Color(Brand.sub) : const Color(Brand.muted));
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
      child: Row(
        children: [
          Container(
            width: 4,
            height: 14,
            decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(2)),
          ),
          const SizedBox(width: 8),
          Text(
            '${_priorityLabels[bucket]} · $count',
            style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: color),
          ),
        ],
      ),
    );
  }
}

class _CountBadge extends StatelessWidget {
  const _CountBadge(this.list);
  final List<ProductionTask> list;

  @override
  Widget build(BuildContext context) {
    final hot = list.any((t) => t.overdue || (t.isOpen && t.priority >= 3));
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
      decoration: BoxDecoration(
        color: hot ? Color(Brand.dangerMid) : Color(Brand.line),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Text(
        '${list.length}',
        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: hot ? Colors.white : Color(Brand.brown)),
      ),
    );
  }
}

class _TaskCard extends StatelessWidget {
  const _TaskCard({
    required this.task,
    required this.onTap,
    required this.onQuick,
    required this.rights,
    this.busy = false,
  });
  final ProductionTask task;
  final VoidCallback onTap;
  final void Function(WorkflowStep step) onQuick;
  final TaskRights rights;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final t = task;
    final items = t.items.map(fmtItem).join(' · ');
    final urgent = t.isOpen && t.priority >= 3;
    final notifyFailed = t.isOrder && !t.isOpen && t.notifyError != null;
    final thumbPhoto = t.photos.isNotEmpty ? t.photos.first : (t.refPhotos.isNotEmpty ? t.refPhotos.first : null);
    final thumb = thumbPhoto == null ? null : AppScope.of(context).api.absoluteUrl(thumbPhoto.url);
    final checkDone = t.checklist.where((c) => c.done).length;
    Widget badge(IconData icon, String text, {Color? color}) => Padding(
      padding: const EdgeInsets.only(right: 12),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: color ?? Color(Brand.muted)),
          const SizedBox(width: 3),
          Text(text, style: TextStyle(fontSize: 12, color: color ?? Color(Brand.muted))),
        ],
      ),
    );
    final badges = <Widget>[
      if (t.checklist.isNotEmpty)
        badge(
          Icons.checklist,
          '$checkDone/${t.checklist.length}',
          color: checkDone == t.checklist.length ? Color(Brand.good) : null,
        ),
      if (t.commentCount > 0) badge(Icons.chat_bubble_outline, '${t.commentCount}'),
      if (t.refPhotos.isNotEmpty) badge(Icons.photo_outlined, '${t.refPhotos.length} mẫu'),
    ];

    String timeText;
    switch (t.status) {
      case 'done':
        timeText = 'Xong ${fmtDateTime(t.completedAt)} · hẹn ${fmtDue(t.dueAt)}';
      case 'received':
        timeText = 'CH nhận ${fmtDateTime(t.receivedAt)} · hẹn ${fmtDue(t.dueAt)}';
      case 'delivered':
        timeText = 'Giao ${fmtDateTime(t.deliveredAt)}';
      default:
        timeText = fmtDue(t.dueAt);
    }

    // Nút nhanh = bước tiếp theo của quy trình mà tài khoản được làm (việc chưa nhận thì mở chi tiết)
    final quickSteps = t.status == 'todo' ? <WorkflowStep>[] : t.nextSteps.where(rights.canDo).take(2).toList();
    Widget? quick;
    if (quickSteps.isNotEmpty) {
      quick = Row(
        children: [
          for (var i = 0; i < quickSteps.length; i++) ...[
            if (i > 0) const SizedBox(width: 8),
            Expanded(
              child: (i == quickSteps.length - 1 ? FilledButton.tonalIcon : OutlinedButton.icon)(
                onPressed: busy ? null : () => onQuick(quickSteps[i]),
                icon: Icon(quickSteps[i].requirePhoto ? Icons.photo_camera_outlined : Icons.check, size: 18),
                label: Text(quickSteps[i].label, overflow: TextOverflow.ellipsis),
              ),
            ),
          ],
        ],
      );
    }

    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
      elevation: 0,
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(
          width: urgent ? 1.6 : 1,
          color: urgent ? Color(Brand.dangerMid) : (t.overdue ? Color(Brand.dangerSoft) : Color(Brand.line)),
        ),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  KindChip(t),
                  if (!t.isRetail) ...[
                    const SizedBox(width: 8),
                    Icon(
                      t.isShip ? Icons.local_shipping_outlined : Icons.storefront_outlined,
                      size: 14,
                      color: Color(Brand.muted),
                    ),
                    const SizedBox(width: 2),
                    Text(t.isShip ? 'Ship' : 'Tại CH', style: const TextStyle(fontSize: 12, color: Color(Brand.muted))),
                  ],
                  const SizedBox(width: 8),
                  PriorityChip(t.priority),
                  const Spacer(),
                  StatusChip(t),
                ],
              ),
              const SizedBox(height: 6),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(t.title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, height: 1.3)),
                        if (items.isNotEmpty) ...[
                          const SizedBox(height: 4),
                          Text(items, maxLines: 2, overflow: TextOverflow.ellipsis),
                        ],
                      ],
                    ),
                  ),
                  if (thumb != null) ...[const SizedBox(width: 10), NetPhoto(url: thumb, size: 64)],
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Icon(Icons.schedule, size: 16, color: t.overdue ? Color(Brand.danger) : Color(Brand.muted)),
                  const SizedBox(width: 4),
                  Expanded(
                    child: Text(
                      t.isOpen && t.dueAt != null ? '$timeText (${fmtCountdown(t.dueAt)})' : timeText,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 13,
                        color: t.overdue ? Color(Brand.danger) : Color(Brand.muted),
                        fontWeight: t.overdue ? FontWeight.w600 : null,
                      ),
                    ),
                  ),
                  if (t.assignedTo != null && t.isOpen)
                    Text(t.assignedTo!, style: const TextStyle(fontSize: 12, color: Color(Brand.muted)))
                  else if (t.assignedGroupName != null && t.isOpen) ...[
                    const Icon(Icons.groups_outlined, size: 14, color: Color(Brand.muted)),
                    const SizedBox(width: 3),
                    Text(t.assignedGroupName!, style: const TextStyle(fontSize: 12, color: Color(Brand.muted))),
                  ],
                ],
              ),
              if (t.helpers.isNotEmpty && !t.isFinished) ...[
                const SizedBox(height: 4),
                Text(
                  'Hỗ trợ: ${t.helpers.join(', ')}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(Brand.sub)),
                ),
              ],
              if (badges.isNotEmpty) ...[const SizedBox(height: 6), Row(children: badges)],
              if (t.steps.isNotEmpty && t.status != 'cancelled') ...[const SizedBox(height: 8), StepProgress(t)],
              if (notifyFailed) ...[
                const SizedBox(height: 6),
                Text('Chưa gửi được ảnh cho khách', style: TextStyle(fontSize: 12, color: Color(Brand.danger))),
              ],
              if (quick != null) ...[const SizedBox(height: 10), quick],
            ],
          ),
        ),
      ),
    );
  }
}
