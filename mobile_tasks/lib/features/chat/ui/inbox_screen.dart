import 'dart:async';

import 'package:flutter/material.dart';

import '../../../config.dart';

import '../../../api.dart';
import '../chat_services.dart';
import '../models.dart';
import '../realtime.dart';
import '../../../ui/settings_screen.dart';
import 'thread_screen.dart';
import 'widgets.dart';

const _filters = {'all': 'Tất cả', 'unread': 'Chưa đọc', 'mine': 'Của tôi', 'done': 'Đã xong'};

class InboxScreen extends StatefulWidget {
  const InboxScreen({super.key});

  @override
  State<InboxScreen> createState() => _InboxScreenState();
}

class _InboxScreenState extends State<InboxScreen> {
  late ChatServices _s;
  StreamSubscription<ChatEvent>? _sub;
  Timer? _reloadTimer;
  Timer? _searchTimer;

  String _channel = 'all';
  int _accountId = 0; // 0 = mọi tài khoản
  String _filter = 'all';
  String _search = '';

  List<ChatAccount> _accounts = [];
  List<ChatThread> _threads = [];
  Map<String, dynamic> _unreadByAccount = {};
  bool _loading = true;
  String? _error;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_sub != null) return;
    _s = ChatScope.of(context);
    _sub = _s.realtime.events.listen(_onEvent);
    _loadAccounts();
    _load();
  }

  @override
  void dispose() {
    _sub?.cancel();
    _reloadTimer?.cancel();
    _searchTimer?.cancel();
    super.dispose();
  }

  void _onEvent(ChatEvent e) {
    if (e.type == 'account') _loadAccounts();
    if (e.type == 'message' || e.type == 'thread' || e.type == 'ready' || e.type == 'poll') {
      _reloadTimer?.cancel();
      _reloadTimer = Timer(const Duration(milliseconds: 400), _load);
    }
  }

  Future<void> _loadAccounts() async {
    try {
      final d = await _s.session.api.get('/api/chat/accounts');
      final list = ((d['accounts'] as List?) ?? const [])
          .whereType<Map>()
          .map((a) => ChatAccount.fromJson(a.cast<String, dynamic>()))
          .toList();
      _s.accountCount = list.length;
      if (mounted) setState(() => _accounts = list);
    } catch (_) {}
  }

  Future<void> _load() async {
    try {
      final q = <String, dynamic>{'channel': _channel, 'search': _search.trim()};
      if (_accountId != 0) q['accountId'] = _accountId;
      if (_filter != 'all') q['filter'] = _filter;
      if (_filter == 'mine') q['user'] = _s.session.displayName;
      final d = await _s.session.api.get('/api/chat/threads', query: q);
      final list = ((d['threads'] as List?) ?? const [])
          .whereType<Map>()
          .map((t) => ChatThread.fromJson(t.cast<String, dynamic>()))
          .toList();
      if (!mounted) return;
      setState(() {
        _threads = list;
        _unreadByAccount = ((d['unreadByAccount'] as Map?) ?? const {}).cast<String, dynamic>();
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  List<ChatAccount> get _channelAccounts => _accounts.where((a) => _channel == 'all' || a.channel == _channel).toList();

  void _setChannel(String c) {
    setState(() {
      _channel = c;
      if (_accountId != 0 && !_channelAccounts.any((a) => a.id == _accountId)) _accountId = 0;
      _loading = true;
    });
    _load();
  }

  Future<void> _openThread(ChatThread t) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ThreadScreen(threadId: t.id, preview: t),
      ),
    );
    _load();
  }

  /// Nhấn giữ hội thoại → đánh dấu đã đọc / chưa đọc
  Future<void> _threadMenu(ChatThread t) async {
    final unread = t.unreadCount > 0;
    final v = await showModalBottomSheet<String>(
      context: context,
      builder: (_) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: Icon(unread ? Icons.mark_email_read_outlined : Icons.mark_email_unread_outlined),
              title: Text(unread ? 'Đánh dấu đã đọc' : 'Đánh dấu chưa đọc'),
              onTap: () => Navigator.pop(context, unread ? 'read' : 'unread'),
            ),
          ],
        ),
      ),
    );
    if (v == null) return;
    try {
      await _s.session.api.patch('/api/chat/threads/${t.id}', data: {v: true});
      _load();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final multi = _accounts.length > 1;
    final chAccounts = _channelAccounts;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Hộp thư', style: TextStyle(fontWeight: FontWeight.w700)),
        actions: [
          IconButton(
            tooltip: 'Cài đặt',
            icon: const Icon(Icons.settings_outlined),
            onPressed: () =>
                Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const SettingsScreen())),
          ),
        ],
      ),
      body: Column(
        children: [
          // Kênh
          SizedBox(
            height: 44,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              children: [
                for (final c in ['all', ...channelLabels.keys])
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(
                      label: Text(c == 'all' ? 'Tất cả' : channelLabels[c]!),
                      selected: _channel == c,
                      onSelected: (_) => _setChannel(c),
                      visualDensity: VisualDensity.compact,
                    ),
                  ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 4, 12, 4),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    decoration: const InputDecoration(
                      hintText: 'Tìm tên, SĐT, nội dung…',
                      prefixIcon: Icon(Icons.search, size: 20),
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                    onChanged: (v) {
                      _search = v;
                      _searchTimer?.cancel();
                      _searchTimer = Timer(const Duration(milliseconds: 350), _load);
                    },
                  ),
                ),
                const SizedBox(width: 8),
                DropdownButton<String>(
                  value: _filter,
                  underline: const SizedBox.shrink(),
                  items: [for (final e in _filters.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
                  onChanged: (v) {
                    setState(() => _filter = v ?? 'all');
                    _load();
                  },
                ),
              ],
            ),
          ),
          if (chAccounts.length > 1)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: DropdownButton<int>(
                isExpanded: true,
                value: _accountId,
                items: [
                  DropdownMenuItem(value: 0, child: Text('Tất cả tài khoản (${chAccounts.length})')),
                  for (final a in chAccounts)
                    DropdownMenuItem(
                      value: a.id,
                      child: Text(
                        '${channelLabels[a.channel] ?? a.channel} · ${a.name ?? a.id}'
                        '${asInt(_unreadByAccount['${a.id}']) > 0 ? ' (${asInt(_unreadByAccount['${a.id}'])} chưa đọc)' : ''}',
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                ],
                onChanged: (v) {
                  setState(() => _accountId = v ?? 0);
                  _load();
                },
              ),
            ),
          const Divider(height: 1),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () async {
                await Future.wait([_load(), _loadAccounts()]);
              },
              child: _buildList(multi),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildList(bool multi) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null || _threads.isEmpty) {
      return ListView(
        children: [
          Padding(
            padding: const EdgeInsets.all(32),
            child: Text(
              _error ?? 'Chưa có hội thoại nào.',
              textAlign: TextAlign.center,
              style: TextStyle(color: _error != null ? Color(Brand.danger) : Color(Brand.muted)),
            ),
          ),
        ],
      );
    }
    return ListView.separated(
      itemCount: _threads.length,
      separatorBuilder: (_, _) => const Divider(height: 1, indent: 72),
      itemBuilder: (_, i) => _ThreadTile(
        thread: _threads[i],
        showAccount: multi,
        onTap: () => _openThread(_threads[i]),
        onLongPress: () => _threadMenu(_threads[i]),
      ),
    );
  }
}

