import 'package:flutter/material.dart';

import '../../api.dart';
import '../../config.dart';
import '../../session.dart';
import '../../ui/settings_screen.dart';
import 'close_shift_screen.dart';
import 'expense_screen.dart';
import 'review_tab.dart';
import 'sales_format.dart';
import 'shift_report_screen.dart';

/// Phân hệ Bán hàng: ca đang mở + CHỐT CA + lịch sử ca đã chốt + lập phiếu chi bán hàng (ảnh hàng hóa + biên nhận).
/// Mở ca vẫn làm ở máy POS. Chốt ca: quyền Thêm `Menu_POSShifts` (server trả `canClose`).
/// Quyền: Xem `Menu_POSShifts` (server kiểm tra).
class SalesScreen extends StatefulWidget {
  const SalesScreen({super.key});

  @override
  State<SalesScreen> createState() => _SalesScreenState();
}

class _SalesScreenState extends State<SalesScreen> {
  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context);
    // Xem ca (quyền Menu_POSShifts) và Duyệt HĐĐT (vai trò QL / KT / thủ kho) độc lập nhau
    final tabs = <(String, Widget)>[
      if (s.has(AppModule.sales)) ...[('Ca hiện tại', const _CurrentShiftTab()), ('Lịch sử ca', const _HistoryTab())],
      if (s.has(AppModule.salesReview)) ('Duyệt HĐĐT', const ReviewTab()),
    ];
    if (tabs.isEmpty) tabs.add(('Ca hiện tại', const _CurrentShiftTab()));
    return DefaultTabController(
      length: tabs.length,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Bán hàng', style: TextStyle(fontWeight: FontWeight.w700)),
          actions: [
            IconButton(
              tooltip: 'Cài đặt',
              icon: const Icon(Icons.settings_outlined),
              onPressed: () =>
                  Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const SettingsScreen())),
            ),
          ],
          bottom: tabs.length < 2
              ? null
              : TabBar(
                  indicatorColor: const Color(Brand.orange),
                  tabs: [for (final t in tabs) Tab(text: t.$1)],
                ),
        ),
        body: tabs.length < 2 ? tabs.first.$2 : TabBarView(children: [for (final t in tabs) t.$2]),
      ),
    );
  }
}

// ───────────────────────── Ca hiện tại ─────────────────────────

class _CurrentShiftTab extends StatefulWidget {
  const _CurrentShiftTab();

  @override
  State<_CurrentShiftTab> createState() => _CurrentShiftTabState();
}

