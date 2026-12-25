import 'package:flutter/material.dart';

import '../../config.dart';

import '../../api.dart';
import '../../session.dart';
import '../../ui/widgets.dart';
import '../sales/sales_format.dart';
import 'hr_common.dart';

// Bảng lương của tôi (bố cục HappyTime): chọn Thời gian + "Bảo mật 2 lớp" — nhập lại mật khẩu đăng nhập mới xem được.
// Server: POST /api/hr/me/payslips { password } → danh sách phiếu; POST /api/hr/me/payslips/:id (xác nhận / phản hồi).

// Không nhớ gì giữa các lần mở: rời màn này, hoặc chuyển sang app khác rồi quay lại, đều phải nhập lại mật khẩu.

class PayslipsScreen extends StatefulWidget {
  const PayslipsScreen({super.key});

  @override
  State<PayslipsScreen> createState() => _PayslipsScreenState();
}

class _PayslipsScreenState extends State<PayslipsScreen> with WidgetsBindingObserver {
  List<Map<String, dynamic>>? _list;
  int _months = 3; // 0 = tất cả
  bool _asking = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _unlock());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // `inactive` (kéo thanh thông báo, hộp thoại hệ thống) không tính là rời app
    if (state == AppLifecycleState.hidden || state == AppLifecycleState.paused) {
      if (_list == null) return;
      // Đóng phiếu / hộp thoại đang mở phía trên rồi xoá số liệu khỏi màn hình
      final route = ModalRoute.of(context);
      if (route != null) Navigator.of(context).popUntil((r) => r == route);
      setState(() => _list = null);
    } else if (state == AppLifecycleState.resumed && _list == null) {
      _unlock();
    }
  }

  Future<void> _unlock() async {
    if (_asking || !mounted) return;
    _asking = true;
    final list = await showDialog<List<Map<String, dynamic>>>(
      context: context,
      barrierDismissible: false,
      builder: (_) => const _PasswordDialog(),
    );
    _asking = false;
    if (!mounted) return;
    if (list == null) {
      Navigator.of(context).pop();
      return;
    }
    setState(() => _list = list);
  }

  Future<void> _pickPeriod() async {
    final v = await showModalBottomSheet<int>(
      context: context,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (c) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final e in const {
              3: '3 tháng gần nhất',
              6: '6 tháng gần nhất',
              12: '12 tháng gần nhất',
              0: 'Tất cả',
            }.entries)
              ListTile(
                title: Text(e.value),
                trailing: _months == e.key ? const Icon(Icons.check, color: hrBrand) : null,
                onTap: () => Navigator.pop(c, e.key),
              ),
          ],
        ),
      ),
    );
    if (v != null) setState(() => _months = v);
  }

  String get _periodLabel => _months == 0 ? 'Tất cả' : '$_months tháng gần nhất';

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final minYm = _months == 0 ? '' : hrYmd.format(DateTime(now.year, now.month - _months + 1, 1)).substring(0, 7);
    final rows = (_list ?? const <Map<String, dynamic>>[])
        .where((p) => '${p['YearMonth']}'.compareTo(minYm) >= 0)
        .toList();
    return Scaffold(
      backgroundColor: hrBg,
      appBar: hrAppBar('Bảng lương'),
      body: Column(
        children: [
          Material(
            color: Colors.white,
            child: InkWell(
              onTap: _pickPeriod,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('Thời gian', style: TextStyle(color: Color(Brand.muted))),
                          Text(
                            _periodLabel,
                            style: const TextStyle(color: Color(Brand.link), fontSize: 17, fontWeight: FontWeight.w600),
                          ),
                        ],
                      ),
                    ),
                    const Icon(Icons.keyboard_arrow_down),
                  ],
                ),
              ),
            ),
          ),
          Expanded(
            child: _list == null
                ? const SizedBox()
                : ListView(
                    padding: const EdgeInsets.all(12),
                    children: [
                      if (rows.isEmpty)
                        const HrEmpty('Chưa có phiếu lương nào được công bố', icon: Icons.receipt_long_outlined),
                      for (final p in rows)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: _PayslipCard(
                            p: p,
                            onTap: () async {
                              await Navigator.of(context)
                                  .push<void>(MaterialPageRoute(builder: (_) => PayslipScreen(payslip: p)));
                              if (mounted) setState(() {});
                            },
                          ),
                        ),
                    ],
                  ),
          ),
        ],
      ),
    );
  }
}

