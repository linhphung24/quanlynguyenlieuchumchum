import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../api.dart';
import '../../config.dart';
import '../../models.dart';
import '../../session.dart';
import '../../ui/widgets.dart';
import '../sales/sales_format.dart';

/// Gọi ship qua Ahamove / Lalamove: sửa người nhận / địa chỉ / thu hộ → báo giá các hãng → đặt 1 hãng.
/// API: GET/POST /api/production/tasks/:id/delivery. Trả true khi đã đặt.
class CallShipScreen extends StatefulWidget {
  const CallShipScreen({super.key, required this.taskId});
  final int taskId;

  @override
  State<CallShipScreen> createState() => _CallShipScreenState();
}

class _CallShipScreenState extends State<CallShipScreen> {
  Map<String, dynamic>? _ctx;
  Map<String, dynamic>? _result;
  String? _error;
  String? _busy;
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _address = TextEditingController();
  final _coords = TextEditingController();
  final _cod = TextEditingController();
  final _note = TextEditingController();

  String get _path => '/api/production/tasks/${widget.taskId}/delivery';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    for (final c in [_name, _phone, _address, _coords, _cod, _note]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final d = (await AppScope.of(context).api.get(_path) as Map).cast<String, dynamic>();
      final def = (d['defaults'] as Map).cast<String, dynamic>();
      _name.text = '${def['name'] ?? ''}';
      _phone.text = '${def['phone'] ?? ''}';
      _address.text = '${def['address'] ?? ''}';
      _cod.text = '${def['cod'] ?? 0}';
      _note.text = '${def['note'] ?? ''}';
      if (mounted) setState(() => _ctx = d);
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    }
  }

  Map<String, dynamic> _body() => {
    'name': _name.text.trim(),
    'phone': _phone.text.trim(),
    'address': _address.text.trim(),
    'coords': _coords.text.trim(),
    'cod': int.tryParse(_cod.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0,
    'note': _note.text.trim(),
  };

  Future<void> _quote() async {
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = 'quote';
      _error = null;
      _result = null;
    });
    try {
      final d = await AppScope.of(context).api.post(_path, data: {'action': 'quote', ..._body()});
      if (mounted) setState(() => _result = (d as Map).cast<String, dynamic>());
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _book(Map<String, dynamic> q) async {
    final quote = (q['quote'] as Map).cast<String, dynamic>();
    final label = '${q['label']}';
    final who = quote['feePayer'] == 'recipient' ? 'người nhận trả tài xế' : 'trừ ví của tiệm';
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Đặt tài xế $label?'),
        content: Text('Phí khoảng ${fmtMoney(quote['fee'])} ($who).'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Thôi')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Đặt')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() {
      _busy = '${q['provider']}';
      _error = null;
    });
    try {
      await AppScope.of(context).api.post(_path, data: {'action': 'book', 'provider': q['provider'], ..._body()});
      if (!mounted) return;
      showSnack(context, 'Đã gọi $label — đang tìm tài xế');
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = _ctx;
    final providers = ((c?['providers'] as List?) ?? const []).cast<Map>();
    final bookings = ((c?['bookings'] as List?) ?? const []).cast<Map>();
    final active = bookings.where((b) => b['Active'] == true).firstOrNull;
    final pickupReady = c?['pickupReady'] == true;
    final canQuote = c != null && providers.isNotEmpty && pickupReady && active == null && _busy == null;
    final task = (c?['task'] as Map?)?.cast<String, dynamic>();

    return Scaffold(
      appBar: AppBar(title: Text(task == null ? 'Gọi ship' : 'Gọi ship · ${task['OrderCode'] ?? task['Code']}')),
      body: c == null && _error == null
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
              children: [
                if (c != null && providers.isEmpty)
                  const _Warn(
                    'Chưa bật hãng vận chuyển nào. Quản trị → Vận chuyển (gọi ship) trên web để nhập khoá Ahamove / Lalamove.',
                  ),
                if (c != null && providers.isNotEmpty && !pickupReady)
                  const _Warn(
                    'Chưa cấu hình điểm lấy hàng (địa chỉ, toạ độ, SĐT tiệm) trên web: Quản trị → Vận chuyển.',
                  ),
                if (active != null)
                  _Warn(
                    'Đang có chuyến ${active['ProviderLabel']} (${active['StatusLabel']}). Huỷ chuyến đó trước khi gọi lại.',
                  ),
                if (c != null) ...[
                  _field(_name, 'Người nhận *'),
                  _field(_phone, 'SĐT người nhận *', keyboard: TextInputType.phone),
                  _field(_address, 'Địa chỉ giao * (số nhà, đường, phường, quận, TP)', lines: 2),
                  _field(_coords, 'Toạ độ / link Google Maps (nếu địa chỉ khó tìm)'),
                  _field(_cod, 'Tài xế thu hộ tiền bánh (đ)', keyboard: TextInputType.number),
                  _field(_note, 'Ghi chú cho tài xế', lines: 2),
                  const SizedBox(height: 4),
                  FilledButton.icon(
                    onPressed: canQuote ? _quote : null,
                    icon: _busy == 'quote'
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                          )
                        : const Icon(Icons.local_shipping_outlined),
                    label: const Text('Báo giá'),
                  ),
                ],
                if (_error != null) ...[const SizedBox(height: 12), _Warn(_error!, error: true)],
                if (_result != null) ..._quotes(providers),
              ],
            ),
    );
  }

  List<Widget> _quotes(List<Map> providers) {
    final r = _result!;
    final drop = (r['drop'] as Map).cast<String, dynamic>();
    final cod = (r['cod'] as num?)?.toInt() ?? 0;
    final quotes = ((r['quotes'] as List?) ?? const []).cast<Map>();
    return [
      const SizedBox(height: 16),
      Row(
        children: [
          const Icon(Icons.place_outlined, size: 18, color: Color(Brand.orange)),
          const SizedBox(width: 6),
          Expanded(
            child: Text('${drop['label'] ?? '${drop['lat']}, ${drop['lng']}'}', style: const TextStyle(fontSize: 13)),
          ),
          TextButton(
            onPressed: () => launchUrl(Uri.parse('${drop['mapLink']}'), mode: LaunchMode.externalApplication),
            child: const Text('Bản đồ'),
          ),
        ],
      ),
      if (drop['source'] != 'manual')
        const Text(
          'Kiểm tra đúng vị trí trên bản đồ trước khi đặt',
          style: TextStyle(fontSize: 12, color: Color(Brand.muted)),
        ),
      const SizedBox(height: 8),
      for (final q in quotes) _quoteCard(q.cast<String, dynamic>(), providers, cod),
    ];
  }

  Widget _quoteCard(Map<String, dynamic> q, List<Map> providers, int cod) {
    final quote = (q['quote'] as Map?)?.cast<String, dynamic>();
    final test = providers.any((p) => p['id'] == q['provider'] && p['test'] == true);
    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: const BorderSide(color: Colors.black12),
      ),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text('${q['label']}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                if (test) ...[
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                    decoration: BoxDecoration(color: Color(Brand.warnBg), borderRadius: BorderRadius.circular(6)),
                    child: const Text('Thử nghiệm', style: TextStyle(fontSize: 11)),
                  ),
                ],
                const Spacer(),
                if (quote != null)
                  Text(fmtMoney(quote['fee']), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              ],
            ),
            if (quote == null)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text('${q['error']}', style: TextStyle(color: Color(Brand.danger))),
              )
            else ...[
              const SizedBox(height: 4),
              Text(
                [
                  if (quote['distanceKm'] != null) '${quote['distanceKm']} km',
                  if (quote['durationMin'] != null) '~${quote['durationMin']} phút',
                  quote['feePayer'] == 'recipient' ? 'người nhận trả tài xế' : 'tiệm trả',
                  if (quote['codSupported'] == true && cod > 0) 'thu hộ ${fmtMoney(cod)}',
                ].join(' · '),
                style: const TextStyle(color: Color(Brand.muted)),
              ),
              for (final w in ((quote['warnings'] as List?) ?? const []))
                Text('$w', style: TextStyle(fontSize: 12, color: Color(Brand.warn))),
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: _busy == null ? () => _book(q) : null,
                  child: _busy == q['provider']
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                        )
                      : Text('Đặt ${q['label']}'),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _field(TextEditingController c, String label, {TextInputType? keyboard, int lines = 1}) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: TextField(
      controller: c,
      keyboardType: keyboard,
      minLines: lines,
      maxLines: lines,
      onChanged: (_) {
        if (_result != null) setState(() => _result = null);
      },
      decoration: InputDecoration(labelText: label, border: const OutlineInputBorder(), isDense: true),
    ),
  );
}

