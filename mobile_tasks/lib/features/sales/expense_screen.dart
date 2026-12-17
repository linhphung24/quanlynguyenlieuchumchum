import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';

import '../../api.dart';
import '../../config.dart';
import '../../session.dart';
import '../../ui/task_extras.dart' show pickPhotos;
import '../../ui/widgets.dart';
import 'sales_format.dart';
import 'sales_screen.dart' show SalesCard, SalesRow;

/// Phiếu chi bán hàng (PCBH): thu ngân chi tiền mặt từ két mua hàng hóa — CHỈ lập trên app,
/// bắt buộc ảnh hàng hóa + ảnh giấy biên nhận. Tính ngay vào "Chi ra từ két" của ca đang mở,
/// sau đó kế toán duyệt (ký) trên web → ghi phiếu chi vào sổ quỹ.
/// API: POST /api/pos/expense-vouchers (multipart), GET/POST /api/pos/expense-vouchers/:id.

const _maxPhotos = 10;

String expenseStatusLabel(dynamic s) => switch ('$s') {
  'pending' => 'Chờ KT duyệt',
  'approved' => 'KT đã duyệt',
  'rejected' => 'KT từ chối',
  'cancelled' => 'Đã huỷ',
  final o => o,
};

Color expenseStatusColor(dynamic s) => switch ('$s') {
  'approved' => Color(Brand.good),
  'rejected' => Color(Brand.danger),
  'cancelled' => Color(Brand.muted),
  _ => const Color(Brand.orange),
};

class ExpenseStatusChip extends StatelessWidget {
  const ExpenseStatusChip(this.status, {super.key});
  final dynamic status;

  @override
  Widget build(BuildContext context) {
    final c = expenseStatusColor(status);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: c.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(6)),
      child: Text(
        expenseStatusLabel(status),
        style: TextStyle(color: c, fontSize: 12, fontWeight: FontWeight.w600),
      ),
    );
  }
}

// ───────────────────────── Lập phiếu chi ─────────────────────────

class CreateExpenseScreen extends StatefulWidget {
  const CreateExpenseScreen({super.key, this.shiftCode});
  final String? shiftCode;

  @override
  State<CreateExpenseScreen> createState() => _CreateExpenseScreenState();
}

class _CreateExpenseScreenState extends State<CreateExpenseScreen> {
  final _amount = TextEditingController();
  final _content = TextEditingController();
  final _payee = TextEditingController();
  final _note = TextEditingController();
  final List<XFile> _goods = [];
  final List<XFile> _receipts = [];
  bool _saving = false;
  double _progress = 0;

  @override
  void dispose() {
    _amount.dispose();
    _content.dispose();
    _payee.dispose();
    _note.dispose();
    super.dispose();
  }