class _PayslipCard extends StatelessWidget {
  const _PayslipCard({required this.p, required this.onTap});
  final Map<String, dynamic> p;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ym = '${p['YearMonth']}';
    final st = p['EmployeeStatus'];
    return HrCard(
      onTap: onTap,
      child: Row(
        children: [
          Container(
            width: 48,
            height: 48,
            decoration: BoxDecoration(color: const Color(Brand.warnBg), borderRadius: BorderRadius.circular(14)),
            child: const Icon(Icons.request_quote_outlined, color: Color(Brand.link)),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Lương tháng ${ym.substring(5)}/${ym.substring(0, 4)}',
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
                ),
                const SizedBox(height: 2),
                Text(
                  [
                    p['PayrollStatus'] == 'paid' ? 'Đã chi lương' : 'Chờ chi lương',
                    st == 'confirmed'
                        ? 'Đã xác nhận'
                        : st == 'feedback'
                        ? 'Đã phản hồi'
                        : 'Chưa xác nhận',
                  ].join(' · '),
                  style: TextStyle(fontSize: 13, color: st == null ? const Color(Brand.link) : Color(Brand.muted)),
                ),
              ],
            ),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              const Text('Thực lĩnh', style: TextStyle(fontSize: 12, color: Color(Brand.muted))),
              Text(
                fmtMoney(p['Net']),
                style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17, color: Color(Brand.link)),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _PasswordDialog extends StatefulWidget {
  const _PasswordDialog();

  @override
  State<_PasswordDialog> createState() => _PasswordDialogState();
}

class _PasswordDialogState extends State<_PasswordDialog> {
  final _c = TextEditingController();
  bool _show = false;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  Future<void> _go() async {
    if (_c.text.isEmpty) return setState(() => _error = 'Nhập mật khẩu');
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final d = await AppScope.of(context).api.post('/api/hr/me/payslips', data: {'password': _c.text});
      if (mounted) Navigator.of(context).pop(hrList(d['payslips']));
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e is ApiException && e.status == 405 ? 'Server chưa hỗ trợ, cần cập nhật server' : errorMessage(e);
          _busy = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => Dialog(
    backgroundColor: Colors.white,
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
    child: Padding(
      padding: const EdgeInsets.fromLTRB(24, 28, 24, 20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Stack(
            clipBehavior: Clip.none,
            children: [
              const Icon(Icons.receipt_long, size: 72, color: Color(Brand.orange)),
              Positioned(
                right: -14,
                bottom: -6,
                child: Container(
                  padding: const EdgeInsets.all(6),
                  decoration: const BoxDecoration(color: Color(Brand.good), shape: BoxShape.circle),
                  child: const Icon(Icons.lock, color: Colors.white, size: 22),
                ),
              ),
            ],
          ),
          const SizedBox(height: 18),
          const Text('Bảo mật 2 lớp', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w600)),
          const SizedBox(height: 6),
          const Text('Nhập mật khẩu để tiếp tục', style: TextStyle(color: Color(Brand.muted), fontSize: 15)),
          const SizedBox(height: 18),
          TextField(
            controller: _c,
            obscureText: !_show,
            autofocus: true,
            onSubmitted: (_) => _go(),
            decoration: InputDecoration(
              hintText: 'Nhập mật khẩu',
              errorText: _error,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
              suffixIcon: IconButton(
                icon: Icon(_show ? Icons.visibility_outlined : Icons.visibility_off_outlined),
                onPressed: () => setState(() => _show = !_show),
              ),
            ),
          ),
          const SizedBox(height: 20),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size.fromHeight(50),
                    foregroundColor: Color(Brand.brown),
                  ),
                  onPressed: _busy ? null : () => Navigator.of(context).pop(),
                  child: const Text('Hủy bỏ', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: FilledButton(
                  style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                  onPressed: _busy ? null : _go,
                  child: _busy
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                        )
                      : const Text('Tiếp tục', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                ),
              ),
            ],
          ),
        ],
      ),
    ),
  );
}

