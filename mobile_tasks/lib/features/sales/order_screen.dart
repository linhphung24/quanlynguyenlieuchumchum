import 'dart:convert';

import 'package:flutter/material.dart';

import '../../api.dart';
import '../../config.dart';
import '../../session.dart';
import '../../ui/widgets.dart' show showSnack;
import 'edit_order_screen.dart';
import 'review_common.dart';
import 'sales_format.dart';
import 'sales_screen.dart';

/// Chi tiết 1 đơn POS đã thanh toán (`GET /api/pos/orders/:id/edit`): món, thanh toán, người mua, hóa đơn, lịch sử sửa.
/// Mở từ tab Duyệt HĐĐT ([review] = dòng duyệt → có nút Duyệt / Không xuất) hoặc từ báo cáo ca.
/// Trả `true` khi đơn đã thay đổi (duyệt / sửa / không xuất) để màn trước tải lại.
class OrderScreen extends StatefulWidget {
  const OrderScreen({super.key, required this.orderId, this.review});
  final int orderId;
  final Map<String, dynamic>? review;

  @override
  State<OrderScreen> createState() => _OrderScreenState();
}

class _OrderScreenState extends State<OrderScreen> {
  Map<String, dynamic>? _d;
  Map<String, dynamic>? _review;
  bool _loading = true;
  bool _busy = false;
  bool _changed = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _review = widget.review;
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      await _load();
      // Mở từ báo cáo ca (chưa có dòng duyệt) → người duyệt vẫn thấy trạng thái + nút Duyệt / Không xuất
      if (_review == null) await _reloadReview();
    });
  }

  Future<void> _load() async {
    final api = AppScope.of(context).api;
    try {
      final d = await api.get('/api/pos/orders/${widget.orderId}/edit');
      if (!mounted) return;
      setState(() {
        _d = (d as Map).cast<String, dynamic>();
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  /// Sau khi duyệt / không xuất: đọc lại dòng duyệt của đơn (trạng thái hóa đơn mới) theo ngày thanh toán.
  Future<void> _reloadReview() async {
    if (!mounted) return;
    final paid = parseWall(_d?['order']?['PaidAt']);
    if (paid == null || !AppScope.of(context).has(AppModule.salesReview)) return;
    try {
      final d = await AppScope.of(context).api
          .get('/api/einvoices/review', query: {'from': ymd(paid), 'to': ymd(paid)});
      final row = ((d['orders'] as List?) ?? const []).whereType<Map>().where(
        (o) => asNum(o['Id']).toInt() == widget.orderId,
      );
      if (mounted && row.isNotEmpty) setState(() => _review = row.first.cast<String, dynamic>());
    } catch (_) {}
  }

  Future<void> _run(Future<void> Function() fn) async {
    setState(() => _busy = true);
    try {
      await fn();
      _changed = true;
      await Future.wait([_load(), _reloadReview()]);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _approve() async {
    final api = AppScope.of(context).api;
    await _run(() async {
      final d = await api.post(
        '/api/einvoices/review',
        data: {
          'action': 'approve',
          'orderIds': [widget.orderId],
        },
      );
      final results = (d['results'] as List?) ?? const [];
      if (mounted && results.isNotEmpty) {
        final r = results.first as Map;
        showSnack(context, '${r['message'] ?? ''}', error: r['ok'] != true);
      }
    });
  }

  Future<void> _skip() async {
    final reason = await askReason(
      context,
      title: 'Không xuất hóa đơn',
      hint: 'Lý do (vd đơn thử, đơn nội bộ…)',
      ok: 'Không xuất',
    );
    if (reason == null || !mounted) return;
    final api = AppScope.of(context).api;
    await _run(
      () => api.post('/api/einvoices/review', data: {'action': 'skip', 'orderId': widget.orderId, 'reason': reason}),
    );
  }

  Future<void> _unskip() async {
    final api = AppScope.of(context).api;
    await _run(() => api.post('/api/einvoices/review', data: {'action': 'unskip', 'orderId': widget.orderId}));
  }

  Future<void> _edit() async {
    final saved = await Navigator.of(context)
        .push<bool>(MaterialPageRoute(builder: (_) => EditOrderScreen(data: _d!), fullscreenDialog: true));
    if (saved == true) {
      _changed = true;
      setState(() => _loading = true);
      await Future.wait([_load(), _reloadReview()]);
    }
  }

  Map<String, dynamic> _buyer() {
    final b = _review?['Buyer'];
    if (b is Map) return b.cast<String, dynamic>();
    final raw = _d?['order']?['EInvoiceBuyer'];
    if (raw is String && raw.isNotEmpty) {
      try {
        return (jsonDecode(raw) as Map).cast<String, dynamic>();
      } catch (_) {}
    }
    return const {};
  }

  @override
  Widget build(BuildContext context) {
    final order = (_d?['order'] as Map?)?.cast<String, dynamic>();
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) Navigator.of(context).pop(_changed);
      },
      child: Scaffold(
        appBar: AppBar(title: Text(order?['OrderCode']?.toString() ?? 'Đơn hàng')),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null || order == null
            ? SalesMessage(icon: Icons.error_outline, text: _error ?? 'Không tìm thấy đơn')
            : RefreshIndicator(onRefresh: _load, child: _body(order)),
        bottomNavigationBar: order == null ? null : _actions(),
      ),
    );
  }

  Widget _body(Map<String, dynamic> o) {
    final details = (o['Details'] as List?) ?? const [];
    final edits = (_d?['edits'] as List?) ?? const [];
    final inv = _d?['einvoice'];
    final buyer = _buyer();
    final review = _review;
    final warns = review == null ? const <String>[] : reviewWarnings(review);
    final closedShift = o['ShiftId'] != null && o['ShiftStatus'] == 'closed';

    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        SalesCard(
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    fmtMoney(o['FinalAmount']),
                    style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: Color(Brand.brown)),
                  ),
                ),
                if (review != null) ReviewStateChip('${review['State']}'),
              ],
            ),
            Text(
              [
                'Thanh toán ${fmtDT(o['PaidAt'])}',
                if ((o['TableName'] ?? '').toString().isNotEmpty) '${o['TableName']}',
                if ((o['ShiftCode'] ?? '').toString().isNotEmpty)
                  'ca ${o['ShiftCode']}${closedShift ? ' (đã chốt)' : ''}',
              ].join(' · '),
              style: const TextStyle(color: Color(Brand.muted)),
            ),
            if ((o['CustomerName'] ?? '').toString().isNotEmpty)
              Text('Khách: ${o['CustomerName']}', style: const TextStyle(color: Color(Brand.muted))),
            if (warns.isNotEmpty) ...[
              const SizedBox(height: 8),
              Wrap(spacing: 6, runSpacing: 4, children: [for (final w in warns) WarnChip(w)]),
            ],
          ],
        ),
        SalesCard(
          title: 'Món (${details.length})',
          children: [
            for (final d in details.whereType<Map>()) _lineRow(d.cast<String, dynamic>()),
            const Divider(height: 16),
            if (asNum(o['DiscountAmount']) > 0) SalesRow('Giảm giá đơn', '−${fmtMoney(o['DiscountAmount'])}'),
            if (asNum(o['VatAmount']) > 0) SalesRow('VAT', fmtMoney(o['VatAmount'])),
            SalesRow('Tổng', fmtMoney(o['FinalAmount']), bold: true),
          ],
        ),
        SalesCard(
          title: 'Thanh toán',
          children: [
            SalesRow('Hình thức', paymentLabel(o['PaymentMethod'])),
            if (o['PaymentMethod'] == 'cash') ...[
              SalesRow('Khách đưa', fmtMoney(o['CashReceived'])),
              SalesRow('Thối lại', fmtMoney(o['CashChange'])),
            ],
            if ((o['TransactionRef'] ?? '').toString().isNotEmpty) SalesRow('Tham chiếu', '${o['TransactionRef']}'),
          ],
        ),
        SalesCard(
          title: 'Hóa đơn điện tử',
          children: [
            if ((buyer['taxCode'] ?? '').toString().isNotEmpty) ...[
              Text(
                '${buyer['legalName'] ?? buyer['fullName'] ?? ''}',
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              Text('MST ${buyer['taxCode']}'),
              if ((buyer['address'] ?? '').toString().isNotEmpty)
                Text('${buyer['address']}', style: const TextStyle(color: Color(Brand.muted))),
              if ((buyer['email'] ?? '').toString().isNotEmpty || (buyer['phone'] ?? '').toString().isNotEmpty)
                Text(
                  [buyer['email'], buyer['phone']].where((e) => (e ?? '').toString().isNotEmpty).join(' · '),
                  style: const TextStyle(color: Color(Brand.muted)),
                ),
              if (review?['RequestedBy'] != null)
                Text(
                  'Yêu cầu bởi ${review!['RequestedBy']} · ${fmtDT(review['RequestedAt'])}',
                  style: const TextStyle(color: Color(Brand.muted), fontSize: 12),
                ),
              const SizedBox(height: 6),
            ] else
              const Text(
                'Hóa đơn bán lẻ (khách không lấy hóa đơn công ty)',
                style: TextStyle(color: Color(Brand.muted)),
              ),
            if (review?['Invoice'] is Map)
              ..._invoiceInfo((review!['Invoice'] as Map).cast<String, dynamic>())
            else if (inv is Map)
              SalesRow('Hóa đơn', inv['InvNo'] != null ? 'Số ${inv['InvNo']}' : '${inv['Status']}'),
            if (review?['SkipReason'] != null)
              Text(
                'Không xuất: ${review!['SkipReason']} (${review['SkipBy'] ?? ''})',
                style: TextStyle(color: Color(Brand.sub)),
              ),
          ],
        ),
        if (edits.isNotEmpty)
          SalesCard(
            title: 'Lịch sử sửa đơn',
            children: [
              for (final e in edits.whereType<Map>())
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${e['EditedBy'] ?? ''} · ${fmtDT(e['EditedAt'])}',
                        style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                      ),
                      Text('Lý do: ${e['Reason'] ?? ''}'),
                      if ((e['Summary'] ?? '').toString().isNotEmpty)
                        Text('${e['Summary']}', style: const TextStyle(color: Color(Brand.muted), fontSize: 12)),
                    ],
                  ),
                ),
            ],
          ),
        const SizedBox(height: 16),
      ],
    );
  }

  List<Widget> _invoiceInfo(Map<String, dynamic> i) => [
    SalesRow(
      'Hóa đơn',
      i['InvNo'] != null ? 'Số ${i['InvNo']}' : (reviewStateLabels[i['Status']] ?? '${i['Status'] ?? ''}'),
      hint: [i['InvSeries'], i['By']].where((e) => (e ?? '').toString().isNotEmpty).join(' · '),
    ),
    if ((i['Error'] ?? '').toString().isNotEmpty)
      Text('${i['Error']}', style: TextStyle(color: Color(Brand.danger), fontSize: 12)),
  ];

  Widget _lineRow(Map<String, dynamic> d) {
    final pct = d['DiscountPercent'];
    final disc = asNum(d['Discount']);
    return SalesRow(
      '${d['ProductName'] ?? ''}',
      fmtMoney(d['Subtotal']),
      hint: [
        '${_qty(d['Quantity'])} × ${fmtMoney(d['Price'])}',
        if (pct != null && asNum(pct) > 0) 'CK ${_qty(pct)}%' else if (disc > 0) 'CK ${fmtMoney(disc)}',
        if ((d['Note'] ?? '').toString().isNotEmpty) '${d['Note']}',
      ].join(' · '),
    );
  }

  String _qty(dynamic v) {
    final n = asNum(v);
    return n == n.roundToDouble() ? '${n.toInt()}' : '$n';
  }

  Widget? _actions() {
    final s = AppScope.of(context);
    final canReview = s.has(AppModule.salesReview);
    final canEdit = _d?['rights']?['edit'] == true;
    final state = '${_review?['State'] ?? ''}';
    // Nút phụ 1 hàng, nút duyệt chiếm trọn hàng dưới (để chung 1 hàng thì chữ bị bóp dọc trên máy hẹp)
    final side = <Widget>[
      if (canEdit)
        Expanded(
          child: OutlinedButton.icon(
            onPressed: _busy ? null : _edit,
            icon: const Icon(Icons.edit_outlined),
            label: const Text('Sửa đơn'),
          ),
        ),
      if (canReview && state == 'awaiting')
        Expanded(
          child: OutlinedButton(onPressed: _busy ? null : _skip, child: const Text('Không xuất')),
        ),
      if (canReview && state == 'skipped')
        Expanded(
          child: OutlinedButton(onPressed: _busy ? null : _unskip, child: const Text('Bỏ "Không xuất"')),
        ),
    ];
    final approve = canReview && needsApproval.contains(state);
    if (side.isEmpty && !approve) return null;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (side.isNotEmpty)
              Row(
                children: [
                  for (final (i, b) in side.indexed) ...[if (i > 0) const SizedBox(width: 8), b],
                ],
              ),
            if (side.isNotEmpty && approve) const SizedBox(height: 8),
            if (approve)
              FilledButton.icon(
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                onPressed: _busy ? null : _approve,
                icon: _busy
                    ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.verified_outlined),
                label: Text(state == 'error' ? 'Phát hành lại' : 'Duyệt và phát hành'),
              ),
          ],
        ),
      ),
    );
  }
}
