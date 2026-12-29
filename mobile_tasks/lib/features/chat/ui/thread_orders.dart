import 'package:flutter/material.dart';

import '../../../api.dart';
import '../../../config.dart';
import '../../../session.dart';
import '../../../ui/task_detail_screen.dart';
import '../../sales/sales_format.dart';
import '../models.dart';

/// Đơn khách đã đặt khớp SĐT của hội thoại (SĐT liên hệ / khách đã gắn) + đơn tạo từ hội thoại.
/// API: GET /api/chat/threads/:id/orders (giống mục "Đơn hàng của khách" trên web).

const orderStatusLabels = {
  'new': 'Mới',
  'confirmed': 'Đã xác nhận',
  'making': 'Đang làm',
  'delivering': 'Đang giao',
  'done': 'Hoàn thành',
  'cancelled': 'Đã huỷ',
  'paid': 'Đã thanh toán',
};

class ThreadOrder {
  ThreadOrder.fromJson(Map<String, dynamic> j)
    : source = asStr(j['Source']) ?? 'chat',
      id = asInt(j['Id']),
      code = asStr(j['OrderCode']) ?? '',
      channel = asStr(j['Channel']),
      customerName = asStr(j['CustomerName']),
      phone = asStr(j['Phone']),
      address = asStr(j['Address']),
      deliveryMethod = asStr(j['DeliveryMethod']),
      deliveryAt = parseTime(j['DeliveryAt']),
      items = ((j['Items'] as List?) ?? const []).whereType<Map>().map((m) => m.cast<String, dynamic>()).toList(),
      total = asNum(j['Total']),
      deposit = asNum(j['Deposit']),
      canInvoice = j.containsKey('Paid') && j['Source'] != 'pos' && j['Status'] != 'cancelled',
      paid = j['Paid'] == true,
      invoiceSentAt = parseTime(j['InvoiceSentAt']),
      invoiceSentBy = asStr(j['InvoiceSentBy']),
      status = asStr(j['Status']) ?? '',
      cakeMessage = asStr(j['CakeMessage']),
      note = asStr(j['Note']),
      at = parseTime(j['At']),
      matchedBy = asStr(j['MatchedBy']) ?? 'phone',
      task = j['Task'] is Map ? (j['Task'] as Map).cast<String, dynamic>() : null;

  final String source;
  final int id;
  final String code;
  final String? channel;
  final String? customerName;
  final String? phone;
  final String? address;
  final String? deliveryMethod;
  final DateTime? deliveryAt;
  final List<Map<String, dynamic>> items;
  final num total;
  final num deposit;

  /// Gửi hóa đơn được: đơn đặt chưa huỷ (hóa đơn tại quầy đã in cho khách). Server cũ không trả `Paid` → ẩn nút.
  final bool canInvoice;
  final bool paid;
  final DateTime? invoiceSentAt;
  final String? invoiceSentBy;
  final String status;
  final String? cakeMessage;
  final String? note;
  final DateTime? at;
  final String matchedBy;
  final Map<String, dynamic>? task;

  bool get isPos => source == 'pos';
  bool get isActive => !isPos && status != 'done' && status != 'cancelled';
  bool get delivery => deliveryMethod == 'delivery';
  bool get taskFinished => task?['finished'] == true;

  num get remain => paid || total < deposit ? 0 : total - deposit;

  String get channelText {
    if (isPos) return 'Tại quầy';
    if (channel == 'web') return 'Web';
    return channelLabels[channel] ?? channel ?? '';
  }

  String? get kitchenText {
    if (task == null || taskFinished || status == 'cancelled') return null;
    final step = asStr(task!['step']);
    final progress = asStr(task!['progress']);
    return 'Bếp: ${step != null ? 'chờ "$step"' : 'đang xử lý'}${progress != null ? ' · bước $progress' : ''}';
  }
}

class ThreadOrdersData {
  ThreadOrdersData(this.phones, this.orders);
  final List<String> phones;
  final List<ThreadOrder> orders;
  int get activeCount => orders.where((o) => o.isActive).length;
}

Future<ThreadOrdersData> fetchThreadOrders(ApiClient api, int threadId) async {
  final d = await api.get('/api/chat/threads/$threadId/orders') as Map;
  final phones = ((d['phones'] as List?) ?? const []).map((e) => '$e').toSet().toList();
  final orders = ((d['orders'] as List?) ?? const [])
      .whereType<Map>()
      .map((m) => ThreadOrder.fromJson(m.cast<String, dynamic>()))
      .toList();
  return ThreadOrdersData(phones, orders);
}

