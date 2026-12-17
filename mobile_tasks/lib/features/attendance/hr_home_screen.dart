import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../sales/sales_format.dart';
import '../../config.dart';
import '../../session.dart';
import '../../ui/account_screen.dart';
import '../../ui/settings_screen.dart';
import '../../ui/user_avatar.dart';
import 'attendance_screen.dart';
import 'hr_common.dart';
import 'hr_payslips_screen.dart';
import 'hr_requests_screen.dart';
import 'hr_schedule_screen.dart';
import 'hr_timesheet_screen.dart';

/// Trang chủ Nhân sự (bố cục theo app HappyTime) — mở từ ô "Chấm công" ở Dashboard:
/// đầu trang nâu + thẻ ca hôm nay / công tháng, lưới "Ứng dụng" (Chấm công, Đơn từ, Bảng công, Lịch làm, Bảng lương),
/// Đơn từ của tôi; nút vân tay giữa đáy = chấm công. Số liệu lấy phần `attendance` của `GET /api/mobile/dashboard`.
class HrHomeScreen extends StatefulWidget {
  const HrHomeScreen({super.key});

  @override
  State<HrHomeScreen> createState() => _HrHomeScreenState();
}

class _HrHomeScreenState extends State<HrHomeScreen> with WidgetsBindingObserver {
  Map<String, dynamic>? _d;
  String? _error;
  bool _loading = true;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    _timer = Timer.periodic(const Duration(seconds: 60), (_) => _load());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _load();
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
      final me = _d?['me'];
      if (me is Map) AppScope.of(context).updateMe(me.cast<String, dynamic>());
    } catch (e) {
      if (mounted) setState(() => _error = hrApiError(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Map<String, dynamic>? get _a {
    final v = _d?['attendance'];
    return v is Map && v['error'] == null ? v.cast<String, dynamic>() : null;
  }

  Future<void> _go(Widget screen) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen));
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    final a = _a;
    final on = a?['enabled'] == true;
    final top = MediaQuery.of(context).padding.top;
    final canPop = Navigator.of(context).canPop();

    return Scaffold(
      backgroundColor: hrBg,
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: EdgeInsets.only(bottom: on ? 110 : 24),
          children: [
            // Đầu trang nâu (logo + tên + chức vụ · công ty), thẻ "hôm nay" đè lên mép dưới
            Stack(
              children: [
                Container(height: top + 200, color: hrHeaderColor),
                Padding(
                  padding: EdgeInsets.fromLTRB(16, top + 10, 16, 0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          if (canPop)
                            Padding(
                              padding: const EdgeInsets.only(right: 10),
                              child: _HeaderButton(
                                icon: Icons.arrow_back,
                                tooltip: 'Quay lại',
                                onTap: () => Navigator.of(context).pop(),
                              ),
                            ),
                          ClipRRect(
                            borderRadius: BorderRadius.circular(8),
                            child: Image.asset('assets/icon/app_icon.png', width: 52, height: 52),
                          ),
                          const Spacer(),
                          if (on)
                            _HeaderButton(
                              icon: Icons.qr_code_scanner,
                              tooltip: 'Chấm công',
                              onTap: () => _go(const AttendanceScreen()),
                            ),
                          if (!canPop) ...[
                            const SizedBox(width: 10),
                            _HeaderButton(
                              icon: Icons.settings_outlined,
                              tooltip: 'Cài đặt',
                              onTap: () => _go(const SettingsScreen()),
                            ),
                          ],
                        ],
                      ),
                      const SizedBox(height: 14),
                      ListenableBuilder(
                        listenable: s,
                        builder: (context, _) => InkWell(
                          onTap: () => _go(const AccountScreen()),
                          child: Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(2),
                                decoration: const BoxDecoration(color: Colors.white24, shape: BoxShape.circle),
                                child: UserAvatar(name: s.displayName, url: s.avatarUrl, size: 60),
                              ),
                              const SizedBox(width: 14),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      s.displayName,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontSize: 21,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      [
                                        s.positionLabel,
                                        if ('${_d?['company'] ?? ''}'.isNotEmpty) '${_d!['company']}',
                                      ].join(' · '),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(color: Colors.white70, fontSize: 14),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 16),
                      _todayCard(a),
                    ],
                  ),
                ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_error != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Text(_error!, style: TextStyle(color: Color(Brand.danger))),
                    ),
                  if (on) ...[
                    const Padding(
                      padding: EdgeInsets.only(left: 4, bottom: 8),
                      child: Text('Ứng dụng', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 17)),
                    ),
                    _appsCard(a!),
                    if (a['myRequests'] is Map) ...[const SizedBox(height: 14), _myRequestsCard(a)],
                  ],
                  if (_loading && _d == null)
                    const Padding(
                      padding: EdgeInsets.all(24),
                      child: Center(child: CircularProgressIndicator()),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
      // Nút vân tay giữa đáy màn → chấm công
      floatingActionButtonLocation: FloatingActionButtonLocation.centerFloat,
      floatingActionButton: on
          ? Container(
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: Colors.white,
                shape: BoxShape.circle,
                boxShadow: [
                  BoxShadow(color: Colors.black.withValues(alpha: 0.12), blurRadius: 12, offset: const Offset(0, 3)),
                ],
              ),
              child: SizedBox(
                width: 72,
                height: 72,
                child: FloatingActionButton(
                  heroTag: 'punch',
                  elevation: 0,
                  backgroundColor: a?['state'] == 'in' ? const Color(0xFFB45309) : hrBrand,
                  foregroundColor: Colors.white,
                  shape: const CircleBorder(),
                  tooltip: a?['state'] == 'in' ? 'Chấm ra' : 'Chấm vào',
                  onPressed: () => _go(const AttendanceScreen()),
                  child: const Icon(Icons.fingerprint, size: 44),
                ),
              ),
            )
          : null,
    );
  }

  /// Thẻ đầu trang: ca hôm nay + công tháng.
  Widget _todayCard(Map<String, dynamic>? a) {
    if (a == null || a['enabled'] != true) {
      return HrCard(
        child: Row(
          children: [
            const Icon(Icons.info_outline, color: hrBrand, size: 32),
            const SizedBox(width: 14),
            Expanded(
              child: Text(
                _loading && _d == null ? 'Đang tải…' : 'Bạn chưa được thiết lập chấm công — liên hệ quản lý.',
                style: const TextStyle(color: Color(Brand.muted), fontSize: 15),
              ),
            ),
          ],
        ),
      );
    }
    final shift = a['todayShift'] as String?;
    final isIn = a['state'] == 'in';
    final last = parseTime(a['lastPunchAt']);
    final std = asNum(a['standardDays']);
    final units = asNum(a['monthUnits']);
    final month = int.tryParse('${a['month'] ?? ''}'.split('-').last) ?? DateTime.now().month;
    return HrCard(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 18),
      onTap: () => _go(const TimesheetScreen()),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 18),
            decoration: BoxDecoration(
              color: const Color(0xFFFFF8F1),
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: const Color(0xFFF3E5D8)),
            ),
            child: Column(
              children: [
                Text(
                  shift == null ? 'Hôm nay bạn không có ca làm việc nào' : 'Ca hôm nay: $shift',
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: Colors.black87),
                ),
                if (shift != null || isIn) ...[
                  const SizedBox(height: 4),
                  Text(
                    isIn && last != null ? 'Đang trong ca từ ${DateFormat('HH:mm').format(last)}' : 'Chưa chấm vào',
                    style: TextStyle(color: isIn ? Color(Brand.good) : Color(Brand.muted), fontWeight: FontWeight.w500),
                  ),
                ],
              ],
            ),
          ),
          const Divider(height: 28),
          Text('Công tháng $month', style: const TextStyle(fontSize: 16, color: Color(Brand.muted))),
          const SizedBox(height: 4),
          Text.rich(
            TextSpan(
              children: [
                TextSpan(
                  text: hrNum(units),
                  style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Color(Brand.brown)),
                ),
                TextSpan(
                  text: ' / ${hrNum(std)} ngày',
                  style: const TextStyle(fontSize: 18, color: Color(Brand.muted)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: LinearProgressIndicator(
              value: std > 0 ? (units / std).clamp(0, 1).toDouble() : 0,
              minHeight: 10,
              backgroundColor: const Color(0xFFE5E7EB),
              color: hrBrand,
            ),
          ),
        ],
      ),
    );
  }

  /// Lưới "Ứng dụng" của phân hệ Nhân sự.
  Widget _appsCard(Map<String, dynamic> a) {
    final pending = asNum(a['pendingApprovals']).toInt();
    final items = <Widget>[
      HrAppIcon(
        icon: Icons.fingerprint,
        label: 'Chấm công',
        color: const Color(0xFF15803D),
        onTap: () => _go(const AttendanceScreen()),
      ),
      HrAppIcon(
        icon: Icons.description_outlined,
        label: 'Đơn từ',
        color: const Color(0xFF7C3AED),
        badge: pending,
        onTap: () => _go(RequestsScreen(initialTab: pending > 0 ? 'approve' : null)),
      ),
      HrAppIcon(
        icon: Icons.event_available_outlined,
        label: 'Bảng công',
        color: const Color(0xFF059669),
        onTap: () => _go(const TimesheetScreen()),
      ),
      HrAppIcon(
        icon: Icons.calendar_view_week_outlined,
        label: 'Lịch làm',
        color: const Color(0xFFEA580C),
        onTap: () => _go(const ScheduleScreen()),
      ),
      HrAppIcon(
        icon: Icons.request_quote_outlined,
        label: 'Bảng lương',
        color: const Color(0xFFCA8A04),
        badge: asNum(a['newPayslips']).toInt(),
        onTap: () => _go(const PayslipsScreen()),
      ),
      HrAppIcon(
        icon: Icons.person_outline,
        label: 'Tài khoản',
        color: const Color(0xFFF97316),
        onTap: () => _go(const AccountScreen()),
      ),
    ];
    return HrCard(
      padding: const EdgeInsets.fromLTRB(8, 16, 8, 12),
      child: LayoutBuilder(
        builder: (context, box) {
          final cols = box.maxWidth >= 560 ? 6 : 3;
          final w = box.maxWidth / cols;
          return Wrap(
            runSpacing: 8,
            children: [for (final i in items) SizedBox(width: w, child: i)],
          );
        },
      ),
    );
  }

  /// "Đơn từ của tôi" trong tháng.
  Widget _myRequestsCard(Map<String, dynamic> a) {
    final r = (a['myRequests'] as Map).cast<String, dynamic>();
    final ym = '${a['month'] ?? ''}';
    void open() => _go(const RequestsScreen());
    return HrCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(color: const Color(0xFFFFF1E6), borderRadius: BorderRadius.circular(12)),
                child: const Icon(Icons.description_outlined, color: Color(Brand.brown)),
              ),
              const SizedBox(width: 12),
              const Expanded(
                child: Text('Đơn từ của tôi', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w700)),
              ),
              if (ym.length == 7)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  decoration: BoxDecoration(color: const Color(0xFFF3F4F6), borderRadius: BorderRadius.circular(12)),
                  child: Text(
                    '${ym.substring(5)}/${ym.substring(0, 4)}',
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 8),
          const Text('Thống kê đơn theo ngày áp dụng trong tháng', style: TextStyle(color: Color(Brand.muted))),
          const SizedBox(height: 14),
          Row(
            children: [
              HrStatBox(value: '${asNum(r['total']).toInt()}', label: 'Tổng đơn', onTap: open),
              const SizedBox(width: 8),
              HrStatBox(
                value: '${asNum(r['approved']).toInt()}',
                label: 'Đã duyệt',
                color: Color(Brand.good),
                onTap: open,
              ),
              const SizedBox(width: 8),
              HrStatBox(
                value: '${asNum(r['pending']).toInt()}',
                label: 'Chờ duyệt',
                color: const Color(0xFFF59E0B),
                onTap: open,
              ),
              const SizedBox(width: 8),
              HrStatBox(
                value: '${asNum(r['cancelled']).toInt()}',
                label: 'Huỷ/từ chối',
                color: Color(Brand.dangerMid),
                onTap: open,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _HeaderButton extends StatelessWidget {
  const _HeaderButton({required this.icon, required this.tooltip, required this.onTap});
  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Material(
    color: Colors.white.withValues(alpha: 0.12),
    borderRadius: BorderRadius.circular(16),
    child: InkWell(
      borderRadius: BorderRadius.circular(16),
      onTap: onTap,
      child: Tooltip(
        message: tooltip,
        child: SizedBox(width: 48, height: 48, child: Icon(icon, color: Colors.white, size: 24)),
      ),
    ),
  );
}