/// Chi tiết phiếu lương. Xác nhận / phản hồi ghi luôn vào map `payslip` (danh sách đang giữ trong bộ nhớ).
class PayslipScreen extends StatefulWidget {
  const PayslipScreen({super.key, required this.payslip});
  final Map<String, dynamic> payslip;

  @override
  State<PayslipScreen> createState() => _PayslipScreenState();
}

class _PayslipScreenState extends State<PayslipScreen> {
  bool _busy = false;
  late String? _status = widget.payslip['EmployeeStatus'] as String?;

  Future<void> _respond(String action) async {
    String? note;
    if (action == 'feedback') {
      final c = TextEditingController();
      note = await showDialog<String>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Phản hồi phiếu lương'),
          content: TextField(
            controller: c,
            maxLines: 3,
            autofocus: true,
            decoration: const InputDecoration(hintText: 'Ví dụ: thiếu 1 công ngày 12'),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Huỷ')),
            FilledButton(onPressed: () => Navigator.pop(ctx, c.text.trim()), child: const Text('Gửi')),
          ],
        ),
      );
      if (note == null || note.isEmpty) return;
    }
    if (!mounted) return;
    setState(() => _busy = true);
    try {
      await AppScope.of(context).api
          .post('/api/hr/me/payslips/${widget.payslip['Id']}', data: {'action': action, 'note': note});
      if (!mounted) return;
      setState(() => _status = action == 'confirm' ? 'confirmed' : 'feedback');
      widget.payslip['EmployeeStatus'] = _status; // danh sách (bộ nhớ) cập nhật theo
      showSnack(context, action == 'confirm' ? 'Đã xác nhận phiếu lương' : 'Đã gửi phản hồi cho quản lý');
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.payslip;
    final d = (p['Detail'] as Map?)?.cast<String, dynamic>() ?? const {};
    final lines = hrList(d['lines']);
    final ym = '${p['YearMonth']}';
    final hourly = d['salaryType'] == 'hourly';
    Widget row(String label, String value, {String? note, Color? color, bool bold = false}) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 7),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: TextStyle(fontWeight: bold ? FontWeight.w700 : null)),
                if (note != null && note.isNotEmpty)
                  Text(note, style: const TextStyle(fontSize: 12, color: Color(Brand.muted))),
              ],
            ),
          ),
          Text(
            value,
            style: TextStyle(fontWeight: bold ? FontWeight.w700 : FontWeight.w500, color: color),
          ),
        ],
      ),
    );
    Widget section(String title, List<Widget> children) => HrCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
          const SizedBox(height: 4),
          ...children,
        ],
      ),
    );
    final fixedList = hrList(d['fixedAllowances']);
    final fixed = fixedList.fold<num>(0, (s, a) => s + asNum(a['amount']));
    final fixedNames = fixedList.map((a) => '${a['name']}').join(', ');
    final insurance = asNum(d['insuranceSalary']);
    final base = asNum(d['baseSalary']);
    final sameInsurance = d['salaryType'] == 'monthly' && insurance > 0 && insurance == base;
    final actual = d['actualDays'] != null
        ? asNum(d['actualDays'])
        : asNum(d['units']) + asNum(d['paidLeave']) + asNum(d['business']);
    final holidays = asNum(d['holidayPaidDays']) + asNum(d['holidayWorkUnits']);
    final otNormal = d['otNormalHours'] != null ? asNum(d['otNormalHours']) : asNum(d['otHours']);
    final late = hrInt(d['lateCount']) + hrInt(d['earlyCount']);
    final note = '${d['note'] ?? ''}'.trim();
    return Scaffold(
      backgroundColor: hrBg,
      appBar: hrAppBar('Phiếu lương ${ym.substring(5)}/${ym.substring(0, 4)}'),
      body: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          HrCard(
            child: Column(
              children: [
                const Text('Tiền thực nhận', style: TextStyle(color: Color(Brand.muted))),
                Text(
                  fmtMoney(p['Net']),
                  style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: Color(Brand.link)),
                ),
                if ('${d['name'] ?? ''}'.isNotEmpty)
                  Text(
                    [
                      d['name'],
                      d['employeeCode'],
                      d['position'],
                    ].where((x) => x != null && '$x'.isNotEmpty).join(' · '),
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 13, color: Color(Brand.muted)),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          section('1. Các chỉ tiêu chung', [
            if (hourly)
              row('Lương theo giờ', fmtMoney(d['hourlyRate']))
            else
              row(
                d['salaryType'] == 'daily'
                    ? 'Lương / ngày công'
                    : sameInsurance
                    ? 'Lương cơ bản (mức đóng BHXH)'
                    : 'Lương cơ bản',
                fmtMoney(base),
              ),
            if (!sameInsurance && insurance > 0) row('Mức đóng BHXH', fmtMoney(insurance)),
            if (fixed > 0)
              row(fixedNames.isEmpty ? 'Phụ cấp cố định' : 'Phụ cấp cố định ($fixedNames)', fmtMoney(fixed)),
            if (hourly)
              row('Giờ làm (đã làm tròn)', hrNum(asNum(d['hours'])))
            else ...[
              if (d['salaryType'] == 'monthly') row('Ngày công chế độ', '${d['standardDays'] ?? ''}'),
              row('Ngày công thực tế', '${hrNum(actual)}  |  Lễ ${hrNum(holidays)}'),
            ],
            row('Giờ tăng ca', '${hrNum(otNormal)} (thường)  |  ${hrNum(asNum(d['otHolidayHours']))} (lễ)'),
            if (late > 0 || hrInt(d['absent']) > 0)
              row('Đi muộn + về sớm / vắng', '$late lần / ${hrInt(d['absent'])} ngày'),
          ]),
          const SizedBox(height: 12),
          section('2. Thu nhập', [
            for (final l in lines.where((l) => l['group'] == 'earn'))
              row('${l['label']}', fmtMoney(l['amount']), note: l['note'] as String?),
            const Divider(),
            row('Tổng thu nhập', fmtMoney(p['Gross']), bold: true),
          ]),
          const SizedBox(height: 12),
          section('3. Giảm trừ', [
            for (final l in lines.where((l) => l['group'] == 'deduct'))
              row(
                '${l['label']}',
                asNum(l['amount']) == 0 ? '0' : '-${fmtMoney(l['amount'])}',
                note: l['note'] as String?,
                color: asNum(l['amount']) == 0 ? null : Color(Brand.danger),
              ),
            const Divider(),
            row('Tổng giảm trừ', '-${fmtMoney(p['Deductions'])}', bold: true, color: Color(Brand.danger)),
          ]),
          const SizedBox(height: 12),
          HrCard(child: row('4. Tiền thực nhận', fmtMoney(p['Net']), bold: true, color: hrBrand)),
          if (note.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(note, style: const TextStyle(fontSize: 13, color: Color(Brand.muted))),
          ],
          const SizedBox(height: 12),
          if (_status == 'confirmed')
            Text(
              'Bạn đã xác nhận phiếu lương này.',
              textAlign: TextAlign.center,
              style: TextStyle(color: Color(Brand.good)),
            )
          else if (_status == 'feedback')
            const Text(
              'Bạn đã gửi phản hồi, quản lý sẽ kiểm tra.',
              textAlign: TextAlign.center,
              style: TextStyle(color: Color(Brand.link)),
            ),
        ],
      ),
      bottomNavigationBar: _status == 'confirmed'
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                child: Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52)),
                        onPressed: _busy ? null : () => _respond('feedback'),
                        child: const Text('Phản hồi / thắc mắc'),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: FilledButton(
                        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
                        onPressed: _busy ? null : () => _respond('confirm'),
                        child: const Text('Xác nhận đúng'),
                      ),
                    ),
                  ],
                ),
              ),
            ),
    );
  }
}
