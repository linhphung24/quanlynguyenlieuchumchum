import 'package:flutter/material.dart';

import '../../api.dart';
import '../../config.dart';
import '../../session.dart';
import '../../ui/widgets.dart' show showSnack;
import 'order_screen.dart';
import 'review_common.dart';
import 'sales_format.dart';
import 'sales_screen.dart';

/// Tab "Duyệt HĐĐT" (giống trang "Duyệt đơn bán & HĐĐT" trên web) — chỉ Quản lý / Kế toán / Thủ kho.
/// Hóa đơn bán lẻ tự xuất khi thanh toán; chỉ đơn có hóa đơn CÔNG TY / lỗi phát hành mới cần duyệt.
class ReviewTab extends StatefulWidget {
  const ReviewTab({super.key});

  @override
  State<ReviewTab> createState() => _ReviewTabState();
}

class _ReviewTabState extends State<ReviewTab> with AutomaticKeepAliveClientMixin {
  late DateTimeRange _range = () {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    return DateTimeRange(start: today.subtract(const Duration(days: 6)), end: today);
  }();
  List<Map<String, dynamic>> _rows = [];
  bool _ready = true;
  bool _loading = true;
  bool _approving = false;
  String? _error;
  String _filter = 'need'; // need | warn | published | skipped | all
  final Set<int> _selected = {};

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final api = AppScope.of(context).api;
    if (_rows.isEmpty) setState(() => _loading = true);
    try {
      final d = await api.get('/api/einvoices/review', query: {'from': ymd(_range.start), 'to': ymd(_range.end)});
      if (!mounted) return;
      final rows = [for (final e in (d['orders'] as List? ?? const [])) (e as Map).cast<String, dynamic>()];
      setState(() {
        _rows = rows;
        _ready = d['einvoiceReady'] == true;
        _error = null;
        _selected.removeWhere((id) => !rows.any((r) => _id(r) == id && needsApproval.contains(r['State'])));
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  int _id(Map<String, dynamic> r) => asNum(r['Id']).toInt();
  bool _need(Map<String, dynamic> r) => needsApproval.contains(r['State']);

  List<Map<String, dynamic>> get _shown => _rows.where((r) {
    final st = '${r['State']}';
    return switch (_filter) {
      'need' => _need(r),
      'warn' => _need(r) && reviewWarnings(r).isNotEmpty,
      'published' => st == 'published' || st == 'publishing',
      'skipped' => st == 'skipped',
      _ => true,
    };
  }).toList();

  Future<void> _pickRange() async {
    final now = DateTime.now();
    final r = await showDateRangePicker(
      context: context,
      firstDate: DateTime(2024),
      lastDate: DateTime(now.year, now.month, now.day),
      initialDateRange: _range,
      helpText: 'Chọn khoảng ngày thanh toán',
    );
    if (r == null) return;
    setState(() {
      _range = r;
      _selected.clear();
    });
    _load();
  }

  Future<void> _approveSelected() async {
    if (!_ready) {
      return showSnack(
        context,
        'Chưa bật / chưa cấu hình hóa đơn điện tử (web → Hóa đơn điện tử → Cấu hình)',
        error: true,
      );
    }
    final ids = _selected.toList();
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Duyệt & phát hành?'),
        content: Text('Phát hành hóa đơn điện tử cho ${ids.length} đơn đã chọn.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Huỷ')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Duyệt')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final api = AppScope.of(context).api;
    setState(() => _approving = true);
    try {
      final results = <dynamic>[];
      for (var i = 0; i < ids.length; i += 100) {
        final d = await api.post(
          '/api/einvoices/review',
          data: {'action': 'approve', 'orderIds': ids.sublist(i, (i + 100).clamp(0, ids.length))},
        );
        results.addAll((d['results'] as List?) ?? const []);
      }
      _selected.clear();
      await _load();
      if (mounted) await showApproveResults(context, results);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _approving = false);
    }
  }

  Future<void> _open(Map<String, dynamic> r) async {
    final changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => OrderScreen(orderId: _id(r), review: r),
      ),
    );
    if (changed == true) _load();
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final need = _rows.where(_need).toList();
    final shown = _shown;
    final selectable = shown.where(_need).toList();
    final allSelected = selectable.isNotEmpty && selectable.every((r) => _selected.contains(_id(r)));
    final counts = {
      'need': need.length,
      'warn': need.where((r) => reviewWarnings(r).isNotEmpty).length,
      'published': _rows.where((r) => r['State'] == 'published' || r['State'] == 'publishing').length,
      'skipped': _rows.where((r) => r['State'] == 'skipped').length,
      'all': _rows.length,
    };
    const labels = {
      'need': 'Chờ duyệt',
      'warn': 'Cần xem kỹ',
      'published': 'Đã xuất',
      'skipped': 'Không xuất',
      'all': 'Tất cả',
    };

    return Column(
      children: [
        Material(
          color: Colors.white,
          child: Column(
            children: [
              ListTile(
                leading: const Icon(Icons.date_range_outlined),
                title: Text('${fmtD(_range.start)} – ${fmtD(_range.end)}'),
                subtitle: Text(
                  '${need.length} đơn chờ duyệt · ${fmtMoney(need.fold<num>(0, (a, r) => a + asNum(r['FinalAmount'])))}',
                ),
                trailing: const Icon(Icons.edit_calendar_outlined),
                onTap: _pickRange,
              ),
              SizedBox(
                height: 44,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  children: [
                    for (final k in labels.keys)
                      Padding(
                        padding: const EdgeInsets.only(right: 6, bottom: 6),
                        child: ChoiceChip(
                          label: Text('${labels[k]} ${counts[k]}'),
                          selected: _filter == k,
                          onSelected: (_) => setState(() => _filter = k),
                        ),
                      ),
                  ],
                ),
              ),
              if (!_ready)
                Container(
                  width: double.infinity,
                  color: Color(Brand.warnBgLight),
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                  child: Text(
                    'Chưa bật / chưa cấu hình hóa đơn điện tử — chưa duyệt được.',
                    style: TextStyle(color: Color(Brand.warn)),
                  ),
                ),
              if (selectable.isNotEmpty)
                CheckboxListTile(
                  dense: true,
                  value: allSelected,
                  controlAffinity: ListTileControlAffinity.leading,
                  title: Text('Chọn tất cả (${selectable.length})'),
                  onChanged: (v) => setState(() {
                    if (v == true) {
                      _selected.addAll(selectable.map(_id));
                    } else {
                      _selected.removeAll(selectable.map(_id));
                    }
                  }),
                ),
            ],
          ),
        ),
        const Divider(height: 1),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : RefreshIndicator(
                  onRefresh: _load,
                  child: _error != null
                      ? SalesMessage(icon: Icons.error_outline, text: _error!)
                      : shown.isEmpty
                      ? SalesMessage(
                          icon: Icons.task_alt,
                          text: _filter == 'need' ? 'Không có đơn nào chờ duyệt' : 'Không có đơn',
                          hint: _filter == 'need' ? 'Hóa đơn bán lẻ tự xuất khi thanh toán.' : null,
                        )
                      : ListView.separated(
                          itemCount: shown.length,
                          separatorBuilder: (_, _) => const Divider(height: 1),
                          itemBuilder: (_, i) => _tile(shown[i]),
                        ),
                ),
        ),
        if (_selected.isNotEmpty)
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
              child: FilledButton.icon(
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                onPressed: _approving ? null : _approveSelected,
                icon: _approving
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.verified_outlined),
                label: Text('Duyệt & phát hành (${_selected.length})'),
              ),
            ),
          ),
      ],
    );
  }

  Widget _tile(Map<String, dynamic> r) {
    final id = _id(r);
    final need = _need(r);
    final warns = reviewWarnings(r);
    final buyer = r['Buyer'] is Map ? (r['Buyer'] as Map) : const {};
    final company = (buyer['taxCode'] ?? '').toString().isNotEmpty;
    return InkWell(
      onTap: () => _open(r),
      child: Container(
        color: _selected.contains(id) ? const Color(Brand.cream) : Colors.white,
        padding: const EdgeInsets.fromLTRB(4, 8, 12, 8),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 44,
              child: need
                  ? Checkbox(
                      value: _selected.contains(id),
                      onChanged: (v) => setState(() => v == true ? _selected.add(id) : _selected.remove(id)),
                    )
                  : null,
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          '${r['OrderCode'] ?? ''}${(r['TableName'] ?? '').toString().isNotEmpty ? ' · ${r['TableName']}' : ''}',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ),
                      Text(fmtMoney(r['FinalAmount']), style: const TextStyle(fontWeight: FontWeight.w700)),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(
                    '${fmtDT(r['PaidAt'])} · ${paymentLabel(r['PaymentMethod'])}',
                    style: const TextStyle(color: Color(Brand.muted), fontSize: 12),
                  ),
                  if ('${r['Items'] ?? ''}'.isNotEmpty)
                    Text(
                      '${r['Items']}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(color: Color(Brand.muted), fontSize: 12),
                    ),
                  if (company)
                    Text(
                      'HĐ công ty: ${buyer['legalName'] ?? ''} · MST ${buyer['taxCode']}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                    ),
                  const SizedBox(height: 4),
                  Wrap(
                    spacing: 6,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      ReviewStateChip('${r['State']}'),
                      if (r['Invoice'] is Map && (r['Invoice'] as Map)['InvNo'] != null)
                        Text('Số ${(r['Invoice'] as Map)['InvNo']}', style: const TextStyle(fontSize: 12)),
                      for (final w in warns) WarnChip(w),
                    ],
                  ),
                  if (r['State'] == 'error' && r['Invoice'] is Map && (r['Invoice'] as Map)['Error'] != null)
                    Text(
                      '${(r['Invoice'] as Map)['Error']}',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: Color(Brand.danger), fontSize: 12),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