class _CurrentShiftTabState extends State<_CurrentShiftTab> with AutomaticKeepAliveClientMixin {
  Map<String, dynamic>? _data;
  bool _loading = true;
  String? _error;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final api = AppScope.of(context).api;
    try {
      final d = await api.get('/api/pos/shifts');
      if (!mounted) return;
      setState(() {
        _data = (d as Map).cast<String, dynamic>();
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
    super.build(context);
    if (_loading) return const Center(child: CircularProgressIndicator());
    return RefreshIndicator(onRefresh: _load, child: _body());
  }

  Widget _body() {
    if (_error != null) return SalesMessage(icon: Icons.error_outline, text: _error!);
    final shift = _data?['activeShift'];
    if (shift is! Map) {
      final out = _data?['paidOutsideShift'];
      final outCount = out is Map ? asNum(out['count']) : 0;
      return SalesMessage(
        icon: Icons.storefront_outlined,
        text: 'Chưa mở ca bán hàng',
        hint: outCount > 0
            ? 'Hôm nay có ${outCount.toInt()} đơn thanh toán ngoài ca (${fmtMoney(out['amount'])}).'
            : 'Mở ca ở máy POS tại quầy.',
      );
    }
    final s = shift.cast<String, dynamic>();
    final pending = (_data?['pendingOrders'] as List?) ?? const [];
    final movements = (_data?['movements'] as List?) ?? const [];
    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        SalesCard(
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    '${s['ShiftCode'] ?? 'Ca'} · ${s['CashierName'] ?? ''}',
                    style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                  ),
                ),
                Text('Mở ${fmtDT(s['OpenedAt'])}', style: const TextStyle(color: Color(Brand.muted), fontSize: 12)),
              ],
            ),
            const SizedBox(height: 12),
            const Text('Doanh thu ca', style: TextStyle(color: Color(Brand.muted))),
            Text(
              fmtMoney(s['LiveTotalSales']),
              style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800, color: Color(Brand.brown)),
            ),
            Text(
              '${asNum(s['TotalOrders']).toInt()} đơn'
              '${asNum(s['CancelledOrders']) > 0 ? ' · ${asNum(s['CancelledOrders']).toInt()} huỷ' : ''}'
              '${asNum(s['LiveDiscount']) > 0 ? ' · giảm ${fmtMoney(s['LiveDiscount'])}' : ''}',
              style: const TextStyle(color: Color(Brand.muted)),
            ),
          ],
        ),
        SalesCard(
          children: [
            SalesRow('Tiền mặt', fmtMoney(s['LiveCashSales'])),
            SalesRow(
              'Chuyển khoản',
              fmtMoney(s['LiveQRSales']),
              hint: asNum(s['ManualQROrders']) > 0 ? '${asNum(s['ManualQROrders']).toInt()} đơn xác nhận tay' : null,
            ),
            if (asNum(s['LiveOtherSales']) != 0) SalesRow('Khác', fmtMoney(s['LiveOtherSales'])),
          ],
        ),
        SalesCard(
          children: [
            SalesRow('Tiền đầu ca', fmtMoney(s['OpeningCash'])),
            SalesRow('Nộp vào két', fmtMoney(s['TotalPaidIn'])),
            SalesRow('Chi ra từ két (phiếu chi)', fmtMoney(s['TotalPaidOut'])),
            const Divider(height: 16),
            SalesRow('Tiền mặt phải có', fmtMoney(s['ExpectedCash']), bold: true),
          ],
        ),
        if (pending.isNotEmpty)
          SalesCard(
            title: 'Đơn chưa thanh toán (${pending.length})',
            children: [
              for (final o in pending.whereType<Map>())
                SalesRow(
                  '${o['TableName'] ?? o['OrderCode'] ?? ''}',
                  fmtMoney(o['FinalAmount']),
                  hint: fmtHM(o['CreatedAt']),
                ),
            ],
          ),
        if (_data?['canCreateExpense'] == true)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(backgroundColor: Colors.white, minimumSize: const Size.fromHeight(48)),
              onPressed: () async {
                final done = await Navigator.of(context).push<bool>(
                  MaterialPageRoute(builder: (_) => CreateExpenseScreen(shiftCode: '${s['ShiftCode'] ?? ''}')),
                );
                if (done == true) _load();
              },
              icon: const Icon(Icons.add_a_photo_outlined),
              label: const Text('Lập phiếu chi'),
            ),
          ),
        if (movements.isNotEmpty)
          SalesCard(
            title: 'Chi két / phiếu chi',
            children: [
              for (final m in movements.whereType<Map>())
                InkWell(
                  onTap: m['Source'] != 'expense'
                      ? null
                      : () async {
                          final changed = await Navigator.of(context).push<bool>(
                            MaterialPageRoute(builder: (_) => ExpenseDetailScreen(id: asNum(m['Id']).toInt())),
                          );
                          if (changed == true) _load();
                        },
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SalesRow(
                        '${m['Reason'] ?? ''}',
                        '${m['Type'] == 'out' ? '−' : '+'}${fmtMoney(m['Amount'])}',
                        hint: '${fmtHM(m['CreatedAt'])} · ${m['CreatedBy'] ?? ''}',
                        color: m['Type'] == 'out' ? Color(Brand.danger) : Color(Brand.good),
                      ),
                      if (m['Source'] == 'expense')
                        Padding(padding: const EdgeInsets.only(bottom: 6), child: ExpenseStatusChip(m['Status'])),
                    ],
                  ),
                ),
            ],
          ),
        const SizedBox(height: 4),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(backgroundColor: Colors.white, minimumSize: const Size.fromHeight(48)),
          onPressed: () {
            final id = asNum(s['Id']).toInt();
            Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ShiftReportScreen(shiftId: id)));
          },
          icon: const Icon(Icons.receipt_long_outlined),
          label: const Text('Xem món và đơn trong ca'),
        ),
        if (_data?['canClose'] == true || (_data?['canClose'] == null && _data?['canCreateExpense'] == true)) ...[
          const SizedBox(height: 10),
          FilledButton.icon(
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
            onPressed: () async {
              await Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => CloseShiftScreen(shift: s, pendingCount: pending.length),
                ),
              );
              _load();
            },
            icon: const Icon(Icons.lock_outline),
            label: const Text('Chốt ca'),
          ),
        ],
        const SizedBox(height: 24),
      ],
    );
  }
}