  int get _amountValue => int.tryParse(_amount.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;

  Future<void> _add(List<XFile> target) async {
    final files = await pickPhotos(context, max: _maxPhotos - target.length);
    if (files.isEmpty || !mounted) return;
    setState(() => target.addAll(files.take(_maxPhotos - target.length)));
  }

  Future<void> _submit() async {
    final amount = _amountValue;
    final content = _content.text.trim();
    String? err;
    if (amount <= 0) {
      err = 'Nhập số tiền chi';
    } else if (content.isEmpty) {
      err = 'Nhập nội dung chi (mua hàng gì)';
    } else if (_goods.isEmpty) {
      err = 'Chụp ít nhất 1 ảnh hàng hóa';
    } else if (_receipts.isEmpty) {
      err = 'Chụp ít nhất 1 ảnh giấy biên nhận / hóa đơn';
    }
    if (err != null) {
      showSnack(context, err, error: true);
      return;
    }
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Lập phiếu chi?'),
        content: Text(
          'Chi ${fmtMoney(amount)} từ két${widget.shiftCode != null ? ' (ca ${widget.shiftCode})' : ''}.\n'
          'Số tiền này trừ vào tiền mặt phải có khi chốt ca và được gửi kế toán duyệt.',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Huỷ')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Lập phiếu')),
        ],
      ),
    );
    if (ok != true || !mounted) return;

    final api = AppScope.of(context).api;
    setState(() {
      _saving = true;
      _progress = 0;
    });
    try {
      await preloadFiles([..._goods, ..._receipts]);
      FormData build() => FormData.fromMap({
        'amount': '$amount',
        'content': content,
        'payee': _payee.text.trim(),
        'note': _note.text.trim(),
        'goodsPhotos': [
          for (var i = 0; i < _goods.length; i++)
            xfilePart(_goods[i], filename: 'hang_${DateTime.now().millisecondsSinceEpoch}_$i.jpg'),
        ],
        'receiptPhotos': [
          for (var i = 0; i < _receipts.length; i++)
            xfilePart(_receipts[i], filename: 'biennhan_${DateTime.now().millisecondsSinceEpoch}_$i.jpg'),
        ],
      });
      final r = await api.postForm(
        '/api/pos/expense-vouchers',
        build,
        onProgress: (sent, total) {
          if (total > 0 && mounted) setState(() => _progress = sent / total);
        },
      );
      if (!mounted) return;
      final v = r is Map ? r['voucher'] : null;
      showSnack(context, 'Đã lập phiếu chi ${v is Map ? v['Code'] ?? '' : ''} — chờ kế toán duyệt');
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Widget _photoSection(String title, String hint, List<XFile> list) => SalesCard(
    title: '$title (${list.length})',
    children: [
      Text(hint, style: const TextStyle(color: Color(Brand.muted), fontSize: 12)),
      const SizedBox(height: 8),
      Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (var i = 0; i < list.length; i++)
            Stack(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: xfileImage(list[i], width: 88, height: 88, fit: BoxFit.cover),
                ),
                Positioned(
                  right: 0,
                  top: 0,
                  child: InkWell(
                    onTap: _saving ? null : () => setState(() => list.removeAt(i)),
                    child: Container(
                      decoration: const BoxDecoration(color: Color(Brand.muted), shape: BoxShape.circle),
                      padding: const EdgeInsets.all(3),
                      child: const Icon(Icons.close, size: 16, color: Colors.white),
                    ),
                  ),
                ),
              ],
            ),
          if (list.length < _maxPhotos)
            InkWell(
              onTap: _saving ? null : () => _add(list),
              borderRadius: BorderRadius.circular(8),
              child: Container(
                width: 88,
                height: 88,
                decoration: BoxDecoration(
                  border: Border.all(color: const Color(Brand.orange)),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: const Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(Icons.add_a_photo_outlined, color: Color(Brand.orange)),
                    SizedBox(height: 4),
                    Text('Chụp', style: TextStyle(color: Color(Brand.orange), fontSize: 12)),
                  ],
                ),
              ),
            ),
        ],
      ),
    ],
  );

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('Lập phiếu chi', style: TextStyle(fontWeight: FontWeight.w700)),
    ),
    body: AbsorbPointer(
      absorbing: _saving,
      child: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          SalesCard(
            children: [
              if (widget.shiftCode != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text('Chi từ két ca ${widget.shiftCode}', style: const TextStyle(color: Color(Brand.muted))),
                ),
              TextField(
                controller: _amount,
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700),
                decoration: const InputDecoration(labelText: 'Số tiền chi (đ) *', border: OutlineInputBorder()),
                onChanged: (_) => setState(() {}),
              ),
              if (_amountValue > 0)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    fmtMoney(_amountValue),
                    style: const TextStyle(color: Color(Brand.orange), fontWeight: FontWeight.w600),
                  ),
                ),
              const SizedBox(height: 12),
              TextField(
                controller: _content,
                maxLength: 500,
                textCapitalization: TextCapitalization.sentences,
                decoration: const InputDecoration(
                  labelText: 'Nội dung chi (mua hàng gì) *',
                  hintText: 'VD: Mua 2 thùng sữa tươi, 5kg đá',
                  border: OutlineInputBorder(),
                ),
              ),
              TextField(
                controller: _payee,
                maxLength: 255,
                decoration: const InputDecoration(labelText: 'Nơi mua / người nhận tiền', border: OutlineInputBorder()),
              ),
              TextField(
                controller: _note,
                maxLines: 2,
                decoration: const InputDecoration(labelText: 'Ghi chú', border: OutlineInputBorder()),
              ),
            ],
          ),
          _photoSection('Ảnh hàng hóa *', 'Chụp rõ hàng đã mua.', _goods),
          _photoSection(
            'Ảnh giấy biên nhận / hóa đơn *',
            'Chụp giấy biên nhận, hóa đơn hoặc phiếu thu của người bán.',
            _receipts,
          ),
          const SizedBox(height: 8),
          if (_saving) ...[
            LinearProgressIndicator(value: _progress > 0 && _progress < 1 ? _progress : null),
            const SizedBox(height: 8),
          ],
          FilledButton.icon(
            style: FilledButton.styleFrom(
              backgroundColor: const Color(Brand.orange),
              minimumSize: const Size.fromHeight(52),
            ),
            onPressed: _saving ? null : _submit,
            icon: const Icon(Icons.send_outlined),
            label: Text(_saving ? 'Đang gửi...' : 'Lập phiếu & gửi kế toán'),
          ),
          const SizedBox(height: 24),
        ],
      ),
    ),
  );
}

