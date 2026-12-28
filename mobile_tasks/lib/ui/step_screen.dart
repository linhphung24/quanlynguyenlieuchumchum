import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../api.dart';
import '../config.dart';
import '../models.dart';
import '../session.dart';
import 'unit_labels.dart';
import 'widgets.dart';

/// Tối đa ảnh mỗi bước thường; bước "chụp từng chiếc" cho tới số bánh (server tối đa 40 — MAX_STEP_PHOTOS).
const kMaxPhotos = 10;

class StepResult {
  StepResult(
    this.task,
    this.notifyError,
    this.stockWarnings, {
    this.splitCode,
    this.splitUnits = 0,
    this.units = const [],
    this.unitPhotos = false,
  });
  final ProductionTask task;
  final String? notifyError;
  final List<String> stockWarnings;

  /// Bàn giao một phần: mã việc mới chứa số bánh còn lại
  final String? splitCode;
  final int splitUnits;

  /// Bước chụp từng chiếc: ảnh + mã tem của các chiếc (để mở màn dán tem)
  final List<TaskUnit> units;
  final bool unitPhotos;
}

/// Xác nhận xong 1 bước quy trình (vd "Gato đã xong"): chụp ảnh nếu bước bắt buộc, ghi chú,
/// báo trước việc gửi ảnh cho khách / tăng giảm kho thành phẩm.
/// Ảnh thu nhỏ ~1600px trên máy trước khi tải lên (nhanh trên 4G, Zalo OA nhận ảnh ≤ 1MB trực tiếp).
class StepScreen extends StatefulWidget {
  const StepScreen({super.key, required this.task, required this.step});
  final ProductionTask task;
  final WorkflowStep step;

  @override
  State<StepScreen> createState() => _StepScreenState();
}

class _StepScreenState extends State<StepScreen> {
  final _picker = ImagePicker();
  final List<XFile> _photos = [];
  final _note = TextEditingController();
  bool _sending = false;
  double _progress = 0;

  /// Gọi nguyên liệu — bước xác nhận: số THỰC NHẬN từng dòng (mặc định = số gọi)
  late final List<TextEditingController> _recv = widget.task.items
      .map((i) => TextEditingController(text: _num(i.receivedQty ?? i.qty)))
      .toList();

  /// Kiểm kê cuối ca: số ĐẾM THỰC TẾ từng món ('' = chưa kiểm)
  late final List<TextEditingController> _cnt = widget.task.items
      .map((i) => TextEditingController(text: i.countedQty == null ? '' : _num(i.countedQty!)))
      .toList();
  num? _countAt(int i) => _cnt[i].text.trim().isEmpty ? null : _parse(_cnt[i].text);
  int get _countLeft => _step.countStock ? _cnt.where((c) => c.text.trim().isEmpty).length : 0;
  int get _countDiff {
    if (!_step.countStock) return 0;
    var n = 0;
    for (var i = 0; i < _cnt.length; i++) {
      final q = _countAt(i);
      if (q != null && q != widget.task.items[i].qty) n++;
    }
    return n;
  }

  /// Nhận hàng chuyển: số dòng có số nhận khác số gửi
  int get _recvDiff {
    if (!_step.receiveQty) return 0;
    var n = 0;
    for (var i = 0; i < _recv.length; i++) {
      final q = _parse(_recv[i].text);
      if (q != null && q != widget.task.items[i].qty) n++;
    }
    return n;
  }

  static String _num(num v) => v == v.roundToDouble() ? v.toInt().toString() : v.toString();
  num? _parse(String s) => num.tryParse(s.trim().replaceAll(',', '.'));

  WorkflowStep get _step => widget.step;
  int get _max => _step.minPhotos > kMaxPhotos ? (_step.minPhotos > 40 ? 40 : _step.minPhotos) : kMaxPhotos;
  bool get _notify => _step.notifyCustomer && (widget.task.isOrder || widget.task.isWholesale);