// ───────────────────────── Lịch sử ca ─────────────────────────

class _HistoryTab extends StatefulWidget {
  const _HistoryTab();

  @override
  State<_HistoryTab> createState() => _HistoryTabState();
}

class _HistoryTabState extends State<_HistoryTab> with AutomaticKeepAliveClientMixin {
  late DateTimeRange _range = () {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    return DateTimeRange(start: today.subtract(const Duration(days: 6)), end: today);
  }();
  List<Map<String, dynamic>> _shifts = [];
  bool _loading = true;
  String? _error;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final api = AppScope.of(context).api;
    setState(() => _loading = true);
    try {
      final d = await api.get(
        '/api/pos/shifts',
        query: {'history': '1', 'from': ymd(_range.start), 'to': ymd(_range.end)},
      );
      if (!mounted) return;
      setState(() {
        _shifts = [for (final e in (d['shifts'] as List? ?? const [])) (e as Map).cast<String, dynamic>()];
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _pickRange() async {
    final now = DateTime.now();
    final r = await showDateRangePicker(
      context: context,
      firstDate: DateTime(2024),
      lastDate: DateTime(now.year, now.month, now.day),
      initialDateRange: _range,
      helpText: 'Chọn khoảng ngày mở ca',
    );
    if (r == null) return;
    setState(() => _range = r);
    _load();
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final total = _shifts.fold<num>(0, (a, s) => a + asNum(s['TotalSales']));
    final cash = _shifts.fold<num>(0, (a, s) => a + asNum(s['TotalCashSales']));
    final qr = _shifts.fold<num>(0, (a, s) => a + asNum(s['TotalQRSales']));
    final cashDiff = _shifts.fold<num>(0, (a, s) => a + asNum(s['CashDifference']));
    final trDiff = _shifts.fold<num>(0, (a, s) => a + asNum(s['TransferDifference']));
    final lechCount = _shifts
        .where(
          (s) =>
              asNum(s['CashDifference']) != 0 ||
              (s['TransferDifference'] != null && asNum(s['TransferDifference']) != 0),
        )
        .length;
    final unreconciled = _shifts.where((s) => s['TransferDifference'] == null).length;
    return Column(
      children: [
        Material(
          color: Colors.white,
          child: ListTile(
            leading: const Icon(Icons.date_range_outlined),
            title: Text('${fmtD(_range.start)} – ${fmtD(_range.end)}'),
            subtitle: Text('${_shifts.length} ca · ${fmtMoney(total)}'),
            trailing: const Icon(Icons.edit_calendar_outlined),
            onTap: _pickRange,
          ),
        ),
        const Divider(height: 1),
        if (!_loading && _shifts.isNotEmpty)
          Container(
            color: const Color(Brand.orangeBg),
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
            child: Column(
              children: [
                SalesRow('Tiền mặt · Chuyển khoản', '${fmtMoney(cash)} · ${fmtMoney(qr)}'),
                SalesRow(
                  'Tổng lệch két',
                  cashDiff == 0 ? 'Khớp' : fmtMoney(cashDiff),
                  color: cashDiff == 0 ? Color(Brand.good) : Color(Brand.danger),
                ),
                SalesRow(
                  'Tổng lệch chuyển khoản',
                  trDiff == 0 ? 'Khớp' : fmtMoney(trDiff),
                  hint: unreconciled > 0 ? '$unreconciled ca chưa đối soát' : null,
                  color: trDiff == 0 ? Color(Brand.good) : Color(Brand.danger),
                ),
                if (lechCount > 0)
                  SalesRow('Số ca bị lệch', '$lechCount / ${_shifts.length}', color: Color(Brand.danger)),
              ],
            ),
          ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : RefreshIndicator(
                  onRefresh: _load,
                  child: _error != null
                      ? SalesMessage(icon: Icons.error_outline, text: _error!)
                      : _shifts.isEmpty
                      ? const SalesMessage(icon: Icons.inbox_outlined, text: 'Không có ca nào đã chốt trong khoảng này')
                      : ListView.separated(
                          itemCount: _shifts.length,
                          separatorBuilder: (_, _) => const Divider(height: 1),
                          itemBuilder: (_, i) => _ShiftTile(_shifts[i]),
                        ),
                ),
        ),
      ],
    );
  }
}

class _ShiftTile extends StatelessWidget {
  const _ShiftTile(this.s);
  final Map<String, dynamic> s;

  @override
  Widget build(BuildContext context) {
    final cashDiff = s['CashDifference'] == null ? null : asNum(s['CashDifference']);
    final trDiff = s['TransferDifference'] == null ? null : asNum(s['TransferDifference']);
    final stockPending = s['StocktakeState'] == 'pending';
    final warn = (cashDiff != null && cashDiff != 0) || (trDiff != null && trDiff != 0);
    return ListTile(
      tileColor: Colors.white,
      title: Text('${s['ShiftCode'] ?? ''} · ${s['CashierName'] ?? ''}'),
      subtitle: Text(
        '${fmtDT(s['OpenedAt'])} → ${fmtHM(s['ClosedAt'])} · ${asNum(s['TotalOrders']).toInt()} đơn'
        '${warn ? '\nLệch: ${cashDiff != null && cashDiff != 0 ? 'két ${fmtMoney(cashDiff)} ' : ''}'
                  '${trDiff != null && trDiff != 0 ? 'CK ${fmtMoney(trDiff)}' : ''}' : ''}'
        '${stockPending ? '\nKiểm kê lệch ${asNum(s['StocktakeDiffs']).toInt()} món, chờ xử lý' : ''}',
        style: TextStyle(color: warn || stockPending ? Color(Brand.danger) : null),
      ),
      isThreeLine: warn || stockPending,
      trailing: Text(fmtMoney(s['TotalSales']), style: const TextStyle(fontWeight: FontWeight.w700)),
      onTap: () =>
          Navigator.of(context)
              .push(MaterialPageRoute<void>(builder: (_) => ShiftReportScreen(shiftId: asNum(s['Id']).toInt()))),
    );
  }
}

// ───────────────────────── Thành phần chung ─────────────────────────

class SalesCard extends StatelessWidget {
  const SalesCard({super.key, required this.children, this.title});
  final List<Widget> children;
  final String? title;

  @override
  Widget build(BuildContext context) => Card(
    elevation: 0,
    color: Colors.white,
    margin: const EdgeInsets.only(bottom: 10),
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
    child: Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (title != null) ...[
            Text(title!, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
            const SizedBox(height: 8),
          ],
          ...children,
        ],
      ),
    ),
  );
}

