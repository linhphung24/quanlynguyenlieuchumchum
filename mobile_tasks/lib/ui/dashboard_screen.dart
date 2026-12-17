import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../config.dart';
import '../features/attendance/hr_home_screen.dart';
import '../features/chat/realtime.dart';
import '../features/chat/ui/inbox_screen.dart';
import '../features/sales/sales_format.dart';
import '../features/sales/sales_screen.dart';
import '../models.dart';
import '../session.dart';
import 'account_screen.dart';
import 'settings_screen.dart';
import 'task_detail_screen.dart';
import 'tasks_screen.dart';
import 'user_avatar.dart';
import 'widgets.dart';
import 'notifications_screen.dart';

/// Màn chính của app "Chum Chum": mỗi phân hệ tài khoản được dùng là 1 ô (kèm số liệu nhanh từ
/// `GET /api/mobile/dashboard`), bên dưới là việc bếp cần chú ý.
class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> with WidgetsBindingObserver {
  Map<String, dynamic>? _d;
  String? _error;
  bool _loading = true;
  Timer? _timer;
  Timer? _debounce;
  StreamSubscription<ChatEvent>? _chatSub;
  ValueNotifier<int>? _pushTick;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final s = AppScope.of(context);
      _pushTick = s.taskPushTick..addListener(_soon);
      // Tin nhắn / hội thoại đổi → cập nhật số chưa đọc (gộp nhiều sự kiện trong 1,5 giây)
      if (s.has(AppModule.chat)) {
        _chatSub = s.chat.realtime.events.listen((e) {
          if (e.type == 'message' || e.type == 'thread' || e.type == 'ready') _soon();
        });
      }
      _load();
    });
    _timer = Timer.periodic(const Duration(seconds: 60), (_) => _load());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    _debounce?.cancel();
    _chatSub?.cancel();
    _pushTick?.removeListener(_soon);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _load();
  }

  void _soon() {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 1500), _load);
  }

  Future<void> _load() async {
    if (!mounted) return;
    try {
      final d = await AppScope.of(context).api.get('/api/mobile/dashboard');
      if (!mounted) return;
      setState(() {
        _d = (d as Map).cast<String, dynamic>();
        _error = null;
      });
      final mods = _d?['modules'];
      if (mods is List && mods.isNotEmpty) AppScope.of(context).updateModules([for (final e in mods) '$e']);
      // Tên / ảnh / chức vụ mới nhất (quản trị vừa đổi chức vụ, đổi ảnh trên máy khác)
      final me = _d?['me'];
      if (me is Map) AppScope.of(context).updateMe(me.cast<String, dynamic>());
      // Nhiều cửa hàng: danh sách được làm việc + cửa hàng server đang dùng
      final st = _d?['stores'];
      if (st is List) {
        await AppScope.of(context).updateStores([
          for (final e in st)
            if (e is Map) StoreBrief.fromJson(e.cast<String, dynamic>()),
        ], (_d?['storeId'] as num?)?.toInt());
      }
    } catch (e) {
      // Server chưa cập nhật (404) → vẫn hiện các ô, chỉ không có số liệu
      if (mounted) setState(() => _error = e is ApiException && e.status == 404 ? null : errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Map<String, dynamic>? _part(String k) {
    final v = _d?[k];
    return v is Map && v['error'] == null ? v.cast<String, dynamic>() : null;
  }

  Future<void> _go(Widget screen) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen));
    _load();
  }

  /// Chọn cửa hàng đang làm việc (chỉ hiện khi được làm ở > 1 cửa hàng).
  Widget _storePicker(Session s) {
    if (s.stores.length < 2) return const SizedBox.shrink();
    final cur = s.currentStore;
    return PopupMenuButton<int>(
      tooltip: 'Cửa hàng đang làm việc',
      initialValue: cur?.id,
      onSelected: (id) async {
        await s.selectStore(id);
        if (!mounted) return;
        setState(() => _loading = true);
        _load();
      },
      itemBuilder: (_) => [
        for (final st in s.stores)
          PopupMenuItem(
            value: st.id,
            child: Row(
              children: [
                Icon(st.isProduction ? Icons.factory_outlined : Icons.storefront_outlined, size: 18),
                const SizedBox(width: 8),
                Text(st.name),
              ],
            ),
          ),
      ],
      child: Container(
        constraints: const BoxConstraints(maxWidth: 130),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          border: Border.all(color: Colors.white38),
          borderRadius: BorderRadius.circular(20),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.storefront_outlined, size: 16, color: Colors.white),
            const SizedBox(width: 4),
            Flexible(
              child: Text(
                cur?.name ?? 'Chọn cửa hàng',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Colors.white),
              ),
            ),
          ],
        ),
      ),
    );
  }

  String _greeting() {
    final h = DateTime.now().hour;
    if (h < 11) return 'Chào buổi sáng';
    if (h < 14) return 'Chào buổi trưa';
    if (h < 18) return 'Chào buổi chiều';
    return 'Chào buổi tối';
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final tiles = <Widget>[
      if (s.has(AppModule.chat)) _chatTile(),
      if (s.has(AppModule.tasks)) _tasksTile(),
      if (s.hasSales) _salesTile(),
      if (s.has(AppModule.attendance)) _attendanceTile(),
    ];
    final upcoming = (_part('tasks')?['upcoming'] as List?) ?? const [];

    return Scaffold(
      appBar: AppBar(
        titleSpacing: 12,
        toolbarHeight: 56,
        backgroundColor: const Color(Brand.brown),
        foregroundColor: Colors.white,
        // Góc trái: ảnh + tên + chức vụ (bấm để mở Tài khoản của tôi)
        title: ListenableBuilder(
          listenable: s,
          builder: (context, _) => InkWell(
            borderRadius: BorderRadius.circular(32),
            onTap: () => _go(const AccountScreen()),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: [
                  Hero(
                    tag: 'me-avatar',
                    child: UserAvatar(name: s.displayName, url: s.avatarUrl, size: 38),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          '${_greeting()},',
                          style: const TextStyle(fontSize: 12, color: Color(0xFFC9B39C), fontWeight: FontWeight.w400),
                        ),
                        Text(
                          s.displayName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: Colors.white),
                        ),
                        Text(
                          s.positionLabel,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 12, color: Color(0xFFE9A56E), fontWeight: FontWeight.w600),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        actions: [
          ListenableBuilder(listenable: s, builder: (context, _) => _storePicker(s)),
          if (s.has(AppModule.tasks)) const NotificationBell(),
          IconButton(
            tooltip: 'Cài đặt',
            icon: const Icon(Icons.settings_outlined),
            onPressed: () => _go(const SettingsScreen()),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            _hero(s),
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_error != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Text(_error!, style: TextStyle(color: Color(Brand.danger))),
                    ),
                  LayoutBuilder(
                    builder: (context, c) {
                      // 2 cột trên điện thoại, 3 cột khi màn rộng
                      final cols = c.maxWidth >= 600 ? 3 : 2;
                      final w = (c.maxWidth - (cols - 1) * 10) / cols;
                      return Wrap(
                        spacing: 10,
                        runSpacing: 10,
                        children: [for (final t in tiles) SizedBox(width: w, child: t)],
                      );
                    },
                  ),
                  if (s.has(AppModule.tasks) && upcoming.isNotEmpty) ...[
                    const SizedBox(height: 20),
                    const Padding(
                      padding: EdgeInsets.only(left: 4, bottom: 6),
                      child: Text('Việc bếp cần chú ý', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5)),
                    ),
                    Card(
                      elevation: 0,
                      color: Colors.white,
                      margin: EdgeInsets.zero,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
                      clipBehavior: Clip.antiAlias,
                      child: Column(
                        children: [
                          for (final (i, t) in upcoming.whereType<Map>().indexed) ...[
                            if (i > 0) const Divider(height: 1),
                            _UpcomingTile(
                              t.cast<String, dynamic>(),
                              onTap: () => _go(TaskDetailScreen(taskId: asNum(t['Id']).toInt())),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                  if (_loading && _d == null)
                    const Padding(
                      padding: EdgeInsets.all(24),
                      child: Center(child: CircularProgressIndicator()),
                    ),
                  const SizedBox(height: 20),
                  const Padding(
                    padding: EdgeInsets.only(left: 4, bottom: 6),
                    child: Text('Tài khoản', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5)),
                  ),
                  ListenableBuilder(listenable: s, builder: (context, _) => _accountCard(s)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Phần đầu nền nâu (kiểu C): 1 con số quan trọng nhất của người dùng — doanh thu ca đang mở,
  /// không có thì việc bếp cần làm, rồi tin chat chưa đọc.
  Widget _hero(Session s) {
    String? label;
    String? value;
    String? sub;
    final sales = _part('sales');
    final shift = sales?['shift'];
    final tasks = _part('tasks');
    final chat = _part('chat');
    if (s.has(AppModule.sales) && shift is Map) {
      label = 'Doanh thu ca đang mở';
      value = fmtMoney(shift['TotalSales']);
      sub =
          'Tiền mặt ${fmtMoneyShort(shift['CashSales'])} · Chuyển khoản ${fmtMoneyShort(shift['QRSales'])} · '
          '${asNum(shift['TotalOrders']).toInt()} đơn';
    } else if (s.has(AppModule.tasks) && tasks != null) {
      label = 'Việc bếp cần làm';
      value = '${asNum(tasks['todo']).toInt()}';
      sub = '${asNum(tasks['doing']).toInt()} đang làm · ${asNum(tasks['overdue']).toInt()} trễ hạn';
    } else if (s.has(AppModule.chat) && chat != null) {
      label = 'Tin chat chưa đọc';
      value = '${asNum(chat['unread']).toInt()}';
      sub = '${asNum(chat['open']).toInt()} hội thoại đang mở';
    }
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 2, 16, 18),
      decoration: const BoxDecoration(
        color: Color(Brand.brown),
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(22)),
      ),
      child: value == null
          ? const SizedBox(height: 4)
          : Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label!, style: const TextStyle(fontSize: 13, color: Color(0xFFC9B39C))),
                const SizedBox(height: 2),
                FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: Text(
                    value,
                    style: const TextStyle(
                      fontSize: 28,
                      fontWeight: FontWeight.w800,
                      color: Colors.white,
                      letterSpacing: -1,
                    ),
                  ),
                ),
                if (sub != null) Text(sub, style: const TextStyle(fontSize: 13, color: Color(0xFFC9B39C))),
              ],
            ),
    );
  }

  Widget _accountCard(Session s) {
    return Card(
      elevation: 0,
      color: Colors.white,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      clipBehavior: Clip.antiAlias,
      child: Column(
        children: [
          ListTile(
            leading: UserAvatar(name: s.displayName, url: s.avatarUrl, size: 40),
            title: Text(s.displayName, style: const TextStyle(fontWeight: FontWeight.w600)),
            subtitle: Text([s.positionLabel, '${s.user['Username'] ?? ''}'].where((e) => e.isNotEmpty).join(' · ')),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => _go(const AccountScreen()),
          ),
          const Divider(height: 1),
          ListTile(
            dense: true,
            leading: const Icon(Icons.badge_outlined),
            title: const Text('Thông tin cá nhân'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => _go(const AccountScreen()),
          ),
          const Divider(height: 1),
          ListTile(
            dense: true,
            leading: const Icon(Icons.lock_reset_outlined),
            title: const Text('Đổi mật khẩu'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => _go(const ChangePasswordScreen()),
          ),
        ],
      ),
    );
  }

  /// Ô "Chấm công" → trang chủ Nhân sự (chấm công, đơn từ, bảng công, lịch làm, bảng lương).
  Widget _attendanceTile() {
    final a = _part('attendance');
    final on = a?['enabled'] == true;
    final isIn = a?['state'] == 'in';
    final last = parseTime(a?['lastPunchAt']);
    final pending = asNum(a?['pendingApprovals']).toInt();
    final payslips = asNum(a?['newPayslips']).toInt();
    final std = asNum(a?['standardDays']);
    final shift = a?['todayShift'];
    String two(int v) => v.toString().padLeft(2, '0');
    return _ModuleTile(
      icon: Icons.fingerprint,
      color: const Color(0xFF15803D),
      title: 'Chấm công',
      big: a == null ? null : (on ? _num(asNum(a['monthUnits'])) : '—'),
      bigLabel: on ? (std > 0 ? '/ ${_num(std)} công tháng' : 'công tháng') : '',
      alert: pending > 0 || payslips > 0,
      lines: [
        if (a != null && !on) 'Chưa được thiết lập chấm công',
        if (on) isIn && last != null ? 'Đang trong ca từ ${two(last.hour)}:${two(last.minute)}' : 'Chưa chấm vào',
        if (on) shift is String && shift.isNotEmpty ? 'Ca hôm nay: $shift' : 'Hôm nay không có ca',
        if (pending > 0) '$pending đơn chờ bạn duyệt',
        if (payslips > 0) '$payslips phiếu lương mới',
      ],
      onTap: () => _go(const HrHomeScreen()),
    );
  }

  static String _num(num v) => v == v.roundToDouble() ? '${v.toInt()}' : v.toStringAsFixed(1).replaceAll('.', ',');

  Widget _chatTile() {
    final c = _part('chat');
    final unread = asNum(c?['unread']).toInt();
    return _ModuleTile(
      icon: Icons.forum_outlined,
      color: const Color(0xFF0F766E),
      title: 'Chat khách hàng',
      big: c == null ? null : '$unread',
      bigLabel: 'chưa đọc',
      alert: unread > 0,
      lines: [
        if (c != null) '${asNum(c['open']).toInt()} hội thoại đang mở',
        if (c != null && asNum(c['mine']) > 0) '${asNum(c['mine']).toInt()} của tôi',
      ],
      onTap: () => _go(const InboxScreen()),
    );
  }

  Widget _tasksTile() {
    final t = _part('tasks');
    final overdue = asNum(t?['overdue']).toInt();
    return _ModuleTile(
      icon: Icons.cake_outlined,
      color: const Color(Brand.orange),
      title: 'Giao việc bếp',
      big: t == null ? null : '${asNum(t['todo']).toInt()}',
      bigLabel: 'cần làm',
      alert: overdue > 0,
      lines: [
        if (t != null) '${asNum(t['doing']).toInt()} đang làm · ${asNum(t['done']).toInt()} đã xong',
        if (overdue > 0) '$overdue việc trễ hạn',
        if (t != null && overdue == 0 && asNum(t['dueToday']) > 0) '${asNum(t['dueToday']).toInt()} việc hạn hôm nay',
      ],
      onTap: () => _go(const TasksScreen()),
    );
  }

  Widget _salesTile() {
    final p = _part('sales');
    final shift = p?['shift'];
    final awaiting = p?['awaiting'] == null ? null : asNum(p!['awaiting']).toInt();
    // Chỉ có quyền duyệt (không xem ca) → số lớn = đơn chờ duyệt
    final reviewOnly = !AppScope.of(context).has(AppModule.sales);
    return _ModuleTile(
      icon: Icons.point_of_sale_outlined,
      color: const Color(0xFF7C5A3A),
      title: 'Bán hàng',
      big: p == null
          ? null
          : reviewOnly
          ? '${awaiting ?? 0}'
          : (shift is Map ? fmtMoneyShort(shift['TotalSales']) : '—'),
      bigLabel: reviewOnly ? 'chờ duyệt HĐ' : (shift is Map ? 'ca đang mở' : 'chưa mở ca'),
      alert: (awaiting ?? 0) > 0,
      lines: [
        if (shift is Map) '${asNum(shift['TotalOrders']).toInt()} đơn · ${shift['CashierName'] ?? ''}',
        if (shift is Map) 'TM ${fmtMoneyShort(shift['CashSales'])} · CK ${fmtMoneyShort(shift['QRSales'])}',
        if (!reviewOnly && (awaiting ?? 0) > 0) '$awaiting đơn chờ duyệt HĐ',
      ],
      onTap: () => _go(const SalesScreen()),
    );
  }
}

class _ModuleTile extends StatelessWidget {
  const _ModuleTile({
    required this.icon,
    required this.color,
    required this.title,
    required this.onTap,
    this.big,
    this.bigLabel = '',
    this.lines = const [],
    this.alert = false,
  });

  final IconData icon;
  final Color color;
  final String title;
  final VoidCallback onTap;

  /// Số lớn (null = chưa có số liệu).
  final String? big;
  final String bigLabel;
  final List<String> lines;
  final bool alert;

  @override
  Widget build(BuildContext context) {
    // Kiểu C: ô có việc cần xử lý (alert) tô nền đỏ nhạt, chữ đỏ đậm; còn lại nền trắng
    const ink = Color(Brand.brown);
    final fg = alert ? const Color(0xFF8C1D16) : ink;
    final muted = alert ? const Color(0xFF8C1D16) : const Color(0xFF7A6656);
    return Material(
      color: alert ? const Color(0xFFFBD9D6) : Colors.white,
      borderRadius: BorderRadius.circular(20),
      child: InkWell(
        borderRadius: BorderRadius.circular(20),
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 118),
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    width: 30,
                    height: 30,
                    decoration: BoxDecoration(
                      color: alert ? Colors.white.withValues(alpha: 0.6) : color.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Icon(icon, color: color, size: 17),
                  ),
                  const Spacer(),
                  if (alert)
                    Container(
                      width: 10,
                      height: 10,
                      decoration: const BoxDecoration(color: Color(0xFFB3261E), shape: BoxShape.circle),
                    ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                title,
                style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: muted),
              ),
              const SizedBox(height: 4),
              Row(
                crossAxisAlignment: CrossAxisAlignment.baseline,
                textBaseline: TextBaseline.alphabetic,
                children: [
                  Flexible(
                    child: Text(
                      big ?? '—',
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 24,
                        fontWeight: FontWeight.w800,
                        color: fg,
                        letterSpacing: -0.8,
                        height: 1.15,
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  Flexible(
                    child: Text(
                      bigLabel,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: muted, fontWeight: FontWeight.w600),
                    ),
                  ),
                ],
              ),
              for (final l in lines)
                Text(
                  l,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12, color: muted),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _UpcomingTile extends StatelessWidget {
  const _UpcomingTile(this.t, {required this.onTap});
  final Map<String, dynamic> t;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final due = parseTime(t['DueAt']);
    final late = due != null && due.isBefore(DateTime.now());
    final urgent = asNum(t['Priority']) >= 3;
    return ListTile(
      dense: true,
      onTap: onTap,
      leading: Icon(
        t['Status'] == 'doing' ? Icons.local_fire_department_outlined : Icons.radio_button_unchecked,
        color: t['Status'] == 'doing' ? const Color(Brand.orange) : Color(Brand.faint),
      ),
      title: Text('${t['Title'] ?? ''}', maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text(
        [
          fmtDue(due),
          if (due != null) fmtCountdown(due),
          if ((t['AssignedTo'] ?? '').toString().isNotEmpty) '${t['AssignedTo']}',
        ].join(' · '),
        style: TextStyle(color: late ? Color(Brand.danger) : null),
      ),
      trailing: urgent
          ? Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              decoration: BoxDecoration(color: Color(Brand.dangerBgLight), borderRadius: BorderRadius.circular(20)),
              child: Text(
                'Gấp',
                style: TextStyle(color: Color(Brand.danger), fontSize: 12, fontWeight: FontWeight.w600),
              ),
            )
          : const Icon(Icons.chevron_right),
    );
  }
}