  /// Checklist của việc — tích ngay trong màn này (mục bắt buộc của bước lấy từ quy trình)
  late List<ChecklistItem> _cl = widget.task.checklist;
  String? _ticking;
  List<ChecklistItem> get _stepItems =>
      _step.requireChecklist ? _cl : _cl.where((c) => c.stepKey == _step.key).toList();
  int get _checklistLeft => _stepItems.where((c) => !c.done).length;

  Future<void> _tick(ChecklistItem c, bool done) async {
    setState(() => _ticking = c.id);
    try {
      final d = await AppScope.of(context).api.patch(
        '/api/production/tasks/${widget.task.id}',
        data: {'action': 'checklist', 'op': 'toggle', 'itemId': c.id, 'done': done},
      );
      if (mounted) setState(() => _cl = ProductionTask((d['task'] as Map).cast<String, dynamic>()).checklist);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _ticking = null);
    }
  }

  /// Chụp từng chiếc mà chưa xong đủ bánh (vd đặt 10, mới xong 7): bàn giao trước số đã chụp,
  /// phần còn lại server tách thành việc mới ở đúng bước này. Bánh đặt theo đơn không tách được.
  bool get _canPartial => _step.photoPerUnit && !widget.task.isOrder && widget.task.j['ChatOrderId'] == null;
  bool get _partial => _canPartial && _photos.isNotEmpty && _photos.length < _step.minPhotos;

  @override
  void initState() {
    super.initState();
    _recoverLost();
    // Bước bắt buộc ảnh → mở camera luôn cho nhanh
    if (_step.requirePhoto) WidgetsBinding.instance.addPostFrameCallback((_) => _camera());
  }

  @override
  void dispose() {
    _note.dispose();
    for (final c in _cnt) {
      c.dispose();
    }
    for (final c in _recv) {
      c.dispose();
    }
    super.dispose();
  }

  /// Android có thể tắt app khi mở camera (máy yếu) → lấy lại ảnh vừa chụp.
  Future<void> _recoverLost() async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return;
    try {
      final r = await _picker.retrieveLostData();
      if (!r.isEmpty && r.files != null && mounted) setState(() => _photos.addAll(r.files!));
    } catch (_) {}
  }

  Future<void> _camera() async {
    if (_photos.length >= _max) return;
    try {
      final f = await _picker.pickImage(source: ImageSource.camera, maxWidth: 1600, maxHeight: 1600, imageQuality: 85);
      if (f != null && mounted) {
        setState(() => _photos.add(f));
        // Chụp từng chiếc: mở camera tiếp cho chiếc sau tới khi đủ (bấm huỷ ở camera để dừng)
        if (_step.photoPerUnit && _photos.length < _step.minPhotos) {
          showSnack(
            context,
            'Đã chụp chiếc ${_photos.length}/${_step.minPhotos}, chụp chiếc tiếp theo'
            '${_canPartial ? ' (chưa đủ bánh: bấm huỷ ở camera rồi "Bàn giao trước")' : ''}',
          );
          await _camera();
        }
      }
    } catch (e) {
      if (mounted) showSnack(context, 'Không mở được camera: $e', error: true);
    }
  }

  Future<void> _gallery() async {
    final room = _max - _photos.length;
    if (room <= 0) return;
    try {
      final list = await _picker.pickMultiImage(maxWidth: 1600, maxHeight: 1600, imageQuality: 85, limit: room);
      if (list.isNotEmpty && mounted) setState(() => _photos.addAll(list.take(room)));
    } catch (e) {
      if (mounted) showSnack(context, 'Không mở được thư viện ảnh: $e', error: true);
    }
  }

  String _fileName(XFile f, int i) {
    final n = f.name;
    return n.contains('.') ? n : 'anh_${i + 1}.jpg';
  }

  Future<void> _submit() async {
    final partial = _partial;
    if (_photos.length < _step.minPhotos && !partial) {
      showSnack(context, 'Bước "${_step.label}" cần ít nhất ${_step.minPhotos} ảnh', error: true);
      return;
    }
    if (partial) {
      final rest = _step.minPhotos - _photos.length;
      final ok = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text('Bàn giao trước ${_photos.length}/${_step.minPhotos} chiếc?'),
          content: Text(
            '$rest chiếc còn lại sẽ tách thành 1 việc mới ở bước "${_step.label}" để làm tiếp, '
            'chụp và bàn giao sau.',
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Chụp tiếp')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Bàn giao trước')),
          ],
        ),
      );
      if (ok != true) return;
    }
    if (!mounted) return;
    if (_checklistLeft > 0) {
      showSnack(context, 'Còn $_checklistLeft mục checklist chưa tích', error: true);
      return;
    }
    final t = widget.task;
    // Kiểm kê cuối ca: đủ số thực tế từng món, lệch thì bắt buộc ghi lý do → pop-up xác nhận
    List<num>? counted;
    if (_step.countStock) {
      if (_countLeft > 0) {
        showSnack(context, 'Còn $_countLeft món chưa kiểm, tick "Khớp" hoặc nhập số thực tế', error: true);
        return;
      }
      final vals = <num>[];
      for (var i = 0; i < t.items.length; i++) {
        final q = _countAt(i);
        if (q == null || q < 0) {
          showSnack(context, 'Số thực tế của "${t.items[i].name}" không hợp lệ', error: true);
          return;
        }
        vals.add(q);
      }
      final diffs = [
        for (var i = 0; i < t.items.length; i++)
          if (vals[i] != t.items[i].qty) i,
      ];
      if (diffs.isNotEmpty && _note.text.trim().isEmpty) {
        showSnack(context, 'Có ${diffs.length} món lệch số, ghi lý do lệch ở ô Ghi chú', error: true);
        return;
      }
      final ok = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: const Text('Hoàn thành kiểm kê?'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  diffs.isEmpty ? 'Tất cả ${t.items.length} món khớp với dữ liệu.' : '${diffs.length} món LỆCH:',
                  style: TextStyle(
                    fontWeight: FontWeight.w600,
                    color: diffs.isEmpty ? Color(Brand.good) : Color(Brand.danger),
                  ),
                ),
                for (final i in diffs)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 3),
                    child: Row(
                      children: [
                        Expanded(child: Text(t.items[i].name)),
                        Text(
                          '${_num(t.items[i].qty)} → ${_num(vals[i])}',
                          style: TextStyle(fontWeight: FontWeight.w700, color: Color(Brand.danger)),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Kiểm lại')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Hoàn thành')),
          ],
        ),
      );
      if (ok != true) return;
      counted = vals;
    }
    if (!mounted) return;
    // Gọi nguyên liệu: pop-up xác nhận đúng số lượng nguyên liệu đã nhận → hết quy trình, tự lập phiếu xuất kho
    List<num>? received;
    if (_step.confirmQty) {
      final items = t.items;
      final vals = <num>[];
      for (var i = 0; i < items.length; i++) {
        final q = _parse(_recv[i].text);
        if (q == null || q < 0) {
          showSnack(context, 'Số lượng nhận của "${items[i].name}" không hợp lệ', error: true);
          return;
        }
        vals.add(q);
      }
      final transfer = _step.receiveQty;
      final mismatch = List.generate(items.length, (i) => vals[i] != items[i].qty).any((x) => x);
      if (!transfer && !vals.any((q) => q > 0)) {
        showSnack(context, 'Chưa nhận nguyên liệu nào', error: true);
        return;
      }
      // Chuyển hàng: nhận khác số gửi = báo cáo lệch gửi quản lý → bắt buộc lý do
      if (transfer && mismatch && _note.text.trim().isEmpty) {
        showSnack(context, 'Số nhận khác số gửi, ghi lý do lệch ở ô ghi chú (báo cáo gửi quản lý)', error: true);
        return;
      }
      final ok = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text(
            transfer
                ? (mismatch ? 'Báo cáo lệch & nhận hàng?' : 'Xác nhận nhận đủ hàng?')
                : 'Xác nhận đã nhận đúng số lượng?',
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (var i = 0; i < items.length; i++)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 3),
                    child: Row(
                      children: [
                        Expanded(child: Text(items[i].name)),
                        Text(
                          '${_num(vals[i])} ${items[i].unit ?? ''}',
                          style: TextStyle(
                            fontWeight: FontWeight.w700,
                            color: vals[i] != items[i].qty ? Color(Brand.warn) : Color(Brand.brown),
                          ),
                        ),
                      ],
                    ),
                  ),
                if (List.generate(items.length, (i) => vals[i] != items[i].qty).any((x) => x))
                  const Padding(
                    padding: EdgeInsets.only(top: 6),
                    child: Text(
                      'Số màu cam: khác số đã gửi / gọi',
                      style: TextStyle(fontSize: 12, color: Color(Brand.muted)),
                    ),
                  ),
                const SizedBox(height: 10),
                Text(
                  transfer
                      ? (mismatch
                            ? 'Kho cửa hàng được cộng đúng số thực nhận. Phiếu được đánh dấu LỆCH và báo quản lý xử lý.'
                            : 'Kho cửa hàng được cộng đúng số đã nhận.')
                      : 'Bấm Xác nhận là hoàn tất, hệ thống tự lập phiếu xuất kho nguyên liệu, chờ kế toán duyệt.',
                  style: const TextStyle(fontSize: 13, color: Color(Brand.muted)),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Kiểm lại')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Xác nhận')),
          ],
        ),
      );
      if (ok != true) return;
      received = vals;
    }
    if (!mounted) return;
    if (_notify && _photos.isNotEmpty) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: const Text('Gửi ảnh cho khách?'),
          content: Text(
            '${_photos.length} ảnh sẽ được gửi NGAY cho khách ${t.customerName ?? ''} qua tin nhắn '
            '(hội thoại chat của đơn, không có thì Zalo theo SĐT ${t.phone ?? ''}) để khách xem và phản hồi.',
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Xem lại')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Xác nhận & gửi')),
          ],
        ),
      );
      if (ok != true) return;
    }
    if (!mounted) return;
    setState(() {
      _sending = true;
      _progress = 0;
    });
    final api = AppScope.of(context).api;
    final photos = List<XFile>.from(_photos);
    final note = _note.text.trim();
    try {
      await preloadFiles(photos);
      FormData build() => FormData.fromMap({
        'stepKey': _step.key,
        if (note.isNotEmpty) 'note': note,
        if (partial) 'partial': '1',
        if (received != null) 'receivedQty': jsonEncode(received),
        if (counted != null) 'countedQty': jsonEncode(counted),
        'photos': [for (var i = 0; i < photos.length; i++) xfilePart(photos[i], filename: _fileName(photos[i], i))],
      });
      final d = await api.postForm(
        '/api/production/tasks/${t.id}/advance',
        build,
        onProgress: (sent, total) {
          if (total > 0 && mounted) setState(() => _progress = sent / total);
        },
      );
      if (!mounted) return;
      final split = d['split'] is Map ? (d['split'] as Map) : null;
      if (split != null) {
        showSnack(
          context,
          'Đã bàn giao ${photos.length} chiếc, ${split['units']} chiếc còn lại ở việc ${split['code']}',
        );
      }
      Navigator.of(context).pop(
        StepResult(
          ProductionTask((d['task'] as Map).cast<String, dynamic>()),
          d['notifyError'] as String?,
          ((d['stockWarnings'] as List?) ?? const []).map((e) => '$e').toList(),
          splitCode: split?['code'] as String?,
          splitUnits: (split?['units'] as num?)?.toInt() ?? 0,
          units: TaskUnit.listOf(d['units']),
          unitPhotos: _step.photoPerUnit,
        ),
      );
    } catch (e) {
      if (mounted) {
        setState(() => _sending = false);
        showSnack(context, errorMessage(e), error: true);
      }
    }
  }

  Widget _info(IconData icon, String text, {Color? color}) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 18, color: color ?? Color(Brand.muted)),
        const SizedBox(width: 8),
        Expanded(
          child: Text(text, style: TextStyle(color: color ?? Color(Brand.brown))),
        ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final t = widget.task;
    final items = t.items.map(fmtItem).join(', ');
    final enough = (_photos.length >= _step.minPhotos || _partial) && _checklistLeft == 0 && _countLeft == 0;
    return PopScope(
      canPop: !_sending,
      child: Scaffold(
        appBar: AppBar(title: Text(_step.label)),
        body: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              t.title,
              style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: Color(Brand.brown)),
            ),
            if (t.workflowName != null) ...[
              const SizedBox(height: 2),
              Text('Quy trình: ${t.workflowName}', style: const TextStyle(fontSize: 12, color: Color(Brand.muted))),
            ],
            const SizedBox(height: 12),
            if (_step.hint != null)
              Container(
                width: double.infinity,
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: const Color(Brand.cream), borderRadius: BorderRadius.circular(10)),
                child: Text(
                  _step.hint!,
                  style: const TextStyle(color: Color(Brand.brown), fontWeight: FontWeight.w500),
                ),
              ),
            if (_notify)
              _info(
                Icons.send_outlined,
                t.hasThread
                    ? 'Ảnh sẽ tự gửi vào hội thoại của khách để khách xem và chốt'
                    : 'Đơn không gắn hội thoại chat, cần gửi ảnh cho khách thủ công',
              ),
            if (_step.stock != 'none')
              _info(
                Icons.inventory_2_outlined,
                '${_step.stock == 'in' ? 'Cộng vào' : 'Trừ khỏi'} kho thành phẩm: ${items.isEmpty ? 'không có món' : items}',
              ),
            if (_step.photoPerUnit)
              _info(
                Icons.photo_camera_outlined,
                'Chụp riêng TỪNG chiếc: ${_step.minPhotos} bánh = ${_step.minPhotos} ảnh (đã chụp ${_photos.length}). '
                'Mỗi ảnh hiện lên web để khách chọn đúng chiếc.'
                '${_canPartial ? ' Chưa xong đủ bánh thì chụp số đã xong rồi bấm "Bàn giao trước", phần còn lại tự tách thành việc mới.' : ''}',
                color: _photos.length < _step.minPhotos ? const Color(Brand.orange) : Color(Brand.good),
              ),
            if (_step.countStock) ...[
              Row(
                children: [
                  const Expanded(
                    child: Text('Kiểm kê thành phẩm', style: TextStyle(fontWeight: FontWeight.w600)),
                  ),
                  Text(
                    'Đã kiểm ${t.items.length - _countLeft}/${t.items.length}${_countDiff > 0 ? ' · $_countDiff lệch' : ''}',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: _countLeft > 0 ? const Color(Brand.orange) : Color(Brand.good),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              const Text(
                'Khớp thì tick, lệch thì nhập số đếm được. Lệch phải ghi lý do ở ô Ghi chú.',
                style: TextStyle(fontSize: 12, color: Color(Brand.muted)),
              ),
              const SizedBox(height: 8),
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: 4),
                child: Row(
                  children: [
                    Expanded(
                      child: Text('Món', style: TextStyle(fontSize: 12, color: Color(Brand.muted))),
                    ),
                    SizedBox(
                      width: 64,
                      child: Text(
                        'Dữ liệu',
                        textAlign: TextAlign.right,
                        style: TextStyle(fontSize: 12, color: Color(Brand.muted)),
                      ),
                    ),
                    SizedBox(width: 8),
                    SizedBox(
                      width: 80,
                      child: Text(
                        'Thực tế',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 12, color: Color(Brand.muted)),
                      ),
                    ),
                    SizedBox(
                      width: 48,
                      child: Text(
                        'Khớp',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 12, color: Color(Brand.muted)),
                      ),
                    ),
                  ],
                ),
              ),
              const Divider(height: 8),
              for (var i = 0; i < t.items.length; i++) _countRow(i),
              const SizedBox(height: 8),
            ],
            if (_step.confirmQty) ...[
              const Text('Số lượng thực nhận', style: TextStyle(fontWeight: FontWeight.w600)),
              const SizedBox(height: 4),
              Text(
                _step.receiveQty
                    ? 'Đếm từng món nhận được từ ${t.fromStoreName.isEmpty ? 'kho đi' : t.fromStoreName}. Khác số gửi thì sửa lại và ghi lý do.'
                    : 'Kiểm từng nguyên liệu kho đã giao. Giao khác số gọi thì sửa lại số thực nhận.',
                style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
              ),
              const SizedBox(height: 8),
              for (var i = 0; i < t.items.length; i++)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(t.items[i].name, style: const TextStyle(fontWeight: FontWeight.w500)),
                            Text(
                              '${_step.receiveQty ? 'Gửi' : 'Gọi'} ${_num(t.items[i].qty)} ${t.items[i].unit ?? ''}',
                              style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
                            ),
                          ],
                        ),
                      ),
                      SizedBox(
                        width: 96,
                        child: TextField(
                          controller: _recv[i],
                          enabled: !_sending,
                          textAlign: TextAlign.right,
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          onChanged: (_) => setState(() {}),
                          decoration: InputDecoration(
                            isDense: true,
                            border: const OutlineInputBorder(),
                            suffixText: t.items[i].unit,
                            enabledBorder: OutlineInputBorder(
                              borderSide: BorderSide(
                                color: _parse(_recv[i].text) != t.items[i].qty
                                    ? Color(Brand.orange)
                                    : Color(Brand.faint),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              const SizedBox(height: 8),
            ],
            if (_stepItems.isNotEmpty) ...[
              _info(
                Icons.checklist,
                _checklistLeft > 0 ? 'Còn $_checklistLeft mục checklist chưa tích' : 'Đã tích hết checklist',
                color: _checklistLeft > 0 ? Color(Brand.danger) : Color(Brand.good),
              ),
              Card(
                margin: const EdgeInsets.only(top: 6),
                child: Column(
                  children: [
                    for (final c in _stepItems)
                      CheckboxListTile(
                        dense: true,
                        controlAffinity: ListTileControlAffinity.leading,
                        value: c.done,
                        onChanged: _ticking != null ? null : (v) => _tick(c, v ?? false),
                        title: Text(
                          c.text,
                          style: TextStyle(
                            fontSize: 15,
                            decoration: c.done ? TextDecoration.lineThrough : null,
                            color: c.done ? Color(Brand.muted) : null,
                          ),
                        ),
                        subtitle: c.done && c.doneBy != null
                            ? Text(c.doneBy!, style: const TextStyle(fontSize: 12))
                            : null,
                      ),
                  ],
                ),
              ),
            ] else if (_step.requireChecklist)
              _info(Icons.checklist, 'Đã tích hết checklist', color: Color(Brand.good)),
            const SizedBox(height: 8),
            Text(
              _step.requirePhoto
                  ? 'Ảnh (bắt buộc${_step.minPhotos > 1 ? ' ít nhất ${_step.minPhotos}' : ''})'
                  : 'Ảnh (không bắt buộc)',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 8),
            GridView.count(
              crossAxisCount: 3,
              mainAxisSpacing: 8,
              crossAxisSpacing: 8,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              children: [for (var i = 0; i < _photos.length; i++) _thumb(i), if (_photos.length < _max) _addTile()],
            ),
            const SizedBox(height: 6),
            Text('${_photos.length}/$_max ảnh', style: const TextStyle(fontSize: 12, color: Color(Brand.muted))),
            const SizedBox(height: 16),
            TextField(
              controller: _note,
              enabled: !_sending,
              minLines: 1,
              maxLines: 3,
              decoration: InputDecoration(
                labelText: (_step.countStock && _countDiff > 0) || (_step.receiveQty && _recvDiff > 0)
                    ? 'Lý do lệch *'
                    : 'Ghi chú (không bắt buộc)',
                hintText: _step.countStock ? 'vd: 1 bánh rơi vỡ chưa ghi huỷ' : 'vd: thiếu 2 cái, bù chiều nay',
                border: const OutlineInputBorder(),
              ),
            ),
          ],
        ),
        bottomNavigationBar: SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (_sending) ...[
                  LinearProgressIndicator(value: _photos.isNotEmpty && _progress < 1 ? _progress : null),
                  const SizedBox(height: 6),
                  Text(
                    _photos.isNotEmpty && _progress < 1
                        ? 'Đang tải ảnh lên ${(_progress * 100).round()}%'
                        : (_notify ? 'Đang gửi cho khách...' : 'Đang lưu...'),
                    style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
                  ),
                  const SizedBox(height: 8),
                ],
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: _sending || _photos.length >= _max ? null : _camera,
                        style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                        icon: const Icon(Icons.photo_camera_outlined),
                        label: const Text('Chụp'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      flex: 2,
                      child: FilledButton.icon(
                        onPressed: _sending || !enough ? null : _submit,
                        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                        icon: const Icon(Icons.check),
                        label: Text(
                          _partial
                              ? 'Bàn giao trước ${_photos.length}/${_step.minPhotos}'
                              : _step.countStock
                              ? (_countLeft > 0 ? 'Còn $_countLeft món chưa kiểm' : 'Hoàn thành')
                              : (_step.receiveQty
                                    ? 'Xác nhận nhận hàng'
                                    : _step.confirmQty
                                    ? 'Xác nhận đã nhận'
                                    : (_notify ? 'Xong & gửi khách' : 'Xác nhận')),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// 1 dòng kiểm kê: tên · tồn theo dữ liệu · ô số thực tế · tick khớp (tick = điền số theo dữ liệu)
  Widget _countRow(int i) {
    final it = widget.task.items[i];
    final q = _countAt(i);
    final matched = q != null && q == it.qty;
    final diff = q != null && !matched ? q - it.qty : null;
    return Container(
      margin: const EdgeInsets.only(bottom: 4),
      padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
      decoration: BoxDecoration(
        color: q == null ? null : (matched ? Color(Brand.goodBg) : Color(Brand.dangerBgLight)),
        borderRadius: BorderRadius.circular(6),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(it.name, style: const TextStyle(fontWeight: FontWeight.w500)),
                if (diff != null)
                  Text(
                    'lệch ${diff > 0 ? '+' : ''}${_num(diff)}',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Color(Brand.danger)),
                  ),
              ],
            ),
          ),
          SizedBox(
            width: 64,
            child: Text(
              '${_num(it.qty)}${(it.unit ?? '').isEmpty ? '' : ' ${it.unit}'}',
              textAlign: TextAlign.right,
              style: TextStyle(
                fontWeight: FontWeight.w600,
                color: it.qty < 0 ? Color(Brand.danger) : Color(Brand.brown),
              ),
            ),
          ),
          const SizedBox(width: 8),
          SizedBox(
            width: 80,
            child: TextField(
              controller: _cnt[i],
              enabled: !_sending,
              textAlign: TextAlign.right,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                isDense: true,
                hintText: '—',
                border: const OutlineInputBorder(),
                enabledBorder: OutlineInputBorder(
                  borderSide: BorderSide(color: diff != null ? Color(Brand.dangerMid) : Color(Brand.faint)),
                ),
              ),
            ),
          ),
          SizedBox(
            width: 48,
            child: Checkbox(
              value: matched,
              onChanged: _sending
                  ? null
                  : (v) => setState(() => _cnt[i].text = v == true ? _num(it.qty < 0 ? 0 : it.qty) : ''),
            ),
          ),
        ],
      ),
    );
  }

  Widget _thumb(int i) => Stack(
    fit: StackFit.expand,
    children: [
      ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: xfileImage(_photos[i], fit: BoxFit.cover),
      ),
      if (_step.photoPerUnit)
        Positioned(
          left: 4,
          bottom: 4,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
            decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(8)),
            child: Text('Chiếc ${i + 1}', style: const TextStyle(color: Colors.white, fontSize: 12)),
          ),
        ),
      if (!_sending)
        Positioned(
          top: 4,
          right: 4,
          child: InkWell(
            onTap: () => setState(() => _photos.removeAt(i)),
            child: Container(
              padding: const EdgeInsets.all(3),
              decoration: const BoxDecoration(color: Colors.black54, shape: BoxShape.circle),
              child: const Icon(Icons.close, size: 16, color: Colors.white),
            ),
          ),
        ),
    ],
  );

  Widget _addTile() => Material(
    color: const Color(Brand.cream),
    borderRadius: BorderRadius.circular(8),
    child: InkWell(
      borderRadius: BorderRadius.circular(8),
      onTap: _sending
          ? null
          : () => showModalBottomSheet<void>(
              context: context,
              builder: (c) => SafeArea(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    ListTile(
                      leading: const Icon(Icons.photo_camera_outlined),
                      title: const Text('Chụp ảnh'),
                      onTap: () {
                        Navigator.pop(c);
                        _camera();
                      },
                    ),
                    ListTile(
                      leading: const Icon(Icons.photo_library_outlined),
                      title: const Text('Chọn từ thư viện'),
                      onTap: () {
                        Navigator.pop(c);
                        _gallery();
                      },
                    ),
                  ],
                ),
              ),
            ),
      child: const Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(Icons.add_a_photo_outlined, color: Color(Brand.orange), size: 30),
          SizedBox(height: 4),
          Text('Thêm ảnh', style: TextStyle(color: Color(Brand.link), fontSize: 12)),
        ],
      ),
    ),
  );
}