class _Warn extends StatelessWidget {
  const _Warn(this.text, {this.error = false});
  final String text;
  final bool error;

  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.only(bottom: 10),
    padding: const EdgeInsets.all(10),
    decoration: BoxDecoration(
      color: error ? Color(Brand.dangerBgLight) : Color(Brand.warnBgLight),
      borderRadius: BorderRadius.circular(8),
      border: Border.all(color: error ? Color(Brand.dangerSoft) : Color(Brand.warnSoft)),
    ),
    child: Text(text, style: TextStyle(color: error ? Color(Brand.danger) : Colors.brown.shade800)),
  );
}

/// Khung trạng thái chuyến ship (chi tiết việc / thẻ Giao hàng): hãng, trạng thái, tài xế (bấm gọi), theo dõi, cập nhật, huỷ.
class ShipStatusBox extends StatefulWidget {
  const ShipStatusBox({super.key, required this.task, required this.onChanged, this.compact = false});
  final ProductionTask task;
  final VoidCallback onChanged;

  /// Thẻ trên danh sách: chỉ 1–2 dòng, không có nút
  final bool compact;

  @override
  State<ShipStatusBox> createState() => _ShipStatusBoxState();
}

class _ShipStatusBoxState extends State<ShipStatusBox> {
  bool _busy = false;

