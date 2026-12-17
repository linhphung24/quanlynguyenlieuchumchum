import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../api.dart';
import '../../config.dart';
import '../../session.dart';
import '../../ui/product_picker.dart' show pickMenuItem;
import '../../ui/widgets.dart' show showSnack;
import 'sales_format.dart';

/// 1 dòng món khi sửa đơn. Món cũ giữ ĐƠN GIÁ CŨ, món thêm mới lấy giá Menu bán (server tự tính lại, không nhập tay giá).
class _Line {
  _Line({
    required this.menuItemId,
    required this.name,
    required this.unit,
    required this.price,
    required this.qty,
    this.pct,
    this.legacyDiscount = 0,
    this.note = '',
  });
  final int? menuItemId;
  final String name;
  final String unit;
  final num price;
  num qty;

  /// Chiết khấu % (null = không / theo số tiền cũ [legacyDiscount]).
  num? pct;

  /// Dòng cũ chiết khấu theo SỐ TIỀN (trước khi có CK %) — giữ nguyên nếu không đổi %.
  num legacyDiscount;
  String note;

  num get gross => qty * price;
  num get discount {
    final d = pct != null ? (gross * pct! / 100).round() : legacyDiscount;
    return d.clamp(0, gross < 0 ? 0 : gross);
  }

  num get subtotal => gross - discount;
}

/// Sửa đơn POS đã thanh toán (`POST /api/pos/orders/:id/edit`) — chỉ Quản lý / Kế toán / Thủ kho (server kiểm tra vai trò).
/// Đơn đã có hóa đơn điện tử → chỉ đổi hình thức thanh toán. Bắt buộc ghi lý do. [data] = kết quả GET cùng route.
class EditOrderScreen extends StatefulWidget {
  const EditOrderScreen({super.key, required this.data});
  final Map<String, dynamic> data;

  @override
  State<EditOrderScreen> createState() => _EditOrderScreenState();
}

class _EditOrderScreenState extends State<EditOrderScreen> {
  late final Map<String, dynamic> _order = (widget.data['order'] as Map).cast<String, dynamic>();
  late String _method = '${_order['PaymentMethod'] ?? 'cash'}';
  late final _cash = TextEditingController(
    text: _order['PaymentMethod'] == 'cash' ? '${asNum(_order['CashReceived']).round()}' : '',
  );
  final _reason = TextEditingController();
  late final List<_Line> _lines = [
    for (final d in ((_order['Details'] as List?) ?? const []).whereType<Map>())
      _Line(
        menuItemId: d['MenuItemId'] == null ? null : asNum(d['MenuItemId']).toInt(),
        name: '${d['ProductName'] ?? ''}',
        unit: '${d['Unit'] ?? ''}',
        price: asNum(d['Price']),
        qty: asNum(d['Quantity']) == 0 ? 1 : asNum(d['Quantity']),
        pct: d['DiscountPercent'] == null ? null : asNum(d['DiscountPercent']),
        legacyDiscount: d['DiscountPercent'] == null ? asNum(d['Discount']) : 0,
        note: '${d['Note'] ?? ''}',
      ),
  ];
  bool _itemsTouched = false;
  bool _saving = false;

  bool get _lockItems => widget.data['einvoice'] is Map;
  num get _subtotal => _lines.fold<num>(0, (a, l) => a + l.subtotal);
  num get _final {
    final v = _subtotal - asNum(_order['DiscountAmount']) + asNum(_order['VatAmount']);
    return v < 0 ? 0 : v;
  }

  void _touch(VoidCallback fn) => setState(() {
    _itemsTouched = true;
    fn();
  });

  Future<void> _addItem() async {
    final m = await pickMenuItem(context, showPrice: true);
    if (m == null) return;
    _touch(() {
      final i = _lines.indexWhere((l) => l.menuItemId == m.id);
      if (i >= 0) {
        _lines[i].qty += 1;
      } else {
        _lines.add(_Line(menuItemId: m.id, name: m.name, unit: m.unit, price: m.price, qty: 1));
      }
    });
  }

