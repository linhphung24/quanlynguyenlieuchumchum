import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../api.dart';
import '../config.dart';
import '../session.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _server = TextEditingController();
  final _user = TextEditingController();
  final _pass = TextEditingController();
  bool _busy = false;
  bool _showServer = false;
  bool _hidePass = true;
  String? _error;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_server.text.isEmpty) {
      final saved = AppScope.of(context).baseUrl;
      // Bản web luôn gọi server của chính tên miền đang mở (kho. / test.) — không gọi chéo tên miền
      _server.text = kIsWeb ? Uri.base.origin : (saved.isNotEmpty ? saved : kDefaultServerUrl);
    }
  }

  @override
  void dispose() {
    _server.dispose();
    _user.dispose();
    _pass.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_user.text.trim().isEmpty || _pass.text.isEmpty) {
      setState(() => _error = 'Vui lòng nhập tên đăng nhập và mật khẩu.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await AppScope.of(context).login(_server.text, _user.text, _pass.text);
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final notice = AppScope.of(context).notice;
    return Scaffold(
      backgroundColor: const Color(Brand.cream),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 400),
              child: AutofillGroup(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Center(
                      child: Container(
                        width: 72,
                        height: 72,
                        margin: const EdgeInsets.only(bottom: 16),
                        decoration: BoxDecoration(
                          color: const Color(Brand.orange),
                          borderRadius: BorderRadius.circular(18),
                        ),
                        child: const Icon(Icons.cake_outlined, color: Color(Brand.cream), size: 38),
                      ),
                    ),
                    const Text(
                      'Chum Chum',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 24, fontWeight: FontWeight.w700, color: Color(Brand.brown)),
                    ),
                    const SizedBox(height: 4),
                    const Text(
                      'Chat khách hàng · Giao việc bếp · Bán hàng',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Colors.black54),
                    ),
                    const SizedBox(height: 28),
                    if (kShowTestLabel || (kIsWeb && Uri.base.host.startsWith('test.'))) ...[
                      const _Banner(
                        text: 'Bản thử nghiệm — dữ liệu demo, không phải dữ liệu thật của tiệm.',
                        color: Color(Brand.orange),
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (notice != null) ...[
                      _Banner(text: notice, color: Colors.amber.shade800),
                      const SizedBox(height: 12),
                    ],
                    TextField(
                      controller: _user,
                      autofillHints: const [AutofillHints.username],
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(labelText: 'Tên đăng nhập', border: OutlineInputBorder()),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _pass,
                      obscureText: _hidePass,
                      autofillHints: const [AutofillHints.password],
                      onSubmitted: (_) => _submit(),
                      decoration: InputDecoration(
                        labelText: 'Mật khẩu',
                        border: const OutlineInputBorder(),
                        suffixIcon: IconButton(
                          icon: Icon(_hidePass ? Icons.visibility_outlined : Icons.visibility_off_outlined),
                          onPressed: () => setState(() => _hidePass = !_hidePass),
                        ),
                      ),
                    ),
                    if (_showServer) ...[
                      const SizedBox(height: 12),
                      TextField(
                        controller: _server,
                        keyboardType: TextInputType.url,
                        decoration: const InputDecoration(labelText: 'Địa chỉ server', border: OutlineInputBorder()),
                      ),
                    ],
                    if (_error != null) ...[
                      const SizedBox(height: 12),
                      _Banner(text: _error!, color: Colors.red.shade700),
                    ],
                    const SizedBox(height: 20),
                    FilledButton(
                      onPressed: _busy ? null : _submit,
                      style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                      child: _busy
                          ? const SizedBox(
                              width: 22,
                              height: 22,
                              child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                            )
                          : const Text('Đăng nhập', style: TextStyle(fontSize: 16)),
                    ),
                    if (!kIsWeb)
                      TextButton(
                        onPressed: () => setState(() => _showServer = !_showServer),
                        child: Text(_showServer ? 'Ẩn địa chỉ server' : 'Đổi địa chỉ server'),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Banner extends StatelessWidget {
  const _Banner({required this.text, required this.color});
  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(
      color: color.withValues(alpha: 0.08),
      border: Border.all(color: color.withValues(alpha: 0.4)),
      borderRadius: BorderRadius.circular(8),
    ),
    child: Text(text, style: TextStyle(color: color)),
  );
}