class _ThreadTile extends StatelessWidget {
  const _ThreadTile({required this.thread, required this.showAccount, required this.onTap, this.onLongPress});
  final ChatThread thread;
  final bool showAccount;
  final VoidCallback onTap;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context) {
    final t = thread;
    final unread = t.unreadCount > 0;
    return InkWell(
      onTap: onTap,
      onLongPress: onLongPress,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ChatAvatar(url: t.avatarUrl, name: t.title, channel: t.channel),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          t.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 15, fontWeight: unread ? FontWeight.w700 : FontWeight.w500),
                        ),
                      ),
                      Text(
                        fmtListTime(t.lastMessageAt),
                        style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
                      ),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          '${t.lastDirection == 'out' ? 'Bạn: ' : ''}${t.lastMessage ?? ''}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 13,
                            color: unread ? Color(Brand.brown) : Color(Brand.muted),
                            fontWeight: unread ? FontWeight.w500 : null,
                          ),
                        ),
                      ),
                      if (unread)
                        Container(
                          margin: const EdgeInsets.only(left: 6),
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                          decoration: BoxDecoration(
                            color: Color(Brand.dangerMid),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Text('${t.unreadCount}', style: const TextStyle(color: Colors.white, fontSize: 12)),
                        ),
                    ],
                  ),
                  if (t.isGroup || showAccount || t.assignedTo != null || t.status == 'done')
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Row(
                        children: [
                          if (t.isGroup)
                            Container(
                              margin: const EdgeInsets.only(right: 6),
                              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                              decoration: BoxDecoration(
                                color: Color(Brand.line),
                                borderRadius: BorderRadius.circular(4),
                              ),
                              child: const Text('Nhóm', style: TextStyle(fontSize: 12, color: Color(Brand.muted))),
                            ),
                          if (showAccount)
                            Flexible(
                              child: AccountTag(
                                name: t.accountName,
                                avatar: t.accountAvatar,
                                channel: t.channel,
                                fontSize: 12,
                              ),
                            ),
                          if (t.assignedTo != null) ...[
                            const SizedBox(width: 8),
                            const Icon(Icons.person_outline, size: 13, color: Color(Brand.faint)),
                            Flexible(
                              child: Text(
                                t.assignedTo!,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
                              ),
                            ),
                          ],
                          if (t.status == 'done') ...[
                            const SizedBox(width: 8),
                            const Text('Đã xong', style: TextStyle(fontSize: 12, color: Color(Brand.good))),
                          ],
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
