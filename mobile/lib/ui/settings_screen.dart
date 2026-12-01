import 'package:flutter/material.dart';

import '../api/api_client.dart';
import '../app_services.dart';
import 'widgets.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  bool _busy = false;

  Future<void> _run(Future<void> Function() fn, String ok) async {
    setState(() => _busy = true);
    try {
      await fn();
      if (mounted) showSnack(context, ok);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final push = s.push;
    final user = s.session.user;
    return Scaffold(
      appBar: AppBar(title: const Text('Cài đặt')),
      body: ListView(
        children: [
          ListTile(
            leading: const Icon(Icons.person_outline),
            title: Text(s.session.displayName),
            subtitle: Text('${user['Username'] ?? ''} · ${user['Role'] ?? ''}'),
          ),
          ListTile(
            leading: const Icon(Icons.dns_outlined),
            title: const Text('Server'),
            subtitle: Text(s.session.baseUrl),
          ),
          const Divider(),
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 8, 16, 4),
            child: Text('Thông báo tin nhắn mới', style: TextStyle(fontWeight: FontWeight.w600)),
          ),
          if (!push.available)
            const ListTile(
              leading: Icon(Icons.notifications_off_outlined),
              title: Text('Chưa bật được thông báo'),
              subtitle: Text(
                'Cho phép thông báo trong Cài đặt điện thoại → Chum Chum Chat, rồi mở lại app. '
                'Nếu vẫn không được: bản app chưa cấu hình Firebase.',
              ),
            )
          else ...[
            if (!push.serverConfigured)
              ListTile(
                leading: Icon(Icons.warning_amber_rounded, color: Colors.orange.shade800),
                title: const Text('Server chưa cấu hình gửi thông báo (FCM)'),
                subtitle: const Text('Báo quản trị viên thêm FCM_SERVICE_ACCOUNT_FILE trên server.'),
              ),
            AbsorbPointer(
              absorbing: _busy,
              child: RadioGroup<String>(
                groupValue: push.mode,
                onChanged: (v) {
                  if (v != null && v != push.mode) _run(() => push.setMode(v), 'Đã lưu');
                },
                child: const Column(
                  children: [
                    RadioListTile<String>(value: 'all', title: Text('Mọi hội thoại')),
                    RadioListTile<String>(value: 'mine', title: Text('Chỉ hội thoại tôi phụ trách hoặc chưa ai nhận')),
                  ],
                ),
              ),
            ),
            ListTile(
              leading: const Icon(Icons.notifications_active_outlined),
              title: const Text('Gửi thông báo thử'),
              enabled: !_busy,
              onTap: () => _run(push.sendTest, 'Đã gửi — thoát ra màn hình chính để thấy thông báo'),
            ),
          ],
          const Divider(),
          ListTile(
            leading: Icon(Icons.logout, color: Colors.red.shade700),
            title: Text('Đăng xuất', style: TextStyle(color: Colors.red.shade700)),
            enabled: !_busy,
            onTap: () async {
              final ok = await showDialog<bool>(
                context: context,
                builder: (c) => AlertDialog(
                  title: const Text('Đăng xuất?'),
                  content: const Text('Điện thoại này sẽ không nhận thông báo tin nhắn nữa.'),
                  actions: [
                    TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Huỷ')),
                    FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Đăng xuất')),
                  ],
                ),
              );
              if (ok != true || !context.mounted) return;
              Navigator.of(context).popUntil((r) => r.isFirst);
              await s.session.logout();
            },
          ),
        ],
      ),
    );
  }
}
