import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../api.dart';
import '../../config.dart';
import '../../session.dart';
import 'sales_format.dart';
import 'sales_screen.dart';
import 'shift_report_screen.dart';

/// Mệnh giá đếm két — khớp DENOMINATIONS ở src/lib/pos/shifts.ts + PosShiftsPage (sửa thì sửa cả 3).
const shiftDenominations = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000];

/// Chốt ca bán hàng trên app (giống hộp Chốt ca của PosShiftsPage trên web):
/// đếm tiền theo mệnh giá (hoặc nhập tổng), đối soát chuyển khoản, ghi chú bắt buộc khi lệch.
/// Server: POST /api/pos/shifts {action:'close'} — quyền Thêm `Menu_POSShifts`.
class CloseShiftScreen extends StatefulWidget {
  const CloseShiftScreen({super.key, required this.shift, this.pendingCount = 0});

  /// `activeShift` của GET /api/pos/shifts
  final Map<String, dynamic> shift;
  final int pendingCount;

  @override
  State<CloseShiftScreen> createState() => _CloseShiftScreenState();
}

class _CloseShiftScreenState extends State<CloseShiftScreen> {
  final Map<int, int> _counts = {for (final d in shiftDenominations) d: 0};
  final Map<int, TextEditingController> _countCtrls = {for (final d in shiftDenominations) d: TextEditingController()};
  bool _byTotal = false;
  final _totalCtrl = TextEditingController();
  final _transferCtrl = TextEditingController();
  bool _noTransfer = false;
  final _notesCtrl = TextEditingController();
  bool _saving = false;

  Map<String, dynamic> get s => widget.shift;
  num get _expected => asNum(s['ExpectedCash']);
  num get _qrSales => asNum(s['LiveQRSales']);

  num get _actual =>
      _byTotal ? _parseMoney(_totalCtrl.text) : shiftDenominations.fold<num>(0, (a, d) => a + d * (_counts[d] ?? 0));
  bool get _counted => _byTotal ? _totalCtrl.text.trim().isNotEmpty : _counts.values.any((c) => c > 0);
  num? get _transferActual => _noTransfer || _transferCtrl.text.trim().isEmpty ? null : _parseMoney(_transferCtrl.text);
  num get _cashDiff => _actual - _expected;
  num? get _transferDiff => _transferActual == null ? null : _transferActual! - _qrSales;