  Future<void> _act(ShipInfo s, String action) async {
    String reason = '';
    if (action == 'cancel') {
      final ctl = TextEditingController(text: 'Khách đổi giờ nhận');
      final ok = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text('Huỷ chuyến ${s.providerLabel}?'),
          content: TextField(
            controller: ctl,
            decoration: const InputDecoration(labelText: 'Lý do'),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Thôi')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Huỷ chuyến')),
          ],
        ),
      );
      reason = ctl.text.trim();
      ctl.dispose();
      if (ok != true) return;
    }
    if (!mounted) return;
    setState(() => _busy = true);
    try {
      await AppScope.of(context).api.post(
        '/api/production/tasks/${widget.task.id}/delivery',
        data: {'action': action, 'bookingId': s.id, 'reason': reason},
      );
      if (mounted && action == 'cancel') showSnack(context, 'Đã huỷ chuyến ship');
      widget.onChanged();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.task.ship;
    if (s == null) return const SizedBox.shrink();
    final color = s.status == 'completed'
        ? Color(Brand.good)
        : (s.status == 'cancelled' || s.status == 'failed')
        ? Color(Brand.danger)
        : Colors.blue.shade700;
    final driver = [
      s.driverName,
      s.driverPhone,
      s.driverPlate,
    ].whereType<String>().where((x) => x.isNotEmpty).join(' · ');
    final head = Row(
      children: [
        Icon(Icons.two_wheeler, size: 18, color: color),
        const SizedBox(width: 6),
        Expanded(
          child: Text(
            '${s.providerLabel} · ${s.statusLabel}${s.fee != null ? ' · ${fmtMoney(s.fee)}' : ''}',
            style: TextStyle(fontWeight: FontWeight.w600, color: color),
            overflow: TextOverflow.ellipsis,
          ),
        ),
      ],
    );
    if (widget.compact) {
      return Padding(
        padding: const EdgeInsets.only(top: 6),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            head,
            if (driver.isNotEmpty) Text('Tài xế: $driver', style: const TextStyle(fontSize: 13)),
          ],
        ),
      );
    }
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: s.active ? const Color(Brand.cream) : Color(Brand.surface50),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: Colors.black12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          head,
          if (driver.isNotEmpty) ...[const SizedBox(height: 4), Text('Tài xế: $driver')],
          Text(
            [
              if (s.fee != null) 'Phí ${fmtMoney(s.fee)} (${s.recipientPays ? 'người nhận trả' : 'tiệm trả'})',
              if (s.cod > 0) 'thu hộ ${fmtMoney(s.cod)}',
            ].join(' · '),
            style: const TextStyle(fontSize: 13, color: Color(Brand.muted)),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: [
              if ((s.driverPhone ?? '').isNotEmpty)
                OutlinedButton.icon(
                  onPressed: () => launchUrl(Uri(scheme: 'tel', path: s.driverPhone)),
                  icon: const Icon(Icons.call, size: 18),
                  label: const Text('Gọi tài xế'),
                ),
              if ((s.shareLink ?? '').isNotEmpty)
                OutlinedButton.icon(
                  onPressed: () => launchUrl(Uri.parse(s.shareLink!), mode: LaunchMode.externalApplication),
                  icon: const Icon(Icons.map_outlined, size: 18),
                  label: const Text('Theo dõi'),
                ),
              if (s.active && s.status != 'booking')
                OutlinedButton.icon(
                  onPressed: _busy ? null : () => _act(s, 'sync'),
                  icon: const Icon(Icons.refresh, size: 18),
                  label: const Text('Cập nhật'),
                ),
              if (s.status == 'assigning' || s.status == 'accepted')
                TextButton(
                  onPressed: _busy ? null : () => _act(s, 'cancel'),
                  style: TextButton.styleFrom(foregroundColor: Color(Brand.danger)),
                  child: const Text('Huỷ chuyến'),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Mở màn Gọi ship; trả true nếu đã đặt tài xế.
Future<bool> openCallShip(BuildContext context, ProductionTask t) async {
  final ok = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => CallShipScreen(taskId: t.id)));
  return ok == true;
}
