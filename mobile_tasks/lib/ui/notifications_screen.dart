import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../api.dart';
import '../config.dart';
import '../features/sales/sales_format.dart';
import '../session.dart';
import 'task_detail_screen.dart';
import 'widgets.dart';

/// Chuông thông báo cá nhân: việc được giao cho tôi / tổ tôi, tới lượt tổ tôi làm bước, bình luận, vi phạm.
/// Server: `GET /api/me/notifications?count=1`, `GET /api/me/notifications`, `POST {action: read | read_all}`.
/// Tự cập nhật số chưa đọc khi có thông báo đẩy việc (`Session.taskPushTick`) và mỗi 60 giây.
class NotificationBell extends StatefulWidget {
  const NotificationBell({super.key, this.color});
  final Color? color;

  @override
  State<NotificationBell> createState() => _NotificationBellState();
}

class _NotificationBellState extends State<NotificationBell> {
  int _unread = 0;
  Timer? _timer;
  Session? _s;
  bool _unsupported = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_s != null) return;
    _s = AppScope.of(context);
    _s!.taskPushTick.addListener(_refresh);
    _timer = Timer.periodic(const Duration(seconds: 60), (_) => _refresh());
    _refresh();
  }

  @override
  void dispose() {
    _timer?.cancel();
    _s?.taskPushTick.removeListener(_refresh);
    super.dispose();
  }

  Future<void> _refresh() async {
    if (_unsupported) return;
    try {
      final r = await _s!.api.get('/api/me/notifications', query: {'count': '1'});
      if (mounted) setState(() => _unread = asNum((r as Map)['unread']).toInt());
    } catch (e) {
      // Server cũ chưa có chuông → ẩn số, không báo lỗi
      if (e is ApiException && e.status == 404) _unsupported = true;
    }
  }

  @override
  Widget build(BuildContext context) => IconButton(
    tooltip: 'Thông báo của tôi',
    color: widget.color,
    onPressed: () async {
      await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const NotificationsScreen()));
      _refresh();
    },
    icon: Badge(
      isLabelVisible: _unread > 0,
      label: Text(_unread > 99 ? '99+' : '$_unread'),
      backgroundColor: const Color(Brand.danger),
      child: Icon(_unread > 0 ? Icons.notifications_active : Icons.notifications_none),
    ),
  );
}

class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  List<Map<String, dynamic>>? _items;
  int _unread = 0;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final r = (await AppScope.of(context).api.get('/api/me/notifications', query: {'limit': '100'})) as Map;
      if (!mounted) return;
      setState(() {
        _items = [for (final i in (r['items'] as List? ?? const [])) (i as Map).cast<String, dynamic>()];
        _unread = asNum(r['unread']).toInt();
        _error = null;
      });
    } catch (e) {
      if (mounted) {
        setState(
          () => _error = e is ApiException && e.status == 404
              ? 'Server chưa hỗ trợ thông báo — cần cập nhật server'
              : errorMessage(e),
        );
      }
    }
  }

  Future<void> _readAll() async {
    try {
      await AppScope.of(context).api.post('/api/me/notifications', data: {'action': 'read_all'});
      _load();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    }
  }

  Future<void> _open(Map<String, dynamic> n) async {
    final s = AppScope.of(context);
    final taskId = n['TaskId'] == null ? null : asNum(n['TaskId']).toInt();
    // Mở việc → đánh dấu đã đọc mọi thông báo của việc đó
    s.api
        .post(
          '/api/me/notifications',
          data: {
            'action': 'read',
            if (taskId != null) 'taskId': taskId else 'ids': [n['Id']],
          },
        )
        .then((_) => _load())
        .catchError((Object _) {});
    if (taskId != null) {
      await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => TaskDetailScreen(taskId: taskId)));
    }
  }

  static IconData _icon(String kind) => switch (kind) {
    'task_comment' => Icons.chat_bubble_outline,
    'task_step' => Icons.groups_outlined,
    'task_urgent' => Icons.priority_high,
    'task_changed' => Icons.edit_note,
    'task_info' => Icons.info_outline,
    _ => Icons.assignment_ind_outlined,
  };

  String _when(DateTime? t) {
    if (t == null) return '';
    final d = DateTime.now().difference(t);
    if (d.inMinutes < 1) return 'Vừa xong';
    if (d.inMinutes < 60) return '${d.inMinutes} phút trước';
    if (d.inHours < 24) return '${d.inHours} giờ trước';
    return DateFormat('HH:mm dd/MM').format(t);
  }

  @override
  Widget build(BuildContext context) {
    final items = _items;
    return Scaffold(
      appBar: AppBar(
        title: Text(_unread > 0 ? 'Thông báo ($_unread chưa đọc)' : 'Thông báo'),
        actions: [if (_unread > 0) TextButton(onPressed: _readAll, child: const Text('Đọc hết'))],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          children: [
            if (_error != null)
              Padding(
                padding: const EdgeInsets.all(16),
                child: Text(_error!, style: const TextStyle(color: Color(Brand.danger))),
              ),
            if (items == null && _error == null)
              const Padding(
                padding: EdgeInsets.all(40),
                child: Center(child: CircularProgressIndicator()),
              ),
            if (items != null && items.isEmpty)
              const Padding(
                padding: EdgeInsets.all(40),
                child: Text(
                  'Chưa có thông báo nào.\nKhi có việc giao cho bạn hoặc tổ của bạn, thông báo sẽ hiện ở đây.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Color(Brand.muted)),
                ),
              ),
            for (final n in items ?? const <Map<String, dynamic>>[])
              Material(
                color: n['ReadAt'] == null ? const Color(Brand.warnBg) : Colors.white,
                child: ListTile(
                  leading: Icon(_icon('${n['Kind']}'), color: const Color(Brand.brown)),
                  title: Text(
                    '${n['Title']}',
                    style: TextStyle(fontWeight: n['ReadAt'] == null ? FontWeight.w700 : FontWeight.w400),
                  ),
                  subtitle: Text(
                    [
                      if ((n['Body'] ?? '').toString().isNotEmpty) '${n['Body']}',
                      _when(parseTime(n['CreatedAt'])),
                    ].join('\n'),
                  ),
                  isThreeLine: (n['Body'] ?? '').toString().isNotEmpty,
                  onTap: () => _open(n),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
