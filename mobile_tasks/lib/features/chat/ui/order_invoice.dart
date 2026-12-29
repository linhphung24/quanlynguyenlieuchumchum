import 'dart:convert';
import 'dart:ui' as ui;

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';

import '../../../api.dart';
import '../../../config.dart';
import '../../sales/sales_format.dart';
import '../models.dart';
import 'widgets.dart';

/// Hóa đơn đặt hàng gửi khách trong hội thoại, kèm QR chuyển khoản của cửa hàng.
/// API: GET/POST /api/chat/threads/:id/orders/:orderId/invoice (số liệu + QR do server tính, app chỉ vẽ ảnh).
/// Mẫu hóa đơn giống web (`src/components/chat/invoiceImage.ts`), sửa mẫu thì sửa cả 2.
class OrderInvoice {
  OrderInvoice.fromJson(this._j) : qr = _qrBytes(_j['transfer']);

  final Map<String, dynamic> _j;

  /// Ảnh PNG mã QR; null = hóa đơn không có QR
  final Uint8List? qr;

  static Uint8List? _qrBytes(dynamic transfer) {
    final url = transfer is Map ? asStr(transfer['qr']) : null;
    return url == null ? null : base64Decode(url.substring(url.indexOf(',') + 1));
  }

  String _s(String k) => asStr(_j[k]) ?? '';
  Map<String, dynamic> _m(String k) => (_j[k] as Map?)?.cast<String, dynamic>() ?? const {};

  String get code => _s('code');
  String get customer => [_s('customerName'), _s('phone')].where((s) => s.isNotEmpty).join(' · ');
  bool get delivery => _j['delivery'] == true;
  String get address => _s('address');
  String get createdAt => _when(_j['createdAt']);
  String get deliveryAt => _when(_j['deliveryAt']);
  String get cakeMessage => _s('cakeMessage');
  List<Map<String, dynamic>> get items =>
      ((_j['items'] as List?) ?? const []).whereType<Map>().map((m) => m.cast<String, dynamic>()).toList();
  num get subtotal => asNum(_j['subtotal']);
  num get shippingFee => asNum(_j['shippingFee']);
  num get discount => asNum(_j['discount']);
  num get pointsDiscount => asNum(_j['pointsDiscount']);
  num get total => asNum(_j['total']);
  num get deposit => asNum(_j['deposit']);
  num get due => asNum(_j['due']);
  bool get paid => _j['paid'] == true;
  Map<String, dynamic> get shop => _m('shop');
  Map<String, dynamic> get transfer => _m('transfer');
  String? get noQrReason => asStr(_j['noQrReason']);
  String get message => _s('message');

  /// Giờ VN, không theo múi giờ của điện thoại
  static String _when(dynamic v) {
    final d = v == null ? null : DateTime.tryParse('$v')?.toUtc().add(const Duration(hours: 7));
    if (d == null) return '';
    String p(int n) => n.toString().padLeft(2, '0');
    return '${p(d.hour)}:${p(d.minute)} ${p(d.day)}/${p(d.month)}/${d.year}';
  }
}

const _logo = AssetImage('assets/icon/logo_bill.png');

/// Tờ hóa đơn rộng cố định 720 để ảnh gửi khách giống nhau trên mọi máy.
class InvoicePaper extends StatelessWidget {
  const InvoicePaper({super.key, required this.invoice});
  static const width = 720.0;
  final OrderInvoice invoice;

  static const _ink = Color(Brand.brown);
  static const _soft = Color(Brand.sub);

  @override
  Widget build(BuildContext context) {
    final i = invoice;
    return MediaQuery.withNoTextScaling(
      child: DefaultTextStyle.merge(
        style: const TextStyle(color: _ink, fontSize: 20, height: 1.4, letterSpacing: 0),
        child: Container(
          width: width,
          color: Colors.white,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _header(i),
              Padding(
                padding: const EdgeInsets.fromLTRB(44, 26, 44, 26),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _info('Khách hàng', i.customer),
                    _info('Ngày đặt', i.createdAt),
                    _info(i.delivery ? 'Giờ giao' : 'Giờ lấy', i.deliveryAt),
                    _info(
                      'Nhận hàng',
                      i.delivery ? (i.address.isEmpty ? 'Giao tận nơi' : i.address) : 'Lấy tại cửa hàng',
                    ),
                    _info('Chữ trên bánh', i.cakeMessage),
                    const SizedBox(height: 10),
                    Container(height: 2, color: _ink),
                    const SizedBox(height: 16),
                    for (final it in i.items) _item(it),
                    Container(height: 1.5, color: const Color(Brand.line)),
                    const SizedBox(height: 14),
                    ..._totals(i),
                    if (i.qr != null) _qrBox(i),
                    const SizedBox(height: 22),
                    Text(
                      [
                        [asStr(i.shop['phone']), asStr(i.shop['address'])]
                            .whereType<String>()
                            .where((s) => s.isNotEmpty)
                            .join(' · '),
                        'Đây là hóa đơn đặt hàng, không thay cho hóa đơn điện tử.',
                      ].where((s) => s.isNotEmpty).join('\n'),
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 18, color: _soft),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _header(OrderInvoice i) => Container(
    height: 148,
    color: const Color(0xFF351500),
    padding: const EdgeInsets.symmetric(horizontal: 44, vertical: 12),
    child: Row(
      children: [
        const Image(image: _logo, height: 124),
        const Spacer(),
        Column(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            const Text(
              'Hóa đơn đặt hàng',
              style: TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: Colors.white),
            ),
            Text(
              i.code,
              style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w600, color: Color(0xFFE9D3B4)),
            ),
          ],
        ),
      ],
    ),
  );

  Widget _info(String label, String value) => value.isEmpty
      ? const SizedBox.shrink()
      : Padding(
          padding: const EdgeInsets.only(bottom: 4),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(
                width: 160,
                child: Text(label, style: const TextStyle(color: _soft)),
              ),
              Expanded(
                child: Text(value, style: const TextStyle(fontWeight: FontWeight.w600)),
              ),
            ],
          ),
        );

