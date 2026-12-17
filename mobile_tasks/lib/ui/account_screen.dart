import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../api.dart';
import '../config.dart';
import '../session.dart';
import 'task_extras.dart';
import 'user_avatar.dart';
import 'widgets.dart';

/// Tài khoản của tôi: ảnh đại diện, thông tin tài khoản (tên đăng nhập, vai trò, chức vụ),
/// thông tin cá nhân tự sửa được (SĐT, email, ngày sinh, địa chỉ) và đổi mật khẩu.
/// API: `GET/PUT /api/me/profile`, `POST/DELETE /api/me/avatar`, `POST /api/me/password`.
class AccountScreen extends StatefulWidget {
  const AccountScreen({super.key});

  @override
  State<AccountScreen> createState() => _AccountScreenState();
}

class _AccountScreenState extends State<AccountScreen> {
  Map<String, dynamic>? _p;
  String? _error;
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final s = AppScope.of(context);
    try {
      final d = await s.api.get('/api/me/profile');
      _apply(s, d);
      if (mounted) setState(() => _error = null);
    } catch (e) {
      if (!mounted) return;
      setState(
        () => _error = e is ApiException && e.status == 404
            ? 'Server chưa hỗ trợ hồ sơ cá nhân — báo quản trị viên cập nhật server.'
            : errorMessage(e),
      );
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _apply(Session s, dynamic d) {
    final p = (d['profile'] as Map).cast<String, dynamic>();
    if (mounted) setState(() => _p = p);
    s.updateMe(p);
  }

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

  Future<void> _changeAvatar() async {
    final s = AppScope.of(context);
    final hasAvatar = '${_p?['AvatarUrl'] ?? ''}'.isNotEmpty;
    final action = await showModalBottomSheet<String>(
      context: context,
      builder: (c) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.add_a_photo_outlined),
              title: const Text('Đổi ảnh đại diện'),
              onTap: () => Navigator.pop(c, 'pick'),
            ),
            if (hasAvatar)
              ListTile(
                leading: Icon(Icons.delete_outline, color: Color(Brand.danger)),
                title: Text('Gỡ ảnh đại diện', style: TextStyle(color: Color(Brand.danger))),
                onTap: () => Navigator.pop(c, 'remove'),
              ),
          ],
        ),
      ),
    );
    if (!mounted || action == null) return;
    if (action == 'remove') {
      await _run(() async => _apply(s, await s.api.delete('/api/me/avatar')), 'Đã gỡ ảnh đại diện');
      return;
    }
    final files = await pickPhotos(context, max: 1);
    if (files.isEmpty || !mounted) return;
    final photo = files.first;
    await preloadFiles([photo]);
    await _run(
      () async => _apply(
        s,
        await s.api.postForm(
          '/api/me/avatar',
          () => FormData.fromMap({'photo': xfilePart(photo, filename: 'avatar.jpg')}),
        ),
      ),
      'Đã đổi ảnh đại diện',
    );
  }

  Future<void> _editInfo() async {
    final p = _p;
    if (p == null) return;
    final saved = await Navigator.of(context)
        .push<Map<String, dynamic>>(MaterialPageRoute(builder: (_) => _EditProfileScreen(profile: p)));
    if (saved != null && mounted) {
      setState(() => _p = saved);
      AppScope.of(context).updateMe(saved);
      showSnack(context, 'Đã lưu thông tin cá nhân');
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final p = _p;
    final name = '${p?['DisplayName'] ?? s.displayName}';
    final avatar = p == null ? s.avatarUrl : s.absoluteUrl('${p['AvatarUrl'] ?? ''}');
    final position = '${p?['Position'] ?? ''}'.trim();
    final roleLabel = '${p?['RoleLabel'] ?? ''}'.trim().isNotEmpty ? '${p!['RoleLabel']}' : roleLabelOf(s.role);
    final created = p?['CreatedAt'] == null ? null : DateTime.tryParse('${p!['CreatedAt']}')?.toLocal();
    final birthday = p?['Birthday'] == null ? null : DateTime.tryParse('${p!['Birthday']}');

    return Scaffold(
      appBar: AppBar(title: const Text('Tài khoản của tôi')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: AbsorbPointer(
          absorbing: _busy,
          child: ListView(
            padding: const EdgeInsets.only(bottom: 24),
            children: [
              if (_busy) const LinearProgressIndicator(minHeight: 2),
              // Đầu trang: ảnh + tên + chức vụ
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 20, 16, 12),
                child: Column(
                  children: [
                    GestureDetector(
                      onTap: p == null ? null : _changeAvatar,
                      child: Stack(
                        children: [
                          UserAvatar(name: name, url: avatar, size: 96),
                          if (p != null)
                            Positioned(
                              right: 0,
                              bottom: 0,
                              child: Container(
                                padding: const EdgeInsets.all(6),
                                decoration: BoxDecoration(
                                  color: const Color(Brand.orange),
                                  shape: BoxShape.circle,
                                  border: Border.all(color: Colors.white, width: 2),
                                ),
                                child: const Icon(Icons.photo_camera_outlined, size: 16, color: Colors.white),
                              ),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      name,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: Color(Brand.brown)),
                    ),
                    const SizedBox(height: 4),
                    _RoleChip(position.isNotEmpty ? position : roleLabel),
                  ],
                ),
              ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                  child: Text(_error!, style: TextStyle(color: Color(Brand.danger))),
                ),
              if (_loading && p == null)
                const Padding(
                  padding: EdgeInsets.all(24),
                  child: Center(child: CircularProgressIndicator()),
                ),
              _Section(
                title: 'Thông tin tài khoản',
                footer: 'Họ tên, vai trò và chức vụ do quản trị viên đổi trên web (Quản trị → Người dùng).',
                children: [
                  _InfoRow(Icons.alternate_email, 'Tên đăng nhập', '${p?['Username'] ?? s.user['Username'] ?? ''}'),
                  _InfoRow(Icons.badge_outlined, 'Họ và tên', '${p?['FullName'] ?? s.user['FullName'] ?? ''}'),
                  _InfoRow(Icons.shield_outlined, 'Vai trò', roleLabel),
                  if (position.isNotEmpty) _InfoRow(Icons.work_outline, 'Chức vụ', position),
                  if (created != null)
                    _InfoRow(Icons.event_available_outlined, 'Ngày tạo', DateFormat('dd/MM/yyyy').format(created)),
                  _InfoRow(Icons.dns_outlined, 'Server', s.baseUrl),
                ],
              ),
              if (p != null)
                _Section(
                  title: 'Thông tin cá nhân',
                  action: TextButton.icon(
                    onPressed: _editInfo,
                    icon: const Icon(Icons.edit_outlined, size: 18),
                    label: const Text('Sửa'),
                  ),
                  children: [
                    _InfoRow(Icons.phone_outlined, 'Số điện thoại', '${p['Phone'] ?? ''}'),
                    _InfoRow(Icons.mail_outline, 'Email', '${p['Email'] ?? ''}'),
                    _InfoRow(
                      Icons.cake_outlined,
                      'Ngày sinh',
                      birthday == null ? '' : DateFormat('dd/MM/yyyy').format(birthday),
                    ),
                    _InfoRow(Icons.home_outlined, 'Địa chỉ', '${p['Address'] ?? ''}'),
                  ],
                ),
              _Section(
                title: 'Bảo mật',
                children: [
                  ListTile(
                    leading: const Icon(Icons.lock_reset_outlined),
                    title: const Text('Đổi mật khẩu'),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () =>
                        Navigator.of(context)
                            .push(MaterialPageRoute<void>(builder: (_) => const ChangePasswordScreen())),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _RoleChip extends StatelessWidget {
  const _RoleChip(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
    decoration: BoxDecoration(
      color: const Color(Brand.orange).withValues(alpha: 0.12),
      borderRadius: BorderRadius.circular(20),
    ),
    child: Text(
      text,
      style: const TextStyle(color: Color(Brand.orange), fontWeight: FontWeight.w600, fontSize: 13),
    ),
  );
}

class _Section extends StatelessWidget {
  const _Section({required this.title, required this.children, this.action, this.footer});
  final String title;
  final List<Widget> children;
  final Widget? action;
  final String? footer;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(12, 12, 12, 0),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(left: 4, bottom: 4),
          child: Row(
            children: [
              Expanded(
                child: Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
              ),
              ?action,
            ],
          ),
        ),
        Card(
          elevation: 0,
          color: Colors.white,
          margin: EdgeInsets.zero,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
            side: BorderSide(color: Color(Brand.line)),
          ),
          clipBehavior: Clip.antiAlias,
          child: Column(children: children),
        ),
        if (footer != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 6, 4, 0),
            child: Text(footer!, style: const TextStyle(fontSize: 12, color: Color(Brand.muted))),
          ),
      ],
    ),
  );
}

class _InfoRow extends StatelessWidget {
  const _InfoRow(this.icon, this.label, this.value);
  final IconData icon;
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => ListTile(
    dense: true,
    leading: Icon(icon, color: Color(Brand.muted)),
    title: Text(label, style: const TextStyle(fontSize: 12, color: Color(Brand.muted))),
    subtitle: Text(
      value.isEmpty ? 'Chưa có' : value,
      style: TextStyle(
        fontSize: 15,
        color: value.isEmpty ? Color(Brand.faint) : const Color(Brand.brown),
        fontStyle: value.isEmpty ? FontStyle.italic : null,
      ),
    ),
  );
}

/// Sửa SĐT / email / ngày sinh / địa chỉ. Trả hồ sơ mới khi lưu xong.
class _EditProfileScreen extends StatefulWidget {
  const _EditProfileScreen({required this.profile});
  final Map<String, dynamic> profile;

  @override
  State<_EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends State<_EditProfileScreen> {
  final _form = GlobalKey<FormState>();
  late final _phone = TextEditingController(text: '${widget.profile['Phone'] ?? ''}');
  late final _email = TextEditingController(text: '${widget.profile['Email'] ?? ''}');
  late final _address = TextEditingController(text: '${widget.profile['Address'] ?? ''}');
  late DateTime? _birthday = widget.profile['Birthday'] == null
      ? null
      : DateTime.tryParse('${widget.profile['Birthday']}');
  bool _saving = false;

  @override
  void dispose() {
    _phone.dispose();
    _email.dispose();
    _address.dispose();
    super.dispose();
  }

  Future<void> _pickBirthday() async {
    final now = DateTime.now();
    final d = await showDatePicker(
      context: context,
      initialDate: _birthday ?? DateTime(now.year - 25),
      firstDate: DateTime(1940),
      lastDate: now,
      initialEntryMode: DatePickerEntryMode.input,
      helpText: 'Ngày sinh',
    );
    if (d != null) setState(() => _birthday = d);
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    setState(() => _saving = true);
    try {
      final d = await AppScope.of(context).api.put(
        '/api/me/profile',
        data: {
          'Phone': _phone.text.trim(),
          'Email': _email.text.trim(),
          'Address': _address.text.trim(),
          'Birthday': _birthday == null ? '' : DateFormat('yyyy-MM-dd').format(_birthday!),
        },
      );
      if (mounted) Navigator.pop(context, (d['profile'] as Map).cast<String, dynamic>());
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Thông tin cá nhân')),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextFormField(
              controller: _phone,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(
                labelText: 'Số điện thoại',
                prefixIcon: Icon(Icons.phone_outlined),
                border: OutlineInputBorder(),
              ),
              validator: (v) {
                final t = (v ?? '').trim();
                if (t.isEmpty) return null;
                return RegExp(r'^\+?[0-9 .\-()]{8,20}$').hasMatch(t) ? null : 'Số điện thoại không hợp lệ';
              },
            ),
            const SizedBox(height: 14),
            TextFormField(
              controller: _email,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(
                labelText: 'Email',
                prefixIcon: Icon(Icons.mail_outline),
                border: OutlineInputBorder(),
              ),
              validator: (v) {
                final t = (v ?? '').trim();
                if (t.isEmpty) return null;
                return RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(t) ? null : 'Email không hợp lệ';
              },
            ),
            const SizedBox(height: 14),
            InkWell(
              onTap: _pickBirthday,
              borderRadius: BorderRadius.circular(4),
              child: InputDecorator(
                decoration: InputDecoration(
                  labelText: 'Ngày sinh',
                  prefixIcon: const Icon(Icons.cake_outlined),
                  border: const OutlineInputBorder(),
                  suffixIcon: _birthday == null
                      ? null
                      : IconButton(
                          tooltip: 'Xoá',
                          icon: const Icon(Icons.clear),
                          onPressed: () => setState(() => _birthday = null),
                        ),
                ),
                child: Text(
                  _birthday == null ? 'Chọn ngày' : DateFormat('dd/MM/yyyy').format(_birthday!),
                  style: TextStyle(color: _birthday == null ? Color(Brand.faint) : null),
                ),
              ),
            ),
            const SizedBox(height: 14),
            TextFormField(
              controller: _address,
              minLines: 1,
              maxLines: 3,
              maxLength: 500,
              decoration: const InputDecoration(
                labelText: 'Địa chỉ',
                prefixIcon: Icon(Icons.home_outlined),
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 8),
            FilledButton(
              onPressed: _saving ? null : _save,
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
              child: _saving
                  ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Text('Lưu'),
            ),
          ],
        ),
      ),
    );
  }
}

/// Đổi mật khẩu: nhập mật khẩu hiện tại + mật khẩu mới (≥ 6 ký tự) 2 lần.
/// Đổi xong server thu hồi phiên đăng nhập trên các điện thoại khác, máy này vẫn giữ.
class ChangePasswordScreen extends StatefulWidget {
  const ChangePasswordScreen({super.key});

  @override
  State<ChangePasswordScreen> createState() => _ChangePasswordScreenState();
}

class _ChangePasswordScreenState extends State<ChangePasswordScreen> {
  final _form = GlobalKey<FormState>();
  final _current = TextEditingController();
  final _next = TextEditingController();
  final _confirm = TextEditingController();
  bool _show = false;
  bool _saving = false;

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final s = AppScope.of(context);
    setState(() => _saving = true);
    try {
      await s.api.post(
        '/api/me/password',
        data: {'currentPassword': _current.text, 'newPassword': _next.text, 'refreshToken': s.store.refreshToken},
      );
      if (!mounted) return;
      showSnack(context, 'Đã đổi mật khẩu. Các điện thoại khác phải đăng nhập lại.');
      Navigator.pop(context);
    } catch (e) {
      if (!mounted) return;
      showSnack(
        context,
        e is ApiException && e.status == 404 ? 'Server chưa hỗ trợ đổi mật khẩu trên app.' : errorMessage(e),
        error: true,
      );
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  InputDecoration _dec(String label) => InputDecoration(
    labelText: label,
    prefixIcon: const Icon(Icons.lock_outline),
    border: const OutlineInputBorder(),
    suffixIcon: IconButton(
      tooltip: _show ? 'Ẩn' : 'Hiện',
      icon: Icon(_show ? Icons.visibility_off_outlined : Icons.visibility_outlined),
      onPressed: () => setState(() => _show = !_show),
    ),
  );

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Đổi mật khẩu')),
      body: Form(
        key: _form,
        child: AutofillGroup(
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              TextFormField(
                controller: _current,
                obscureText: !_show,
                autofillHints: const [AutofillHints.password],
                decoration: _dec('Mật khẩu hiện tại'),
                validator: (v) => (v ?? '').isEmpty ? 'Nhập mật khẩu hiện tại' : null,
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: _next,
                obscureText: !_show,
                autofillHints: const [AutofillHints.newPassword],
                decoration: _dec('Mật khẩu mới'),
                validator: (v) {
                  final t = v ?? '';
                  if (t.length < 6) return 'Mật khẩu mới phải có ít nhất 6 ký tự';
                  if (t == _current.text) return 'Mật khẩu mới phải khác mật khẩu hiện tại';
                  return null;
                },
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: _confirm,
                obscureText: !_show,
                autofillHints: const [AutofillHints.newPassword],
                decoration: _dec('Nhập lại mật khẩu mới'),
                validator: (v) => v != _next.text ? 'Mật khẩu nhập lại không khớp' : null,
                onFieldSubmitted: (_) => _save(),
              ),
              const SizedBox(height: 8),
              const Text(
                'Đổi xong, tài khoản sẽ bị đăng xuất trên các điện thoại khác. Máy này vẫn giữ đăng nhập.',
                style: TextStyle(fontSize: 12, color: Color(Brand.muted)),
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: _saving ? null : _save,
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                child: _saving
                    ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Text('Đổi mật khẩu'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