/// Mở danh sách đơn (bottom sheet cao gần full màn hình). Trả về đơn cần gửi hóa đơn nếu người dùng bấm gửi.
Future<ThreadOrder?> showThreadOrders(BuildContext context, Session session, int threadId, {ThreadOrdersData? initial}) {
  return showModalBottomSheet<ThreadOrder>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: const Color(Brand.bg),
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    builder: (_) => FractionallySizedBox(
      heightFactor: 0.9,
      child: ThreadOrdersSheet(session: session, threadId: threadId, initial: initial),
    ),
  );
}

class ThreadOrdersSheet extends StatefulWidget {
  const ThreadOrdersSheet({super.key, required this.session, required this.threadId, this.initial});
  final Session session;
  final int threadId;
  final ThreadOrdersData? initial;

  @override
  State<ThreadOrdersSheet> createState() => _ThreadOrdersSheetState();
}

class _ThreadOrdersSheetState extends State<ThreadOrdersSheet> {
  ThreadOrdersData? _data;
  String? _error;
  bool _loading = false;
  String? _open;

  @override
  void initState() {
    super.initState();
    _data = widget.initial;
    _pickOpen();
    _load();
  }

  void _pickOpen() {
    final active = _data?.orders.where((o) => o.isActive).firstOrNull;
    _open ??= active != null ? '${active.source}${active.id}' : null;
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final d = await fetchThreadOrders(widget.session.api, widget.threadId);
      if (!mounted) return;
      setState(() {
        _data = d;
        _error = null;
        _pickOpen();
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = _data;
    return Column(
      children: [
        const SizedBox(height: 8),
        Container(
          width: 40,
          height: 4,
          decoration: BoxDecoration(color: const Color(Brand.lineStrong), borderRadius: BorderRadius.circular(2)),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 8, 4),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Đơn hàng của khách', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                    if (d != null && d.phones.isNotEmpty)
                      Text(
                        'SĐT: ${d.phones.join(', ')}',
                        style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
                      ),
                  ],
                ),
              ),
              IconButton(
                onPressed: _loading ? null : _load,
                icon: _loading
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.refresh),
              ),
              IconButton(onPressed: () => Navigator.of(context).pop(), icon: const Icon(Icons.close)),
            ],
          ),
        ),
        Expanded(child: _body(d)),
      ],
    );
  }

  Widget _body(ThreadOrdersData? d) {
    if (d == null) {
      if (_error != null) return _message(_error!, error: true);
      return const Center(child: CircularProgressIndicator());
    }
    if (d.orders.isEmpty) {
      return _message(
        d.phones.isEmpty
            ? 'Liên hệ chưa có SĐT, thêm SĐT vào hồ sơ khách (trên web) để tìm đơn đã đặt.'
            : 'Chưa có đơn nào đặt bằng SĐT này.',
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 24),
        children: [
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(_error!, style: const TextStyle(color: Color(Brand.danger), fontSize: 12)),
            ),
          for (final o in d.orders) _card(o),
        ],
      ),
    );
  }

  Widget _message(String text, {bool error = false}) => Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Text(
        text,
        textAlign: TextAlign.center,
        style: TextStyle(color: Color(error ? Brand.danger : Brand.muted)),
      ),
    ),
  );

  Widget _statusChip(ThreadOrder o) {
    final (bg, fg) = switch (o.status) {
      'done' || 'paid' => (Brand.goodBg, Brand.good),
      'cancelled' => (Brand.dangerBg, Brand.danger),
      'making' || 'delivering' => (Brand.warnBg, Brand.warn),
      _ => (Brand.surface100, Brand.sub),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: Color(bg), borderRadius: BorderRadius.circular(8)),
      child: Text(
        orderStatusLabels[o.status] ?? o.status,
        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(fg)),
      ),
    );
  }

  Widget _card(ThreadOrder o) {
    final key = '${o.source}${o.id}';
    final open = _open == key;
    final kitchen = o.kitchenText;
    const small = TextStyle(fontSize: 12, color: Color(Brand.muted));
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: Color(open ? Brand.orange : Brand.line)),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: () => setState(() => _open = open ? null : key),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(
                            text: o.code,
                            style: const TextStyle(fontWeight: FontWeight.w800),
                          ),
                          if (o.channelText.isNotEmpty) TextSpan(text: ' · ${o.channelText}', style: small),
                        ],
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  Text(fmtMoney(o.total), style: const TextStyle(fontWeight: FontWeight.w800)),
                ],
              ),
              const SizedBox(height: 4),
              Row(
                children: [
                  Expanded(child: Text(o.deliveryAt != null ? 'Nhận ${_dt(o.deliveryAt)}' : _dt(o.at), style: small)),
                  _statusChip(o),
                ],
              ),
              if (o.isActive && o.canInvoice && o.total > 0) ...[
                const SizedBox(height: 4),
                Text(
                  o.paid
                      ? 'Đã thanh toán'
                      : o.deposit > 0
                      ? 'Đã trả ${fmtMoney(o.deposit)}, còn ${fmtMoney(o.remain)}'
                      : 'Chưa thanh toán',
                  style: TextStyle(
                    fontSize: 12,
                    color: Color(o.paid ? Brand.good : Brand.warn),
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
              if (kitchen != null) ...[
                const SizedBox(height: 4),
                Text(
                  kitchen,
                  style: const TextStyle(fontSize: 12, color: Color(Brand.warn), fontWeight: FontWeight.w600),
                ),
              ],
              if (open) ..._details(o, small),
            ],
          ),
        ),
      ),
    );
  }

  String _dt(DateTime? d) {
    if (d == null) return '';
    String p(int n) => n.toString().padLeft(2, '0');
    return '${p(d.day)}/${p(d.month)} ${p(d.hour)}:${p(d.minute)}';
  }

  List<Widget> _details(ThreadOrder o, TextStyle small) {
    Widget line(String label, String value) => Padding(
      padding: const EdgeInsets.only(top: 3),
      child: Text.rich(
        TextSpan(
          children: [
            TextSpan(text: '$label: ', style: small),
            TextSpan(text: value, style: const TextStyle(fontSize: 13)),
          ],
        ),
      ),
    );
    final canOpenTask = o.task != null && widget.session.has(AppModule.tasks);
    return [
      const Divider(height: 18),
      for (final it in o.items)
        Padding(
          padding: const EdgeInsets.only(bottom: 2),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  '${asNum(it['qty'])} ${asStr(it['unit']) ?? ''} × ${asStr(it['name']) ?? ''}'.replaceAll('  ', ' '),
                  style: const TextStyle(fontSize: 13),
                ),
              ),
              if (it['price'] != null)
                Text(fmtMoney(asNum(it['qty']) * asNum(it['price']) - asNum(it['discount'])), style: const TextStyle(fontSize: 13)),
            ],
          ),
        ),
      if (!o.isPos) ...[
        line('Người nhận', [o.customerName, o.phone].whereType<String>().where((s) => s.isNotEmpty).join(' · ')),
        line(o.delivery ? 'Giao tới' : 'Hình thức', o.delivery ? (o.address ?? '—') : 'Lấy tại cửa hàng'),
        if ((o.cakeMessage ?? '').isNotEmpty) line('Chữ trên bánh', o.cakeMessage!),
        if (o.deposit > 0) line('Đã cọc', '${fmtMoney(o.deposit)} · còn ${fmtMoney(o.remain)}'),
        if ((o.note ?? '').isNotEmpty) line('Ghi chú', o.note!),
      ],
      const SizedBox(height: 6),
      Row(
        children: [
          Expanded(
            child: Text(
              'Đặt lúc ${_dt(o.at)} · ${switch (o.matchedBy) {
                'thread' => 'Từ hội thoại',
                'customer' => 'Cùng khách',
                _ => 'Khớp SĐT',
              }}',
              style: const TextStyle(fontSize: 12, color: Color(Brand.faint)),
            ),
          ),
          if (canOpenTask)
            TextButton.icon(
              style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
              onPressed: () =>
                  Navigator.of(context)
                      .push(MaterialPageRoute<void>(builder: (_) => TaskDetailScreen(taskId: asInt(o.task!['id'])))),
              icon: const Icon(Icons.assignment_outlined, size: 16),
              label: Text('Việc ${asStr(o.task!['code']) ?? ''}'),
            ),
        ],
      ),
      if (o.canInvoice) ...[
        const SizedBox(height: 6),
        SizedBox(
          width: double.infinity,
          child: OutlinedButton(
            onPressed: () => Navigator.of(context).pop(o),
            child: Text(o.invoiceSentAt != null ? 'Gửi lại hóa đơn' : 'Gửi hóa đơn cho khách'),
          ),
        ),
        if (o.invoiceSentAt != null)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              'Đã gửi ${_dt(o.invoiceSentAt)}${o.invoiceSentBy != null ? ' · ${o.invoiceSentBy}' : ''}',
              style: small,
            ),
          ),
      ],
    ];
  }
}