  Widget _item(Map<String, dynamic> it) {
    final qty = asNum(it['qty']);
    final price = asNum(it['price']);
    final off = asNum(it['discount']);
    final net = qty * price - off;
    final unit = asStr(it['unit']) ?? '';
    final note = asStr(it['note']) ?? '';
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(asStr(it['name']) ?? '', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
                Text(
                  '${'$qty'.replaceFirst('.', ',')}${unit.isEmpty ? '' : ' $unit'} × ${fmtMoney(price)}'
                  '${off > 0 ? ', giảm ${fmtMoney(off)}' : ''}${note.isEmpty ? '' : '\n$note'}',
                  style: const TextStyle(fontSize: 19, color: _soft),
                ),
              ],
            ),
          ),
          const SizedBox(width: 20),
          Text(fmtMoney(net < 0 ? 0 : net), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }

  List<Widget> _totals(OrderInvoice i) {
    Widget row(String label, String value, {bool big = false}) => Padding(
      padding: EdgeInsets.only(top: big ? 6 : 0, bottom: 4),
      child: Row(
        children: [
          Expanded(
            child: Text(
              label,
              style: big ? const TextStyle(fontSize: 26, fontWeight: FontWeight.w800) : const TextStyle(color: _soft),
            ),
          ),
          Text(
            value,
            style: TextStyle(fontSize: big ? 26 : 20, fontWeight: big ? FontWeight.w800 : FontWeight.w600),
          ),
        ],
      ),
    );
    return [
      if (i.shippingFee > 0 || i.discount > 0 || i.pointsDiscount > 0) row('Tiền hàng', fmtMoney(i.subtotal)),
      if (i.shippingFee > 0) row('Phí ship', fmtMoney(i.shippingFee)),
      if (i.discount > 0) row('Giảm giá', '-${fmtMoney(i.discount)}'),
      if (i.pointsDiscount > 0) row('Đổi điểm', '-${fmtMoney(i.pointsDiscount)}'),
      row('Tổng cộng', fmtMoney(i.total), big: true),
      if (i.paid)
        row('Thanh toán', 'Đã thanh toán')
      else if (i.deposit > 0) ...[
        row('Đã trả trước', fmtMoney(i.deposit)),
        row('Còn phải trả', fmtMoney(i.due), big: true),
      ],
    ];
  }

  Widget _qrBox(OrderInvoice i) {
    final t = i.transfer;
    return Container(
      margin: const EdgeInsets.only(top: 16),
      padding: const EdgeInsets.fromLTRB(24, 16, 24, 18),
      decoration: BoxDecoration(color: const Color(Brand.bg), borderRadius: BorderRadius.circular(20)),
      child: Column(
        children: [
          Text(
            'Quét mã để chuyển ${fmtMoney(i.due)}',
            style: const TextStyle(fontSize: 23, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 12),
          Image.memory(i.qr!, width: 330, height: 330, filterQuality: FilterQuality.medium),
          const SizedBox(height: 10),
          Text(
            asStr(t['accountNumber']) ?? '',
            style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800),
          ),
          Text(
            [asStr(t['bankName']), asStr(t['accountHolder'])]
                .whereType<String>()
                .where((s) => s.isNotEmpty)
                .join(' · '),
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 19, color: _soft),
          ),
          const SizedBox(height: 4),
          Text('Nội dung: ${asStr(t['content']) ?? ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }
}

/// Xem trước rồi gửi. Trả về true khi đã gửi.
class OrderInvoiceScreen extends StatefulWidget {
  const OrderInvoiceScreen({
    super.key,
    required this.api,
    required this.threadId,
    required this.orderId,
    required this.recipient,
    this.isGroup = false,
  });
  final ApiClient api;
  final int threadId;
  final int orderId;
  final String recipient;
  final bool isGroup;

  @override
  State<OrderInvoiceScreen> createState() => _OrderInvoiceScreenState();
}

class _OrderInvoiceScreenState extends State<OrderInvoiceScreen> {
  final _paper = GlobalKey();
  final _text = TextEditingController();
  OrderInvoice? _invoice;
  String? _error;
  bool _sending = false;

  String get _url => '/api/chat/threads/${widget.threadId}/orders/${widget.orderId}/invoice';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _invoice = null;
      _error = null;
    });
    try {
      final d = await widget.api.get(_url);
      final inv = OrderInvoice.fromJson(((d as Map)['invoice'] as Map).cast<String, dynamic>());
      if (!mounted) return;
      // Ảnh phải giải mã xong trước khi chụp tờ hóa đơn, nếu không ảnh gửi đi thiếu logo / QR
      Object? imageError;
      void onError(Object e, StackTrace? _) => imageError = e;
      await Future.wait([
        precacheImage(_logo, context, onError: onError),
        if (inv.qr != null) precacheImage(MemoryImage(inv.qr!), context, onError: onError),
      ]);
      if (!mounted) return;
      if (imageError != null) throw ApiException('Không dựng được ảnh hóa đơn, bạn thử lại.');
      setState(() {
        _invoice = inv;
        _text.text = inv.message;
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    }
  }

  Future<Uint8List> _capture() async {
    await WidgetsBinding.instance.endOfFrame;
    final box = _paper.currentContext!.findRenderObject()! as RenderRepaintBoundary;
    final image = await box.toImage(pixelRatio: 1.5); // rộng 1080px như bản web
    try {
      final data = await image.toByteData(format: ui.ImageByteFormat.png);
      return data!.buffer.asUint8List();
    } finally {
      image.dispose();
    }
  }

  Future<void> _send() async {
    final inv = _invoice;
    if (inv == null || _sending) return;
    FocusScope.of(context).unfocus();
    setState(() => _sending = true);
    try {
      final png = await _capture();
      final text = _text.text.trim();
      final r = await widget.api.postForm(
        _url,
        () => FormData.fromMap({
          'image': MultipartFile.fromBytes(
            png,
            filename: 'hoa-don-${inv.code}.png',
            contentType: DioMediaType('image', 'png'),
          ),
          'text': text,
          'due': '${inv.due}',
          'total': '${inv.total}',
        }),
      );
      if (!mounted) return;
      final warning = r is Map ? asStr(r['warning']) : null;
      showSnack(context, warning ?? 'Đã gửi hóa đơn ${inv.code}', error: warning != null);
      Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      showSnack(context, errorMessage(e), error: true);
      // Đơn vừa đổi số tiền → tải lại để xem lại; lỗi khác thì giữ nguyên lời nhắn đang sửa
      if (e is ApiException && e.status == 409) await _load();
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Widget _notice(String text, {bool error = false}) => Container(
    width: double.infinity,
    margin: const EdgeInsets.only(bottom: 10),
    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
    decoration: BoxDecoration(
      color: Color(error ? Brand.dangerBg : Brand.warnBg),
      borderRadius: BorderRadius.circular(12),
    ),
    child: Text(text, style: TextStyle(fontSize: 13, color: Color(error ? Brand.danger : Brand.warn))),
  );

  @override
  Widget build(BuildContext context) {
    final inv = _invoice;
    return PopScope(
      canPop: !_sending,
      child: Scaffold(
        backgroundColor: const Color(Brand.bg),
        appBar: AppBar(
          title: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Gửi hóa đơn cho khách'),
              Text(
                'Gửi tới ${widget.recipient}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w500, color: Color(Brand.muted)),
              ),
            ],
          ),
        ),
        body: inv == null && _error == null
            ? const Center(child: CircularProgressIndicator())
            : SingleChildScrollView(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (_error != null) ...[
                      _notice(_error!, error: true),
                      OutlinedButton(onPressed: _load, child: const Text('Thử lại')),
                    ],
                    if (inv != null) ...[
                      if (widget.isGroup)
                        _notice(
                          'Đây là nhóm chat. Mọi người trong nhóm sẽ thấy tên, SĐT và địa chỉ trên hóa đơn.',
                        ),
                      if (inv.noQrReason != null) _notice(inv.noQrReason!),
                      ClipRRect(
                        borderRadius: BorderRadius.circular(14),
                        child: FittedBox(
                          fit: BoxFit.fitWidth,
                          child: RepaintBoundary(
                            key: _paper,
                            child: InvoicePaper(invoice: inv),
                          ),
                        ),
                      ),
                      const SizedBox(height: 14),
                      const Text('Tin nhắn gửi kèm', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                      const SizedBox(height: 6),
                      TextField(
                        controller: _text,
                        enabled: !_sending,
                        minLines: 3,
                        maxLines: 8,
                        inputFormatters: [LengthLimitingTextInputFormatter(2000)],
                      ),
                    ],
                  ],
                ),
              ),
        bottomNavigationBar: inv == null
            ? null
            : SafeArea(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(14, 8, 14, 10),
                  child: FilledButton(
                    onPressed: _sending ? null : _send,
                    child: Text(_sending ? 'Đang gửi' : 'Gửi hóa đơn'),
                  ),
                ),
              ),
      ),
    );
  }
}
