import 'dart:convert';
import 'dart:io';

import 'package:chumchum_bep/api.dart';
import 'package:chumchum_bep/features/chat/ui/order_invoice.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

/// Ảnh 1x1 thay cho QR: chỉ kiểm luồng xem trước → chụp ảnh → gửi.
const _png1 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

Map<String, dynamic> _invoice({num due = 331000, bool paid = false}) => {
  'orderId': 14,
  'code': 'DHO-991231-002',
  'customerName': 'Nguyễn Thị Quỳnh',
  'phone': '0999 888 777',
  'address': 'Số 12 ngõ 34 phố Trần Duy Hưng, phường Yên Hòa, Hà Nội',
  'delivery': true,
  'deliveryAt': '2026-12-30T05:33:03.829Z',
  'createdAt': '2026-12-29T05:33:03.829Z',
  'cakeMessage': 'Chúc mừng sinh nhật Mẹ yêu',
  'items': [
    {'name': 'Gato kem phomai dâu tây cỡ 20cm phủ sốt việt quất tươi', 'qty': 1, 'unit': '', 'price': 450000, 'discount': 45000, 'note': 'Ít ngọt'},
    {'name': 'Bánh su kem', 'qty': 12, 'unit': 'cái', 'price': 8000, 'discount': 0, 'note': ''},
  ],
  'subtotal': 501000,
  'shippingFee': 30000,
  'discount': 0,
  'pointsDiscount': 0,
  'total': 531000,
  'deposit': 531000 - due,
  'due': due,
  'paid': paid,
  'shop': {'name': 'CHUM CHUM', 'address': 'Xã Nam Phù, Hà Nội', 'phone': '0983112676'},
  'transfer': paid
      ? null
      : {
          'qr': 'data:image/png;base64,${Platform.environment['QR_B64'] ?? _png1}',
          'content': 'DHO991231002',
          'bankName': 'MBBank',
          'accountNumber': '0988123456',
          'accountHolder': 'TIEM BANH CHUM CHUM',
        },
  'noQrReason': paid ? 'Khách đã trả đủ nên hóa đơn không kèm QR.' : null,
  'message': 'Chum Chum gửi bạn hóa đơn',
};

class _FakeServer implements HttpClientAdapter {
  num due = 331000;
  bool paid = false;
  bool conflictOnce = false;
  FormData? sent;
  int gets = 0;

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<Uint8List>? body, Future<void>? cancel) async {
    Object data;
    var status = 200;
    if (o.method == 'GET') {
      gets++;
      data = {'invoice': _invoice(due: due, paid: paid)};
    } else {
      sent = o.data as FormData;
      if (conflictOnce) {
        conflictOnce = false;
        status = 409;
        data = {'error': 'Đơn vừa thay đổi số tiền.'};
      } else {
        data = {'success': true};
      }
    }
    return ResponseBody.fromString(jsonEncode(data), status, headers: {
      'content-type': ['application/json'],
    });
  }
}

void main() {
  late _FakeServer server;
  bool? result;

  setUpAll(() async {
    // Font thật để chữ có bề rộng đúng (mặc định của flutter test là ô vuông)
    final dir = Platform.environment['FLUTTER_ROOT'];
    if (dir == null) return;
    final loader = FontLoader('Roboto');
    for (final w in ['Regular', 'Medium', 'Bold', 'Black']) {
      final f = File('$dir/bin/cache/artifacts/material_fonts/Roboto-$w.ttf');
      if (f.existsSync()) loader.addFont(Future.value(ByteData.sublistView(f.readAsBytesSync())));
    }
    await loader.load();
  });

  Future<void> settle(WidgetTester t) async {
    for (var i = 0; i < 12; i++) {
      await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 40)));
      await t.pump(const Duration(milliseconds: 100));
    }
  }

  Future<void> open(WidgetTester t, {bool isGroup = false}) async {
    t.view.physicalSize = const Size(360, 640);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    result = null;
    final api = ApiClient(AuthStore()..baseUrl = 'http://localhost')..dio.httpClientAdapter = server;
    await t.pumpWidget(
      MaterialApp(
        theme: ThemeData(fontFamily: 'Roboto'),
        home: Builder(
          builder: (c) => TextButton(
            onPressed: () async => result = await Navigator.of(c).push<bool>(
              MaterialPageRoute(
                builder: (_) =>
                    OrderInvoiceScreen(api: api, threadId: 611, orderId: 14, recipient: 'Quỳnh', isGroup: isGroup),
              ),
            ),
            child: const Text('mở'),
          ),
        ),
      ),
    );
    await t.tap(find.text('mở'));
    await settle(t);
  }

  setUp(() => server = _FakeServer());

  testWidgets('xem trước rồi gửi ảnh rộng 1080 kèm số tiền đã xem', (t) async {
    await open(t, isGroup: true);
    expect(find.text('Quét mã để chuyển 331.000đ'), findsOneWidget);
    expect(find.text('12:33 30/12/2026'), findsOneWidget); // giờ VN
    expect(find.textContaining('nhóm chat'), findsOneWidget);

    await t.tap(find.text('Gửi hóa đơn'));
    await settle(t);
    expect(result, isTrue);
    final f = Map.fromEntries(server.sent!.fields);
    expect((f['due'], f['total'], f['text']), ('331000', '531000', 'Chum Chum gửi bạn hóa đơn'));
    final file = server.sent!.files.single.value;
    expect('${file.contentType}', 'image/png');
    final bytes = Uint8List.fromList([await for (final c in file.clone().finalize()) ...c]);
    final size = ByteData.sublistView(bytes, 16, 24);
    expect(size.getUint32(0), 1080);
    expect(size.getUint32(4), greaterThan(1500)); // đủ cả tờ, không chỉ phần đang thấy trên màn hình
    final out = Platform.environment['INVOICE_OUT'];
    if (out != null) File(out).writeAsBytesSync(bytes);
  });

  testWidgets('đơn vừa đổi số tiền: không đóng, tải lại hóa đơn mới', (t) async {
    await open(t);
    server
      ..conflictOnce = true
      ..due = 100000;
    await t.tap(find.text('Gửi hóa đơn'));
    await settle(t);
    expect(result, isNull);
    expect(server.gets, 2);
    expect(find.text('Quét mã để chuyển 100.000đ'), findsOneWidget);
  });

  testWidgets('đơn đã trả đủ: không có QR', (t) async {
    server
      ..due = 0
      ..paid = true;
    await open(t);
    expect(find.textContaining('Quét mã'), findsNothing);
    expect(find.text('Đã thanh toán'), findsOneWidget);
    expect(find.textContaining('không kèm QR'), findsOneWidget);
  });
}