/// Làm 1 bước quy trình từ bất kỳ màn nào: bước cần ảnh / checklist / tính kho → mở [StepScreen];
/// còn lại hỏi lại (nếu là bước đóng đơn khách) rồi gọi thẳng API. Trả việc sau khi cập nhật (null = huỷ / lỗi).
Future<ProductionTask?> runWorkflowStep(BuildContext context, ProductionTask t, WorkflowStep step) async {
  final session = AppScope.of(context);
  if (!session.effectiveRights.canDo(step)) {
    showSnack(context, 'Bước "${step.label}" do ${actorLabels[step.actor] ?? step.actor} xác nhận', error: true);
    return null;
  }
  if (step.needsScreen) {
    final r = await Navigator.of(context).push<StepResult>(
      MaterialPageRoute(
        builder: (_) => StepScreen(task: t, step: step),
        fullscreenDialog: true,
      ),
    );
    if (r == null || !context.mounted) return null;
    if (r.notifyError != null) {
      await showDialog<void>(
        context: context,
        builder: (c) => AlertDialog(
          icon: Icon(Icons.error_outline, color: Color(Brand.danger)),
          title: const Text('Đã xong bước nhưng CHƯA gửi được ảnh cho khách'),
          content: Text('${r.notifyError}\n\nBáo trực page hoặc bấm "Gửi lại cho khách" sau.'),
          actions: [FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Đã hiểu'))],
        ),
      );
    } else if (r.stockWarnings.isNotEmpty && context.mounted) {
      showSnack(context, 'Không tính kho cho: ${r.stockWarnings.join(', ')} (không có trong Menu bán)', error: true);
    } else if (context.mounted) {
      showSnack(context, '${step.label} ✓');
    }
    // Chụp từng chiếc xong → mở ngay màn ảnh bánh + mã tem cho tổ hoàn thiện dán tem đúng chiếc
    final fresh = r.units.where((u) => u.status != 'removed').toList();
    if (r.unitPhotos && fresh.isNotEmpty && context.mounted) {
      await openUnitLabels(context, units: fresh, title: '${r.task.code} · ${r.task.title}', justTaken: true);
    }
    return r.task;
  }
  if (t.isOrder && t.isFinalStep(step)) {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('${step.label}?'),
        content: Text(
          '${t.title}\n\nĐơn ${t.orderCode ?? ''} sẽ chuyển sang "Hoàn thành" và tích điểm cho khách (nếu có).',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Chưa')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Xác nhận')),
        ],
      ),
    );
    if (ok != true || !context.mounted) return null;
  }
  try {
    final d = await session.api.patch(
      '/api/production/tasks/${t.id}',
      data: {'action': 'advance', 'stepKey': step.key},
    );
    if (context.mounted) showSnack(context, '${step.label} ✓');
    return ProductionTask((d['task'] as Map).cast<String, dynamic>());
  } catch (e) {
    if (context.mounted) showSnack(context, errorMessage(e), error: true);
    return null;
  }
}
