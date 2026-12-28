import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../config.dart';

import '../api.dart';
import '../session.dart';
import 'account_screen.dart';
import 'user_avatar.dart';
import 'widgets.dart';

/// Cài đặt chung của app: tài khoản, thông báo (việc bếp + tin nhắn chat), đăng xuất.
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

  /// Tài khoản có ở nhiều công ty (đã đăng nhập cùng lúc) → đổi không cần nhập lại mật khẩu.
  Future<void> _switchCompany(Session s) async {
    final others = s.otherCompanies;
    final i = await showModalBottomSheet<int>(
      context: context,
      builder: (c) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const ListTile(
              title: Text('Đổi công ty', style: TextStyle(fontWeight: FontWeight.w700)),
            ),
            ListTile(
              leading: const Icon(Icons.check_circle, color: Color(Brand.orange)),
              title: Text(s.companyName),
              subtitle: const Text('Đang dùng'),
            ),
            for (var k = 0; k < others.length; k++)
              ListTile(
                leading: const Icon(Icons.business_outlined),
                title: Text('${others[k]['companyName'] ?? others[k]['baseUrl']}'),
                subtitle: Text(others[k]['companyTest'] == true ? 'Dữ liệu thử nghiệm' : 'Dữ liệu chính thức'),
                onTap: () => Navigator.pop(c, k),
              ),
          ],
        ),
      ),
    );
    if (i == null || !mounted) return;
    Navigator.of(context).popUntil((r) => r.isFirst);
    await s.switchCompany(i);
  }

  Future<void> _logout(Session s) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Đăng xuất?'),
        content: Text('Tài khoản: ${s.displayName}\nĐiện thoại này sẽ không nhận thông báo nữa.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Huỷ')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Đăng xuất')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    Navigator.of(context).popUntil((r) => r.isFirst);
    await s.logout();
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final push = s.push;
    final user = s.user;
    final notifies = s.has(AppModule.chat) || s.has(AppModule.tasks);
    return Scaffold(
      appBar: AppBar(title: const Text('Cài đặt')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 24),
        children: [
          _Group(
            children: [
              ListTile(
                leading: UserAvatar(name: s.displayName, url: s.avatarUrl, size: 40),
                title: Text(s.displayName),
                subtitle: Text('${user['Username'] ?? ''} · ${s.positionLabel}'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const AccountScreen())),
              ),
              ListTile(
                leading: const Icon(Icons.business_outlined),
                title: const Text('Công ty'),
                subtitle: Text(s.companyTest ? '${s.companyName} · dữ liệu thử nghiệm' : s.companyName),
                trailing: s.otherCompanies.isEmpty
                    ? null
                    : const Text(
                        'Đổi',
                        style: TextStyle(color: Color(Brand.link), fontWeight: FontWeight.w700),
                      ),
                onTap: s.otherCompanies.isEmpty ? null : () => _switchCompany(s),
              ),
            ],
          ),
          if (notifies)
            _Group(
              title: 'Thông báo',
              children: [
                if (kIsWeb && push.webUnsupported)
                  const ListTile(
                    leading: Icon(Icons.notifications_off_outlined),
                    title: Text('Trình duyệt này chưa nhận được thông báo'),
                    subtitle: Text(
                      'iPhone: mở bằng Safari, bấm nút Chia sẻ, chọn "Thêm vào MH chính", rồi mở app từ biểu tượng ngoài màn hình chính.',
                    ),
                  )
                else if (kIsWeb && push.webNeedsPermission)
                  ListTile(
                    leading: const Icon(Icons.notifications_active_outlined),
                    title: const Text('Bật thông báo'),
                    subtitle: const Text('Nhận thông báo việc bếp, tin nhắn, nhắc chấm công'),
                    enabled: !_busy,
                    onTap: () => _run(push.enableWeb, 'Đã bật thông báo'),
                  )
                else if (!push.available)
                  const ListTile(
                    leading: Icon(Icons.notifications_off_outlined),
                    title: Text('Chưa bật được thông báo'),
                    subtitle: Text('Vào Cài đặt của điện thoại, chọn ChumChumBakery, bật Thông báo rồi mở lại app.'),
                  )
                else ...[
                  if (!push.serverConfigured)
                    ListTile(
                      leading: Icon(Icons.warning_amber_rounded, color: Color(Brand.warn)),
                      title: const Text('Server chưa cấu hình gửi thông báo (FCM)'),
                      subtitle: const Text('Báo quản trị viên thêm FCM_SERVICE_ACCOUNT_FILE trên server.'),
                    ),
                  if (s.has(AppModule.chat))
                    AbsorbPointer(
                      absorbing: _busy,
                      child: RadioGroup<String>(
                        groupValue: push.chatMode,
                        onChanged: (v) {
                          if (v != null && v != push.chatMode) _run(() => push.setChatMode(v), 'Đã lưu');
                        },
                        child: const Column(
                          children: [
                            Padding(
                              padding: EdgeInsets.fromLTRB(16, 4, 16, 0),
                              child: Align(
                                alignment: Alignment.centerLeft,
                                child: Text('Tin nhắn khách hàng', style: TextStyle(color: Color(Brand.muted))),
                              ),
                            ),
                            RadioListTile<String>(value: 'all', title: Text('Mọi hội thoại')),
                            RadioListTile<String>(
                              value: 'mine',
                              title: Text('Chỉ hội thoại tôi phụ trách hoặc chưa ai nhận'),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ListTile(
                    leading: const Icon(Icons.notifications_active_outlined),
                    title: const Text('Gửi thông báo thử'),
                    enabled: !_busy,
                    onTap: () => _run(push.sendTest, 'Đã gửi. Thoát ra màn hình chính để thấy thông báo'),
                  ),
                ],
              ],
            ),
          _Group(
            children: [
              ListTile(
                leading: Icon(Icons.logout, color: Color(Brand.danger)),
                title: Text('Đăng xuất', style: TextStyle(color: Color(Brand.danger))),
                enabled: !_busy,
                onTap: () => _logout(s),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Nhóm cài đặt: tiêu đề + thẻ trắng, các dòng ngăn bằng đường kẻ mảnh.
class _Group extends StatelessWidget {
  const _Group({required this.children, this.title});
  final String? title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 12),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (title != null)
          Padding(
            padding: const EdgeInsets.only(left: 4, bottom: 6, top: 4),
            child: Text(title!, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
          ),
        Card(
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: [
              for (final (i, c) in children.indexed) ...[if (i > 0) const Divider(indent: 16, endIndent: 16), c],
            ],
          ),
        ),
      ],
    ),
  );
}