  Future<void> _pickPct(_Line l) async {
    final v = await showModalBottomSheet<num>(
      context: context,
      builder: (c) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Chiết khấu — ${l.name}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final p in [0, 5, 10, 15, 20, 30, 50, 100])
                    ChoiceChip(
                      label: Text(p == 0 ? 'Không' : '$p%'),
                      selected: (l.pct ?? 0) == p && l.legacyDiscount == 0,
                      onSelected: (_) => Navigator.pop(c, p),
                    ),
                  ActionChip(
                    label: const Text('Nhập số…'),
                    onPressed: () async {
                      final ctl = TextEditingController(text: l.pct == null ? '' : '${l.pct}');
                      final r = await showDialog<num>(
                        context: c,
                        builder: (d) => AlertDialog(
                          title: const Text('Chiết khấu %'),
                          content: TextField(
                            controller: ctl,
                            autofocus: true,
                            keyboardType: const TextInputType.numberWithOptions(decimal: true),
                            decoration: const InputDecoration(suffixText: '%'),
                          ),
                          actions: [
                            TextButton(onPressed: () => Navigator.pop(d), child: const Text('Huỷ')),
                            FilledButton(
                              onPressed: () {
                                final n = num.tryParse(ctl.text.replaceAll(',', '.'));
                                if (n != null && n >= 0 && n <= 100) Navigator.pop(d, n);
                              },
                              child: const Text('OK'),
                            ),
                          ],
                        ),
                      );
                      if (r != null && c.mounted) Navigator.pop(c, r);
                    },
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
    if (v == null) return;
    _touch(() {
      l.pct = v == 0 ? null : v;
      l.legacyDiscount = 0;
    });
  }

  Future<void> _save() async {
    if (_lines.isEmpty) return showSnack(context, 'Đơn phải còn ít nhất 1 món', error: true);
    if (_itemsTouched && _lines.any((l) => l.menuItemId == null)) {
      return showSnack(context, 'Có món không thuộc Menu bán — xoá dòng đó rồi chọn lại món', error: true);
    }
    if (_reason.text.trim().length < 3) return showSnack(context, 'Ghi lý do sửa đơn', error: true);
    final cash = num.tryParse(_cash.text);
    if (_method == 'cash' && cash != null && cash < _final) {
      return showSnack(context, 'Tiền khách đưa nhỏ hơn tổng đơn', error: true);
    }
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Lưu thay đổi?'),
        content: Text(
          'Tổng đơn: ${fmtMoney(_order['FinalAmount'])} → ${fmtMoney(_final)}\n'
          'Thanh toán: ${paymentLabel(_order['PaymentMethod'])} → ${paymentLabel(_method)}',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Huỷ')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Lưu')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _saving = true);
    try {
      final d = await AppScope.of(context).api.post(
        '/api/pos/orders/${_order['Id']}/edit',
        data: {
          'reason': _reason.text.trim(),
          'paymentMethod': _method,
          'cashReceived': _method == 'cash' ? cash : null,
          if (_itemsTouched)
            'items': [
              for (final l in _lines)
                {
                  'menuItemId': l.menuItemId,
                  'productName': l.name,
                  'quantity': l.qty,
                  // dòng cũ CK tiền mà không đổi % → quy ra % gần đúng để giữ số tiền (giống web)
                  'discountPercent':
                      l.pct ?? (l.legacyDiscount > 0 && l.gross > 0 ? l.legacyDiscount / l.gross * 100 : null),
                  'note': l.note.isEmpty ? null : l.note,
                },
            ],
        },
      );
      if (!mounted) return;
      final warnings = (d is Map ? d['warnings'] as List? : null) ?? const [];
      showSnack(context, warnings.isEmpty ? 'Đã sửa đơn' : 'Đã sửa đơn — ${warnings.join('; ')}');
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  void dispose() {
    _cash.dispose();
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final inv = widget.data['einvoice'];
    final cash = num.tryParse(_cash.text);
    return Scaffold(
      appBar: AppBar(title: Text('Sửa đơn ${_order['OrderCode'] ?? ''}')),
      body: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          if (_lockItems)
            Container(
              padding: const EdgeInsets.all(10),
              margin: const EdgeInsets.only(bottom: 10),
              decoration: BoxDecoration(color: Color(Brand.warnBgLight), borderRadius: BorderRadius.circular(8)),
              child: Text(
                'Đơn đã có hóa đơn điện tử${inv['InvNo'] != null ? ' số ${inv['InvNo']}' : ''} — chỉ đổi được hình thức thanh toán. '
                'Đổi món / số tiền cần lập hóa đơn thay thế trên web.',
                style: TextStyle(color: Color(Brand.warn)),
              ),
            ),
          const Text('Hình thức thanh toán', style: TextStyle(fontWeight: FontWeight.w700)),
          const SizedBox(height: 6),
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'cash', label: Text('Tiền mặt')),
              ButtonSegment(value: 'qr_transfer', label: Text('Chuyển khoản')),
              ButtonSegment(value: 'card', label: Text('Thẻ')),
            ],
            selected: {_method},
            onSelectionChanged: (v) => setState(() => _method = v.first),
          ),
          if (_method == 'cash') ...[
            const SizedBox(height: 10),
            TextField(
              controller: _cash,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: InputDecoration(
                labelText: 'Khách đưa',
                suffixText: 'đ',
                border: const OutlineInputBorder(),
                helperText: cash == null ? null : 'Thối lại ${fmtMoney((cash - _final) < 0 ? 0 : cash - _final)}',
              ),
              onChanged: (_) => setState(() {}),
            ),
          ],
          const SizedBox(height: 16),
          Row(
            children: [
              const Expanded(
                child: Text('Món', style: TextStyle(fontWeight: FontWeight.w700)),
              ),
              if (!_lockItems)
                TextButton.icon(onPressed: _addItem, icon: const Icon(Icons.add), label: const Text('Thêm món')),
            ],
          ),
          for (final l in _lines) _lineTile(l),
          const Divider(height: 20),
          if (asNum(_order['DiscountAmount']) > 0)
            _total('Giảm giá đơn (giữ nguyên)', '−${fmtMoney(_order['DiscountAmount'])}'),
          if (asNum(_order['VatAmount']) > 0) _total('VAT', fmtMoney(_order['VatAmount'])),
          _total('Tổng mới', fmtMoney(_final), bold: true),
          if ((_final - asNum(_order['FinalAmount'])).abs() >= 1)
            _total('Chênh lệch', fmtMoney(_final - asNum(_order['FinalAmount'])), color: Color(Brand.danger)),
          const SizedBox(height: 16),
          TextField(
            controller: _reason,
            maxLines: 3,
            minLines: 2,
            decoration: const InputDecoration(labelText: 'Lý do sửa đơn (bắt buộc)', border: OutlineInputBorder()),
          ),
          const SizedBox(height: 80),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
          child: FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
            onPressed: _saving ? null : _save,
            child: _saving
                ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                : const Text('Lưu thay đổi'),
          ),
        ),
      ),
    );
  }

  Widget _total(String label, String value, {bool bold = false, Color? color}) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 2),
    child: Row(
      children: [
        Expanded(
          child: Text(label, style: TextStyle(fontWeight: bold ? FontWeight.w700 : null)),
        ),
        Text(
          value,
          style: TextStyle(
            fontWeight: bold ? FontWeight.w800 : FontWeight.w600,
            fontSize: bold ? 17 : null,
            color: color,
          ),
        ),
      ],
    ),
  );

  Widget _lineTile(_Line l) {
    final locked = _lockItems;
    final pctLabel = l.pct != null
        ? 'CK ${l.pct == l.pct!.roundToDouble() ? l.pct!.toInt() : l.pct}%'
        : (l.legacyDiscount > 0 ? 'CK ${fmtMoney(l.legacyDiscount)}' : 'CK %');
    return Card(
      elevation: 0,
      color: Colors.white,
      margin: const EdgeInsets.only(bottom: 8),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
        side: BorderSide(color: Color(Brand.line)),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(l.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                      Text(
                        '${fmtMoney(l.price)}${l.unit.isEmpty ? '' : ' / ${l.unit}'}'
                        '${l.menuItemId == null ? ' · không thuộc Menu bán' : ''}',
                        style: TextStyle(
                          fontSize: 12,
                          color: l.menuItemId == null ? Color(Brand.danger) : Color(Brand.muted),
                        ),
                      ),
                    ],
                  ),
                ),
                Text(fmtMoney(l.subtotal), style: const TextStyle(fontWeight: FontWeight.w700)),
                if (!locked)
                  IconButton(
                    tooltip: 'Xoá món',
                    icon: Icon(Icons.delete_outline, color: Color(Brand.dangerMid)),
                    onPressed: () => _touch(() => _lines.remove(l)),
                  ),
              ],
            ),
            Row(
              children: [
                IconButton.outlined(
                  onPressed: locked || l.qty <= 1 ? null : () => _touch(() => l.qty -= 1),
                  icon: const Icon(Icons.remove),
                ),
                SizedBox(
                  width: 44,
                  child: Text(
                    l.qty == l.qty.roundToDouble() ? '${l.qty.toInt()}' : '${l.qty}',
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                  ),
                ),
                IconButton.outlined(
                  onPressed: locked ? null : () => _touch(() => l.qty += 1),
                  icon: const Icon(Icons.add),
                ),
                const Spacer(),
                OutlinedButton(
                  onPressed: locked ? null : () => _pickPct(l),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: l.pct != null || l.legacyDiscount > 0 ? const Color(Brand.orange) : null,
                  ),
                  child: Text(pctLabel),
                ),
                const SizedBox(width: 8),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