// ───────────────────────── Chi tiết phiếu chi ─────────────────────────

class ExpenseDetailScreen extends StatefulWidget {
  const ExpenseDetailScreen({super.key, required this.id});
  final int id;

  @override
  State<ExpenseDetailScreen> createState() => _ExpenseDetailScreenState();
}

class _ExpenseDetailScreenState extends State<ExpenseDetailScreen> {
  Map<String, dynamic>? _v;
  String _me = '';
  String? _error;
  bool _busy = false;
  bool _changed = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final r = await AppScope.of(context).api.get('/api/pos/expense-vouchers/${widget.id}');
      if (!mounted) return;
      setState(() {
        _v = ((r as Map)['voucher'] as Map).cast<String, dynamic>();
        _me = '${r['user'] ?? ''}';
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    }
  }

  Future<void> _cancel() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Huỷ phiếu chi?'),
        content: const Text('Chỉ huỷ khi tiền đã được trả lại vào két. Phiếu huỷ không tính vào chi két của ca.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Không')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Color(Brand.danger)),
            onPressed: () => Navigator.pop(c, true),
            child: const Text('Huỷ phiếu'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _busy = true);
    try {
      await AppScope.of(context).api.post('/api/pos/expense-vouchers/${widget.id}', data: {'action': 'cancel'});
      _changed = true;
      if (!mounted) return;
      showSnack(context, 'Đã huỷ phiếu chi');
      await _load();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _photos(String title, dynamic list) {
    final api = AppScope.of(context).api;
    final photos = (list as List? ?? const []).whereType<Map>().toList();
    return SalesCard(
      title: '$title (${photos.length})',
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [for (final p in photos) NetPhoto(url: api.absoluteUrl('${p['url']}'), size: 96)],
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final v = _v;
    final canCancel = v != null && v['Status'] == 'pending' && v['ShiftStatus'] == 'open' && v['CreatedBy'] == _me;
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) Navigator.of(context).pop(_changed);
      },
      child: Scaffold(
        appBar: AppBar(
          title: Text(v == null ? 'Phiếu chi' : '${v['Code']}', style: const TextStyle(fontWeight: FontWeight.w700)),
        ),
        body: _error != null
            ? Center(child: Text(_error!))
            : v == null
            ? const Center(child: CircularProgressIndicator())
            : RefreshIndicator(
                onRefresh: _load,
                child: ListView(
                  padding: const EdgeInsets.all(12),
                  children: [
                    SalesCard(
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                fmtMoney(v['Amount']),
                                style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: Color(Brand.danger)),
                              ),
                            ),
                            ExpenseStatusChip(v['Status']),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Text(
                          '${v['Content'] ?? ''}',
                          style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
                        ),
                        const SizedBox(height: 8),
                        if ('${v['Payee'] ?? ''}'.isNotEmpty) SalesRow('Nơi mua / người nhận', '${v['Payee']}'),
                        SalesRow('Người lập', '${v['CreatedBy'] ?? ''}', hint: fmtDT(v['CreatedAt'])),
                        if (v['ShiftCode'] != null) SalesRow('Ca', '${v['ShiftCode']}'),
                        if ('${v['Note'] ?? ''}'.isNotEmpty) SalesRow('Ghi chú', '', hint: '${v['Note']}'),
                      ],
                    ),
                    if (v['Status'] != 'pending')
                      SalesCard(
                        title: 'Kế toán',
                        children: [
                          SalesRow(
                            expenseStatusLabel(v['Status']),
                            '${v['ReviewedBy'] ?? ''}',
                            hint: [
                              fmtDT(v['ReviewedAt']),
                              if ('${v['ReviewNote'] ?? ''}'.isNotEmpty) '${v['ReviewNote']}',
                            ].join(' · '),
                            color: expenseStatusColor(v['Status']),
                          ),
                          if (v['CashVoucherCode'] != null) SalesRow('Phiếu chi sổ quỹ', '${v['CashVoucherCode']}'),
                        ],
                      ),
                    _photos('Ảnh hàng hóa', v['GoodsPhotos']),
                    _photos('Ảnh giấy biên nhận', v['ReceiptPhotos']),
                    if (canCancel)
                      OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: Color(Brand.danger),
                          minimumSize: const Size.fromHeight(48),
                        ),
                        onPressed: _busy ? null : _cancel,
                        icon: const Icon(Icons.cancel_outlined),
                        label: const Text('Huỷ phiếu (đã trả tiền lại két)'),
                      ),
                    const SizedBox(height: 24),
                  ],
                ),
              ),
      ),
    );
  }
}