  static num _parseMoney(String v) => num.tryParse(v.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;

  @override
  void dispose() {
    for (final c in _countCtrls.values) {
      c.dispose();
    }
    _totalCtrl.dispose();
    _transferCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  void _setCount(int d, int v) {
    final n = v < 0 ? 0 : v;
    setState(() => _counts[d] = n);
    final text = n == 0 ? '' : '$n';
    if (_countCtrls[d]!.text != text) _countCtrls[d]!.text = text;
  }

  Future<bool> _confirm(String title, String body, {String ok = 'Đồng ý'}) async {
    final r = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Text(body),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Quay lại')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(ok)),
        ],
      ),
    );
    return r == true;
  }

  void _snack(String m) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));

  Future<void> _submit() async {
    if (_saving) return;
    if (!_noTransfer && _transferCtrl.text.trim().isEmpty) {
      _snack('Nhập tiền chuyển khoản thực nhận, hoặc tích "Chưa đối soát được"');
      return;
    }
    final lech = _cashDiff != 0 || (_transferDiff != null && _transferDiff != 0);
    if (lech && _notesCtrl.text.trim().isEmpty) {
      _snack('Ca bị lệch tiền, bắt buộc ghi chú lý do');
      return;
    }
    if (!_counted &&
        !await _confirm('Chưa đếm tiền két', 'Tiền mặt thực tế đang là 0đ. Vẫn chốt ca?', ok: 'Vẫn chốt')) {
      return;
    }
    var confirmPending = false;
    if (widget.pendingCount > 0) {
      if (!await _confirm(
        'Còn đơn chưa thanh toán',
        'Còn ${widget.pendingCount} đơn chưa thanh toán. Đơn thanh toán sau khi chốt sẽ thuộc ca sau. Vẫn chốt ca?',
        ok: 'Vẫn chốt',
      )) {
        return;
      }
      confirmPending = true;
    }
    if (!mounted) return;
    if (!await _confirm(
      'Chốt ca ${s['ShiftCode'] ?? ''}?',
      'Tiền mặt thực tế ${fmtMoney(_actual)} (${_cashDiff == 0 ? 'khớp' : 'lệch ${fmtMoney(_cashDiff)}'})'
          '${_transferDiff == null ? '\nChuyển khoản: chưa đối soát' : '\nChuyển khoản ${_transferDiff == 0 ? 'khớp' : 'lệch ${fmtMoney(_transferDiff)}'}'}'
          '\n\nSau khi chốt không sửa được số đã đếm.',
      ok: 'Chốt ca',
    )) {
      return;
    }
    await _send(confirmPending);
  }

  Future<void> _send(bool confirmPending) async {
    setState(() => _saving = true);
    try {
      final d = await AppScope.of(context).api.post(
        '/api/pos/shifts',
        data: {
          'action': 'close',
          if (!_byTotal)
            'denominations': {
              for (final e in _counts.entries)
                if (e.value > 0) '${e.key}': e.value,
            },
          'closingCashActual': _actual,
          'transferActual': _transferActual,
          'notes': _notesCtrl.text.trim(),
          'confirmPending': confirmPending,
        },
      );
      if (!mounted) return;
      final id = asNum(d['shiftId'] ?? s['Id']).toInt();
      final st = d['stocktake'] is Map ? d['stocktake'] as Map : null;
      _snack(
        'Đã chốt ca ${s['ShiftCode'] ?? ''}'
        '${st?['code'] != null ? ', giao việc kiểm kê ${st!['code']} cho Tổ bán hàng' : ''}',
      );
      Navigator.of(context).pushReplacement(MaterialPageRoute<void>(builder: (_) => ShiftReportScreen(shiftId: id)));
    } catch (e) {
      final msg = errorMessage(e);
      // Có đơn mới chưa thanh toán phát sinh trong lúc đếm → hỏi lại
      if (!confirmPending && e is ApiException && e.status == 409 && msg.contains('chưa thanh toán')) {
        if (mounted) setState(() => _saving = false);
        if (mounted && await _confirm('Còn đơn chưa thanh toán', '$msg. Vẫn chốt ca?', ok: 'Vẫn chốt')) {
          await _send(true);
        }
        return;
      }
      if (mounted) _snack(msg);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final diffColor = _cashDiff == 0 ? Color(Brand.good) : Color(Brand.danger);
    final trDiff = _transferDiff;
    return Scaffold(
      appBar: AppBar(title: Text('Chốt ca ${s['ShiftCode'] ?? ''}')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 100),
        children: [
          if (widget.pendingCount > 0)
            Card(
              color: Color(Brand.warnBgLight),
              elevation: 0,
              child: ListTile(
                leading: Icon(Icons.warning_amber_rounded, color: Color(Brand.warn)),
                title: Text('Còn ${widget.pendingCount} đơn chưa thanh toán'),
                subtitle: const Text('Nên thanh toán hoặc huỷ ở máy POS trước khi chốt'),
              ),
            ),
          SalesCard(
            title: 'Doanh thu ca',
            children: [
              SalesRow('Tổng doanh thu', fmtMoney(s['LiveTotalSales']), bold: true),
              SalesRow('Tiền mặt', fmtMoney(s['LiveCashSales'])),
              SalesRow('Chuyển khoản', fmtMoney(s['LiveQRSales'])),
              if (asNum(s['LiveOtherSales']) != 0) SalesRow('Khác', fmtMoney(s['LiveOtherSales'])),
              const Divider(height: 16),
              SalesRow('Tiền đầu ca', fmtMoney(s['OpeningCash'])),
              SalesRow('Nộp vào két', fmtMoney(s['TotalPaidIn'])),
              SalesRow('Chi ra (phiếu chi)', fmtMoney(s['TotalPaidOut'])),
              SalesRow('Tiền mặt phải có', fmtMoney(_expected), bold: true),
            ],
          ),
          SalesCard(
            title: 'Tiền mặt thực tế trong két',
            children: [
              SegmentedButton<bool>(
                showSelectedIcon: false,
                segments: const [
                  ButtonSegment(value: false, label: Text('Đếm theo mệnh giá')),
                  ButtonSegment(value: true, label: Text('Nhập tổng')),
                ],
                selected: {_byTotal},
                onSelectionChanged: (v) => setState(() => _byTotal = v.first),
              ),
              const SizedBox(height: 10),
              if (_byTotal)
                TextField(
                  controller: _totalCtrl,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  decoration: const InputDecoration(
                    labelText: 'Tổng tiền mặt đếm được (đ)',
                    border: OutlineInputBorder(),
                  ),
                  onChanged: (_) => setState(() {}),
                )
              else
                for (final d in shiftDenominations) _denomRow(d),
              const Divider(height: 20),
              SalesRow('Thực tế', fmtMoney(_actual), bold: true),
              SalesRow(
                'Chênh lệch két',
                _cashDiff == 0 ? 'Khớp' : '${_cashDiff > 0 ? '+' : ''}${fmtMoney(_cashDiff)}',
                color: diffColor,
                bold: true,
              ),
            ],
          ),
          SalesCard(
            title: 'Đối soát chuyển khoản',
            children: [
              Text(
                'Theo phần mềm: ${fmtMoney(_qrSales)}'
                '${asNum(s['ManualQROrders']) > 0 ? ' · ${asNum(s['ManualQROrders']).toInt()} đơn xác nhận tay (${fmtMoney(s['ManualQRAmount'])})' : ''}',
                style: const TextStyle(color: Color(Brand.muted)),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _transferCtrl,
                enabled: !_noTransfer,
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                decoration: const InputDecoration(
                  labelText: 'Thực nhận theo app / sao kê ngân hàng (đ)',
                  border: OutlineInputBorder(),
                ),
                onChanged: (_) => setState(() {}),
              ),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                dense: true,
                value: _noTransfer,
                onChanged: (v) => setState(() => _noTransfer = v == true),
                title: const Text('Chưa đối soát được (chưa xem được ngân hàng)'),
                controlAffinity: ListTileControlAffinity.leading,
              ),
              if (trDiff != null)
                SalesRow(
                  'Chênh lệch chuyển khoản',
                  trDiff == 0 ? 'Khớp' : '${trDiff > 0 ? '+' : ''}${fmtMoney(trDiff)}',
                  color: trDiff == 0 ? Color(Brand.good) : Color(Brand.danger),
                  bold: true,
                ),
            ],
          ),
          SalesCard(
            title: 'Ghi chú',
            children: [
              TextField(
                controller: _notesCtrl,
                maxLines: 3,
                decoration: InputDecoration(
                  hintText: 'Bắt buộc khi lệch tiền mặt hoặc chuyển khoản',
                  border: const OutlineInputBorder(),
                  errorText: (_cashDiff != 0 || (trDiff != null && trDiff != 0)) && _notesCtrl.text.trim().isEmpty
                      ? 'Ca bị lệch, ghi lý do'
                      : null,
                ),
                onChanged: (_) => setState(() {}),
              ),
            ],
          ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
          child: FilledButton.icon(
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
            onPressed: _saving ? null : _submit,
            icon: _saving
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                  )
                : const Icon(Icons.lock_outline),
            label: Text('Chốt ca, thực tế ${fmtMoney(_actual)}'),
          ),
        ),
      ),
    );
  }

  Widget _denomRow(int d) {
    final c = _counts[d] ?? 0;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        children: [
          SizedBox(
            width: 76,
            child: Text(fmtMoney(d), style: const TextStyle(fontWeight: FontWeight.w700)),
          ),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(right: 10),
              child: Text(
                c > 0 ? fmtMoney(d * c) : '',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.right,
                style: const TextStyle(color: Color(Brand.muted), fontSize: 13),
              ),
            ),
          ),
          IconButton.outlined(
            style: IconButton.styleFrom(side: const BorderSide(color: Color(Brand.lineStrong))),
            onPressed: c > 0 ? () => _setCount(d, c - 1) : null,
            icon: const Icon(Icons.remove, size: 18),
          ),
          const SizedBox(width: 6),
          SizedBox(
            width: 60,
            child: TextField(
              controller: _countCtrls[d],
              textAlign: TextAlign.center,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: const InputDecoration(
                hintText: '0',
                isDense: true,
                border: OutlineInputBorder(),
                contentPadding: EdgeInsets.symmetric(vertical: 8),
              ),
              onChanged: (v) => setState(() => _counts[d] = int.tryParse(v) ?? 0),
            ),
          ),
          const SizedBox(width: 6),
          IconButton.outlined(
            style: IconButton.styleFrom(side: const BorderSide(color: Color(Brand.lineStrong))),
            onPressed: () => _setCount(d, c + 1),
            icon: const Icon(Icons.add, size: 18),
          ),
        ],
      ),
    );
  }
}
