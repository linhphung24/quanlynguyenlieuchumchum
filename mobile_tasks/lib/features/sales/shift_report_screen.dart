import 'package:flutter/material.dart';

import '../../api.dart';
import '../../config.dart';
import '../../models.dart';
import '../../session.dart';
import '../../ui/task_detail_screen.dart';
import 'order_screen.dart';
import 'expense_screen.dart';
import 'sales_format.dart';
import 'sales_screen.dart';

/// Báo cáo chốt ca (giống trang Chốt ca trên web): tiền, đối soát, món bán, đơn đã thanh toán, thu/chi két.
/// Ca đang mở → số liệu tạm tính.
class ShiftReportScreen extends StatefulWidget {
  const ShiftReportScreen({super.key, required this.shiftId});
  final int shiftId;

  @override
  State<ShiftReportScreen> createState() => _ShiftReportScreenState();
}

class _ShiftReportScreenState extends State<ShiftReportScreen> {
  Map<String, dynamic>? _r;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final d = await AppScope.of(context).api.get('/api/pos/reports/shift/${widget.shiftId}');
      if (!mounted) return;
      setState(() {
        _r = (d as Map).cast<String, dynamic>();
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final shift = (_r?['shift'] as Map?)?.cast<String, dynamic>();
    return Scaffold(
      appBar: AppBar(title: Text(shift?['ShiftCode']?.toString() ?? 'Báo cáo ca')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: _error != null || shift == null
                  ? SalesMessage(icon: Icons.error_outline, text: _error ?? 'Không tìm thấy ca')
                  : _body(shift),
            ),
    );
  }

  Widget _body(Map<String, dynamic> shift) {
    final s = (_r!['summary'] as Map).cast<String, dynamic>();
    final closed = shift['Status'] == 'closed';
    final items = (_r!['itemStats'] as List?) ?? const [];
    final orders = (_r!['orders'] as List?) ?? const [];
    final movements = (_r!['movements'] as List?) ?? const [];
    final denoms = _r!['denominations'];
    Color? diffColor(dynamic v) => v == null || asNum(v) == 0 ? null : Color(Brand.danger);
    String diffText(dynamic v) => v == null ? 'Chưa đối soát' : (asNum(v) == 0 ? 'Khớp' : fmtMoney(v));

    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        SalesCard(
          children: [
            Text(
              '${shift['CashierName'] ?? ''}${closed && shift['ClosedBy'] != null ? ' · chốt bởi ${shift['ClosedBy']}' : ''}',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            Text(
              'Mở ${fmtDT(shift['OpenedAt'])} · ${closed ? 'chốt ${fmtDT(shift['ClosedAt'])}' : 'đang mở (tạm tính)'}',
              style: const TextStyle(color: Color(Brand.muted), fontSize: 12),
            ),
            const SizedBox(height: 10),
            Text(
              fmtMoney(s['totalSales']),
              style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: Color(Brand.brown)),
            ),
            Text(
              '${asNum(s['totalOrders']).toInt()} đơn'
              '${asNum(s['cancelledOrders']) > 0 ? ' · ${asNum(s['cancelledOrders']).toInt()} huỷ (${fmtMoney(s['cancelledAmount'])})' : ''}'
              '${asNum(s['editedOrders']) > 0 ? ' · ${asNum(s['editedOrders']).toInt()} đơn đã sửa' : ''}',
              style: const TextStyle(color: Color(Brand.muted)),
            ),
          ],
        ),
        SalesCard(
          title: 'Doanh thu',
          children: [
            SalesRow('Tiền mặt', fmtMoney(s['cashSales'])),
            SalesRow(
              'Chuyển khoản',
              fmtMoney(s['qrSales']),
              hint: asNum(s['manualQrOrders']) > 0
                  ? '${asNum(s['manualQrOrders']).toInt()} đơn xác nhận tay · ${fmtMoney(s['manualQrAmount'])}'
                  : null,
            ),
            if (asNum(s['otherSales']) != 0) SalesRow('Khác', fmtMoney(s['otherSales'])),
            if (asNum(s['discountTotal']) > 0) SalesRow('Giảm giá', fmtMoney(s['discountTotal'])),
          ],
        ),
        SalesCard(
          title: 'Tiền mặt trong két',
          children: [
            SalesRow('Đầu ca', fmtMoney(s['openingCash'])),
            SalesRow('Nộp vào', fmtMoney(s['paidIn'])),
            SalesRow('Chi ra', fmtMoney(s['paidOut'])),
            SalesRow('Phải có', fmtMoney(s['expectedCash']), bold: true),
            if (closed) ...[
              SalesRow('Thực tế đếm', fmtMoney(s['closingCashActual'])),
              SalesRow('Chênh lệch', diffText(s['cashDifference']), color: diffColor(s['cashDifference'])),
            ],
          ],
        ),
        if (closed)
          SalesCard(
            title: 'Đối soát chuyển khoản',
            children: [
              SalesRow('Theo phần mềm', fmtMoney(s['qrSales'])),
              SalesRow('Thực nhận', s['transferActual'] == null ? '—' : fmtMoney(s['transferActual'])),
              SalesRow('Chênh lệch', diffText(s['transferDifference']), color: diffColor(s['transferDifference'])),
            ],
          ),
        if (_r!['stocktake'] is Map) _stocktake((_r!['stocktake'] as Map).cast<String, dynamic>()),
        if (denoms is Map && denoms.isNotEmpty)
          SalesCard(
            title: 'Bảng kê tiền',
            children: [
              for (final e in (denoms.entries.toList()..sort((a, b) => asNum(b.key).compareTo(asNum(a.key)))))
                if (asNum(e.value) > 0)
                  SalesRow('${fmtMoney(e.key)} × ${asNum(e.value).toInt()}', fmtMoney(asNum(e.key) * asNum(e.value))),
            ],
          ),
        if (items.isNotEmpty)
          SalesCard(
            title: 'Món bán (${items.length})',
            children: [
              for (final it in items.whereType<Map>())
                SalesRow(
                  '${it['ProductName'] ?? ''}',
                  fmtMoney(it['TotalAmount']),
                  hint: '${_qty(it['TotalQty'])} ${it['Unit'] ?? ''}'.trim(),
                ),
            ],
          ),
        if (orders.isNotEmpty)
          SalesCard(
            title: 'Đơn đã thanh toán (${orders.length})',
            children: [
              for (final o in orders.whereType<Map>())
                InkWell(
                  onTap: () async {
                    final changed = await Navigator.of(context)
                        .push<bool>(MaterialPageRoute(builder: (_) => OrderScreen(orderId: asNum(o['Id']).toInt())));
                    if (changed == true) _load();
                  },
                  child: SalesRow(
                    '${o['OrderCode'] ?? ''}${(o['TableName'] ?? '').toString().isNotEmpty ? ' · ${o['TableName']}' : ''}',
                    fmtMoney(o['FinalAmount']),
                    hint: [
                      fmtHM(o['PaidAt']),
                      paymentLabel(o['PaymentMethod']),
                      if (asNum(o['ManualTransfer']) == 1) 'xác nhận tay',
                      if (asNum(o['EditCount']) > 0) 'đã sửa',
                      if ((o['CustomerName'] ?? '').toString().isNotEmpty) '${o['CustomerName']}',
                    ].join(' · '),
                  ),
                ),
            ],
          ),
        if (movements.isNotEmpty)
          SalesCard(
            title: 'Chi két / phiếu chi',
            children: [
              for (final m in movements.whereType<Map>())
                InkWell(
                  onTap: m['Source'] != 'expense'
                      ? null
                      : () => Navigator.of(context).push(
                          MaterialPageRoute<void>(builder: (_) => ExpenseDetailScreen(id: asNum(m['Id']).toInt())),
                        ),
                  child: SalesRow(
                    '${m['Reason'] ?? ''}',
                    '${m['Type'] == 'out' ? '−' : '+'}${fmtMoney(m['Amount'])}',
                    hint: [
                      '${fmtHM(m['CreatedAt'])} · ${m['CreatedBy'] ?? ''}',
                      if (m['Source'] == 'expense') expenseStatusLabel(m['Status']),
                    ].join(' · '),
                    color: m['Type'] == 'out' ? Color(Brand.danger) : Color(Brand.good),
                  ),
                ),
            ],
          ),
        if ((shift['Notes'] ?? '').toString().isNotEmpty)
          SalesCard(title: 'Ghi chú', children: [Text('${shift['Notes']}')]),
        const SizedBox(height: 24),
      ],
    );
  }

  Widget _stocktake(Map<String, dynamic> s) {
    final state = '${s['state']}';
    final diffs = [for (final d in (s['diffs'] as List? ?? const [])) (d as Map).cast<String, dynamic>()];
    final review = s['review'] is Map ? (s['review'] as Map).cast<String, dynamic>() : null;
    final canOpen = AppScope.of(context).modules.contains('tasks');
    return SalesCard(
      title: 'Kiểm kê thành phẩm',
      children: [
        SalesRow(
          state == 'counting'
              ? '${_qty(s['total'])} món cần kiểm'
              : '${_qty(s['total'])} món, ${_qty(s['matched'])} khớp',
          stocktakeStateLabels[state] ?? state,
          hint: '${s['countedBy'] ?? ''}'.isEmpty ? null : '${s['countedBy']} kiểm',
          color: state == 'pending' ? const Color(Brand.danger) : null,
        ),
        for (final d in diffs)
          SalesRow(
            '${d['name']}: ${_qty(d['qty'])} → ${_qty(d['counted'])}',
            '${asNum(d['delta']) < 0 ? 'Thiếu' : 'Thừa'} ${_qty(asNum(d['delta']).abs())}',
            hint: stocktakeActionLabels[stocktakeActionOf(review, d)] ?? 'Chờ xử lý',
            color: const Color(Brand.danger),
          ),
        if ('${s['reason'] ?? ''}'.isNotEmpty) Text('Lý do lệch: ${s['reason']}'),
        if (review != null) Text('${review['by']}: ${review['note']}'),
        if (canOpen)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: () async {
                await Navigator.of(
                  context,
                ).push(MaterialPageRoute<void>(builder: (_) => TaskDetailScreen(taskId: asNum(s['taskId']).toInt())));
                _load();
              },
              child: Text(state == 'pending' ? 'Xử lý lệch' : 'Xem phiếu kiểm kê'),
            ),
          ),
      ],
    );
  }

  String _qty(dynamic v) {
    final n = asNum(v);
    return n == n.roundToDouble() ? '${n.toInt()}' : '$n';
  }
}