class SalesRow extends StatelessWidget {
  const SalesRow(this.label, this.value, {super.key, this.hint, this.bold = false, this.color});
  final String label;
  final String value;
  final String? hint;
  final bool bold;
  final Color? color;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: TextStyle(fontWeight: bold ? FontWeight.w700 : null)),
              if (hint != null && hint!.isNotEmpty)
                Text(hint!, style: const TextStyle(color: Color(Brand.muted), fontSize: 12)),
            ],
          ),
        ),
        Text(
          value,
          style: TextStyle(fontWeight: bold ? FontWeight.w800 : FontWeight.w600, color: color),
        ),
      ],
    ),
  );
}

class SalesMessage extends StatelessWidget {
  const SalesMessage({super.key, required this.icon, required this.text, this.hint});
  final IconData icon;
  final String text;
  final String? hint;

  @override
  Widget build(BuildContext context) => ListView(
    // ListView để kéo xuống tải lại được cả khi trống
    children: [
      const SizedBox(height: 120),
      Icon(icon, size: 48, color: Color(Brand.faint)),
      const SizedBox(height: 12),
      Text(
        text,
        textAlign: TextAlign.center,
        style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
      ),
      if (hint != null)
        Padding(
          padding: const EdgeInsets.fromLTRB(32, 6, 32, 0),
          child: Text(
            hint!,
            textAlign: TextAlign.center,
            style: const TextStyle(color: Color(Brand.muted)),
          ),
        ),
    ],
  );
}
