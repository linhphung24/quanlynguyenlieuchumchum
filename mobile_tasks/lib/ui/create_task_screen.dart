import 'package:flutter/material.dart';

import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';

import '../api.dart';
import '../models.dart';
import '../session.dart';
import '../config.dart';
import 'people_picker.dart';
import 'product_picker.dart';
import 'task_extras.dart';
import 'widgets.dart';

/// Phụ kiện tặng kèm mặc định — giống DEFAULT_ACCESSORIES ở server (src/lib/chat/orderText.ts).
const kDefaultAccessories = '1 bộ dao thìa đĩa\n1 gói nến tăm (10 cái)\n1 mũ giấy';

/// Quản lý lên việc:
/// - Bánh đặt: khách gọi điện / đặt tại quầy → server tạo đơn chat (mã DHO, thẻ Trello) + việc cho bếp.
/// - Đơn sỉ: khách / đơn vị đặt số lượng lớn.
/// - Bánh lẻ, bánh bán sẵn (bày tủ).
/// Mọi việc BẮT BUỘC gắn 1 quy trình (Quản trị → Quy trình sản xuất trên web) — chọn sẵn quy trình mặc định của loại.
/// Sản phẩm chọn từ Menu bán (nút 🔍 ở ô tên / "Chọn từ menu") hoặc gõ tay.
///
/// [task] != null → màn "Sửa việc" (quản lý): sửa thông tin khách, sản phẩm, giờ nhận, quy trình (khi chưa làm bước
/// nào)... Bánh đặt sửa thẳng vào đơn hàng. Server ghi nhật ký "cũ → mới" + người sửa.
class CreateTaskScreen extends StatefulWidget {
  const CreateTaskScreen({super.key, this.task, this.initialKind, this.wasteOnly = false});
  final ProductionTask? task;

  /// Loại việc chọn sẵn (vd 'waste' từ nút "Hủy hàng")
  final String? initialKind;

  /// Nhân viên không có quyền lên việc: chỉ được tạo việc Hủy hàng (hàng hỏng chưa tới hạn)
  final bool wasteOnly;

  @override
  State<CreateTaskScreen> createState() => _CreateTaskScreenState();
}

class _ItemRow {
  _ItemRow();
  _ItemRow.from(TaskItem i, {bool withPrice = false}) {
    name.text = i.name;
    qty.text = fmtQty(i.qty);
    unit.text = i.unit ?? '';
    if (withPrice && (i.price ?? 0) > 0) price.text = _kText(i.price!);
    menuItemId = i.menuItemId;
    pickedName = i.menuItemId != null ? i.name : null;
  }
  final name = TextEditingController();
  final qty = TextEditingController(text: '1');
  final unit = TextEditingController();
  final price = TextEditingController();

  /// Món chọn từ Menu bán; gõ lại tên khác → bỏ liên kết
  int? menuItemId;
  String? pickedName;
  int? get linkedId => menuItemId != null && name.text.trim() == pickedName ? menuItemId : null;

  void dispose() {
    name.dispose();
    qty.dispose();
    unit.dispose();
    price.dispose();
  }
}

num _num(String s) => num.tryParse(s.replaceAll(RegExp(r'[^0-9,.]'), '').replaceAll(',', '.')) ?? 0;

/// "350" → 350000 (gõ theo nghìn như cách ghi "350k"); số ≥ 1000 giữ nguyên.
num _money(String s) {
  final v = num.tryParse(s.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
  return v > 0 && v < 1000 ? v * 1000 : v;
}

/// Ngược lại của [_money]: 350000 → "350"; số lẻ nghìn giữ nguyên (25500 → "25500").
String _kText(num v) => v <= 0 ? '' : (v % 1000 == 0 ? '${v ~/ 1000}' : '${v.round()}');

class _CreateTaskScreenState extends State<CreateTaskScreen> {
  String _kind = 'order'; // order | retail | wholesale | ready | waste
  List<Workflow> _workflows = const [];
  int? _workflowId;
  int _priority = 1;
  bool _ship = false;
  final _title = TextEditingController();
  final _customer = TextEditingController();
  final _phone = TextEditingController();
  final _address = TextEditingController();
  final _cakeMsg = TextEditingController();
  final _accessories = TextEditingController(text: kDefaultAccessories);
  final _shipFee = TextEditingController();
  final _deposit = TextEditingController();
  final _detail = TextEditingController();
  final _assignee = TextEditingController();
  final List<_ItemRow> _items = [_ItemRow()];
  DateTime? _due;
  bool _busy = false;
  final List<XFile> _refPhotos = [];
  List<String> _workers = const [];

  /// Người đang trong ca (đã chấm công vào, chưa ra) — hiện nhãn + xếp lên đầu.
  Set<String> _onShift = const {};

  /// Nhóm nhân sự (Quản trị → App Bếp: tab & nhóm) — giao việc cho cả nhóm
  List<WorkerGroup> _groups = const [];
  int? _groupId;
  List<String> _helpers = const [];

  ProductionTask? get _editing => widget.task;
  bool get _isEdit => widget.task != null;

  /// Đã làm bước có tính kho → không đổi tên/số lượng sản phẩm (bánh đặt vẫn sửa được giá)
  bool get _itemsLocked => _editing?.stockLocked ?? false;
  bool get _workflowLocked => _editing?.workflowLocked ?? false;

  @override
  void initState() {
    super.initState();
    final t = widget.task;
    if (t != null) {
      _prefill(t);
    } else if (widget.wasteOnly) {
      _kind = 'waste';
    } else if (widget.initialKind != null) {
      _kind = widget.initialKind!;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _loadWorkers();
      _loadWorkflows();
    });
  }

  void _prefill(ProductionTask t) {
    _kind = t.kind;
    _workflowId = t.workflowId;
    _priority = t.priority;
    _ship = t.isShip;
    _due = t.dueAt;
    _assignee.text = t.assignedTo ?? '';
    _groupId = t.assignedGroupId;
    _helpers = t.helpers;
    _customer.text = t.customerName ?? '';
    _phone.text = t.phone ?? '';
    _address.text = t.address ?? '';
    final o = t.order;
    List<TaskItem> items;
    if (t.isOrder && o != null) {
      _cakeMsg.text = o.cakeMessage;
      _accessories.text = o.accessories;
      _shipFee.text = _kText(o.shippingFee);
      _deposit.text = _kText(o.deposit);
      _detail.text = o.note;
      items = o.items;
    } else {
      if (!t.isWholesale) _title.text = t.title;
      _detail.text = t.detail;
      items = t.items;
    }
    for (final r in _items) {
      r.dispose();
    }
    _items
      ..clear()
      ..addAll(items.map((i) => _ItemRow.from(i, withPrice: t.isOrder)));
    if (_items.isEmpty) _items.add(_ItemRow());
  }

  /// Chọn sản phẩm từ Menu bán: điền vào dòng [i] (null = thêm dòng mới, hoặc điền dòng trống cuối).
  Future<void> _pickProduct([int? i]) async {
    final m = await pickMenuItem(context, showPrice: _order);
    if (m == null || !mounted) return;
    setState(() {
      var idx = i;
      if (idx == null) {
        final last = _items.isEmpty ? null : _items.last;
        if (last != null && last.name.text.trim().isEmpty) {
          idx = _items.length - 1;
        } else {
          _items.add(_ItemRow());
          idx = _items.length - 1;
        }
      }
      final r = _items[idx];
      r.name.text = m.name;
      r.menuItemId = m.id;
      r.pickedName = m.name;
      if (_order) {
        if (m.price > 0) r.price.text = _kText(m.price);
      } else if (_menuOnly) {
        r.unit.text = m.unit; // đơn vị tính theo menu
      } else if (m.unit.isNotEmpty && r.unit.text.trim().isEmpty) {
        r.unit.text = m.unit;
      }
    });
  }

  Future<void> _loadWorkflows() async {
    try {
      final d = await AppScope.of(context).api.get('/api/production/workflows', query: {'active': '1'});
      final list = ((d['workflows'] as List?) ?? const [])
          .map((e) => Workflow((e as Map).cast<String, dynamic>()))
          .toList();
      if (!mounted) return;
      setState(() => _workflows = list);
      // Sửa việc: giữ quy trình đang gắn (kể cả khi quy trình đó đã ngừng dùng)
      if (!_isEdit) _pickDefaultWorkflow();
    } catch (e) {
      if (mounted) showSnack(context, 'Không tải được quy trình: ${errorMessage(e)}', error: true);
    }
  }

  List<Workflow> get _kindWorkflows => _workflows.where((w) => w.kind == _kind).toList();

  void _pickDefaultWorkflow() {
    final list = _kindWorkflows;
    final def = list.where((w) => w.isDefault).firstOrNull ?? list.firstOrNull;
    setState(() => _workflowId = def?.id);
  }

  Workflow? get _workflow => _kindWorkflows.where((w) => w.id == _workflowId).firstOrNull;

  /// Danh sách thợ (vai trò có quyền làm việc bếp) để chọn người làm.
  Future<void> _loadWorkers() async {
    try {
      final d = await AppScope.of(context).api.get('/api/production/workers');
      final list = ((d['workers'] as List?) ?? const [])
          .map((w) => '${(w as Map)['name'] ?? ''}')
          .where((n) => n.isNotEmpty);
      final onShift = {for (final n in (d['onShift'] as List? ?? const [])) '$n'};
      final groups = ((d['groups'] as List?) ?? const [])
          .whereType<Map>()
          .map((g) => WorkerGroup(g.cast<String, dynamic>()))
          .toList();
      if (mounted) {
        setState(() {
          _workers = list.toList()..sort((a, b) => (onShift.contains(b) ? 1 : 0) - (onShift.contains(a) ? 1 : 0));
          _onShift = onShift;
          _groups = groups;
        });
      }
    } catch (_) {}
  }

  Future<void> _addRefPhotos() async {
    final files = await pickPhotos(context, max: 10 - _refPhotos.length);
    if (files.isNotEmpty && mounted) setState(() => _refPhotos.addAll(files));
  }

  bool get _order => _kind == 'order';
  bool get _wholesale => _kind == 'wholesale';
  bool get _hasCustomer => _order || _wholesale;

  /// Bánh lẻ / bánh bán sẵn (làm cho cửa hàng): chỉ chọn giờ hoàn thành + món từ menu + số lượng.
  /// Không ưu tiên, không tên việc, không giao người / ghi chú / ảnh mẫu; đơn vị tính lấy theo menu.
  bool get _store => _kind == 'retail' || _kind == 'ready';

  /// Hủy hàng (hàng hỏng chưa tới hạn): chọn món từ menu + số lượng + lý do. Bước "chụp ảnh → xác nhận đã hủy"
  /// làm theo quy trình Hủy hàng (lúc xác nhận mới trừ kho thành phẩm, ghi sổ hủy).
  bool get _waste => _kind == 'waste';

  /// Chỉ nhận món trong Menu bán (ĐVT theo menu)
  bool get _menuOnly => _store || _waste;

  @override
  void dispose() {
    for (final c in [
      _title,
      _customer,
      _phone,
      _address,
      _cakeMsg,
      _accessories,
      _shipFee,
      _deposit,
      _detail,
      _assignee,
    ]) {
      c.dispose();
    }
    for (final r in _items) {
      r.dispose();
    }
    super.dispose();
  }

  Future<void> _pickDue() async {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    // Sửa việc có hạn đã qua: cho phép ngày cũ (showDatePicker lỗi nếu initialDate < firstDate)
    final first = _due != null && _due!.isBefore(today) ? DateTime(_due!.year, _due!.month, _due!.day) : today;
    final d = await showDatePicker(
      context: context,
      initialDate: _due ?? now,
      firstDate: first,
      lastDate: now.add(const Duration(days: 120)),
    );
    if (d == null || !mounted) return;
    final t = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(_due ?? now.add(const Duration(hours: 2))),
    );
    if (t == null) return;
    setState(() => _due = DateTime(d.year, d.month, d.day, t.hour, t.minute));
  }

  /// Bánh lẻ / bán sẵn: chỉ chọn giờ. Giờ đã qua trong hôm nay → hiểu là sáng/chiều mai.
  Future<void> _pickTime() async {
    final now = DateTime.now();
    final t = await showTimePicker(
      context: context,
      helpText: 'Giờ hoàn thành',
      initialTime: TimeOfDay.fromDateTime(_due ?? now.add(const Duration(hours: 2))),
    );
    if (t == null || !mounted) return;
    var d = DateTime(now.year, now.month, now.day, t.hour, t.minute);
    if (d.isBefore(now)) d = d.add(const Duration(days: 1));
    setState(() => _due = d);
  }

  void _quickDue(int addDays, int hour) {
    final n = DateTime.now();
    setState(() => _due = DateTime(n.year, n.month, n.day + addDays, hour));
  }

  Future<void> _save() async {
    final rows = _items.where((r) => r.name.text.trim().isNotEmpty && _num(r.qty.text) > 0).toList();
    String? err;
    if (_workflow == null && !_isEdit) {
      err = 'Chọn quy trình cho ${taskKindLabels[_kind]} (tạo ở web: Quản trị > Quy trình sản xuất)';
    } else if (_hasCustomer && _customer.text.trim().isEmpty) {
      err = _order ? 'Nhập tên khách' : 'Nhập tên khách / đơn vị đặt';
    } else if (_hasCustomer && rows.isEmpty) {
      err = 'Nhập ít nhất 1 bánh kèm số lượng';
    } else if (_hasCustomer && _due == null) {
      err = _order ? 'Chọn ngày giờ nhận bánh' : 'Chọn giờ trả hàng';
    } else if (_ship && _hasCustomer && _address.text.trim().isEmpty) {
      err = 'Đơn ship cần địa chỉ giao';
    } else if (_menuOnly && rows.isEmpty) {
      err = _waste ? 'Chọn món cần hủy kèm số lượng' : 'Chọn ít nhất 1 món từ menu kèm số lượng';
    } else if (_menuOnly && rows.any((r) => r.linkedId == null)) {
      err =
          'Chỉ được chọn món trong menu, chọn lại: ${rows.where((r) => r.linkedId == null).map((r) => r.name.text.trim()).join(', ')}';
    } else if (_store && _due == null) {
      err = 'Chọn giờ hoàn thành';
    } else if (_waste && _detail.text.trim().isEmpty) {
      err = 'Ghi lý do hủy (vd: bánh móp, rơi vỡ, chảy kem...)';
    }
    if (err != null) {
      showSnack(context, err, error: true);
      return;
    }
    final items = [
      for (final r in rows)
        {
          'name': r.name.text.trim(),
          'qty': _num(r.qty.text),
          if (r.linkedId != null) 'menuItemId': r.linkedId,
          if (!_order && !_menuOnly && r.unit.text.trim().isNotEmpty) 'unit': r.unit.text.trim(),
          if (_order) 'price': _money(r.price.text),
        },
    ];
    if (_isEdit) return _saveEdit(items);
    setState(() => _busy = true);
    try {
      final d = await AppScope.of(context).api.post(
        '/api/production/tasks',
        data: {
          'kind': _kind,
          'workflowId': _workflow!.id,
          if (!_store && !_waste) ...{
            'priority': _priority,
            'title': _title.text.trim(),
            'detail': _detail.text.trim(),
            'assignedTo': _assignee.text.trim(),
          },
          if (_waste) ...{'wasteType': 'damaged', 'detail': _detail.text.trim()},
          if (_groupId != null) 'assignedGroupId': _groupId,
          if (_helpers.isNotEmpty) 'helpers': _helpers,
          'items': items,
          'dueAt': _due?.toUtc().toIso8601String(),
          if (_hasCustomer) ...{
            'deliveryMethod': _ship ? 'delivery' : 'pickup',
            'customerName': _customer.text.trim(),
            'phone': _phone.text.trim(),
            'address': _ship ? _address.text.trim() : '',
          },
          if (_order) ...{
            'cakeMessage': _cakeMsg.text.trim(),
            'accessories': _accessories.text.trim(),
            'shippingFee': _ship ? _money(_shipFee.text) : 0,
            'deposit': _money(_deposit.text),
          },
        },
      );
      if (!mounted) return;
      final task = d['task'] is Map ? ProductionTask((d['task'] as Map).cast<String, dynamic>()) : null;
      if (task != null && _refPhotos.isNotEmpty) {
        try {
          final files = List<XFile>.from(_refPhotos);
          final api = AppScope.of(context).api;
          await preloadFiles(files);
          await api.postForm('/api/production/tasks/${task.id}/ref-photos', () => photoForm(files));
        } catch (e) {
          if (mounted) showSnack(context, 'Đã lên việc nhưng chưa tải được ảnh mẫu: ${errorMessage(e)}', error: true);
        }
        if (!mounted) return;
      }
      final created = (d['tasks'] as List?)?.length ?? 1;
      if (_waste) {
        showSnack(context, 'Đã tạo việc hủy hàng, chụp ảnh hàng hủy rồi xác nhận "Đã hủy hàng"');
      } else if (_order && task != null) {
        showSnack(context, 'Đã tạo đơn ${task.orderCode ?? ''} và giao cho bếp');
      } else if (created > 1) {
        showSnack(context, 'Đã tạo $created việc, mỗi món 1 việc');
      }
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Lưu màn "Sửa việc": PATCH {action:'edit'} — server so sánh và chỉ ghi trường thay đổi.
  Future<void> _saveEdit(List<Map<String, Object?>> items) async {
    final t = _editing!;
    // Đơn sỉ không có ô tên việc: tên đang tự sinh "Sỉ · <khách>" → gửi trống để server sinh lại theo tên mới
    final autoWholesaleTitle = t.isWholesale && t.title == 'Sỉ · ${t.customerName ?? ''}';
    setState(() => _busy = true);
    try {
      final d = await AppScope.of(context).api.patch(
        '/api/production/tasks/${t.id}',
        data: {
          'action': 'edit',
          if (!_workflowLocked && _workflow != null && _workflow!.id != t.workflowId) 'workflowId': _workflow!.id,
          if (!_store) ...{'priority': _priority, 'detail': _detail.text.trim(), 'assignedTo': _assignee.text.trim()},
          'assignedGroupId': _groupId ?? 0,
          // Chỉ gửi khi đổi: màn mở lâu không ghi đè người vừa được gọi thêm
          if (!_sameHelpers(t.helpers)) 'helpers': _helpers,
          // Bánh lẻ / bán sẵn: tên việc luôn theo danh sách món (gửi trống để server sinh lại)
          if (_store || autoWholesaleTitle) 'title': '',
          if (!_itemsLocked || _order) 'items': items,
          'dueAt': _due?.toUtc().toIso8601String(),
          if (_hasCustomer) ...{
            'deliveryMethod': _ship ? 'delivery' : 'pickup',
            'customerName': _customer.text.trim(),
            'phone': _phone.text.trim(),
            'address': _ship ? _address.text.trim() : '',
          },
          if (_order) ...{
            'cakeMessage': _cakeMsg.text.trim(),
            'accessories': _accessories.text.trim(),
            'shippingFee': _ship ? _money(_shipFee.text) : 0,
            'deposit': _money(_deposit.text),
          },
        },
      );
      if (!mounted) return;
      showSnack(context, 'Đã lưu thay đổi');
      final task = d['task'] is Map ? ProductionTask((d['task'] as Map).cast<String, dynamic>()) : null;
      Navigator.of(context).pop(task ?? true);
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  bool _sameHelpers(List<String> old) => old.length == _helpers.length && old.toSet().containsAll(_helpers);

  @override
  Widget build(BuildContext context) {
    const border = OutlineInputBorder();
    return Scaffold(
      appBar: AppBar(
        title: Text(
          _isEdit
              ? 'Sửa ${_editing!.isOrder ? 'đơn' : 'việc'} ${_editing!.orderCode ?? _editing!.code}'
              : (widget.wasteOnly ? 'Hủy hàng hỏng' : 'Lên việc'),
        ),
        actions: [TextButton(onPressed: _busy ? null : _save, child: const Text('Lưu'))],
      ),
      body: AbsorbPointer(
        absorbing: _busy,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 40),
          children: [
            if (_isEdit) _editBanner(),
            if (!_isEdit && !widget.wasteOnly)
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final k in const [
                    ('order', Icons.receipt_long_outlined),
                    ('retail', Icons.bakery_dining_outlined),
                    ('wholesale', Icons.local_shipping_outlined),
                    ('ready', Icons.cake_outlined),
                    ('waste', Icons.delete_sweep_outlined),
                  ])
                    ChoiceChip(
                      avatar: Icon(k.$2, size: 18),
                      label: Text(taskKindLabels[k.$1]!),
                      selected: _kind == k.$1,
                      onSelected: (_) {
                        setState(() => _kind = k.$1);
                        _pickDefaultWorkflow();
                      },
                    ),
                ],
              ),
            if (_waste && !_isEdit)
              Container(
                margin: const EdgeInsets.only(top: 10),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(color: Color(Brand.dangerBgLight), borderRadius: BorderRadius.circular(8)),
                child: Text(
                  'Dùng khi bánh CHƯA tới hạn nhưng hỏng phải hủy (móp, rơi vỡ, chảy kem...). '
                  'Bánh hết hạn hệ thống tự tạo việc hủy mỗi tối. Kho chỉ bị trừ khi xác nhận "Đã hủy hàng".',
                  style: TextStyle(fontSize: 12.5, color: Color(Brand.danger)),
                ),
              ),
            if (!_menuOnly || _kindWorkflows.length > 1 || _workflowLocked) ...[
              const _Label('Quy trình *'),
              DropdownButtonFormField<int>(
                key: ValueKey('wf-$_kind-${_workflows.length}'),
                initialValue: _workflow?.id,
                isExpanded: true,
                decoration: const InputDecoration(border: OutlineInputBorder(), isDense: true),
                hint: Text(
                  _isEdit && _workflow == null
                      ? (_editing!.workflowName ?? 'Quy trình mặc định')
                      : (_workflows.isEmpty ? 'Đang tải...' : 'Chưa có quy trình cho ${taskKindLabels[_kind]}'),
                ),
                items: [
                  for (final w in _kindWorkflows)
                    DropdownMenuItem(
                      value: w.id,
                      child: Text('${w.name}${w.isDefault ? ' (mặc định)' : ''}', overflow: TextOverflow.ellipsis),
                    ),
                ],
                onChanged: _workflowLocked ? null : (v) => setState(() => _workflowId = v),
              ),
              if (_workflowLocked)
                const Padding(
                  padding: EdgeInsets.only(top: 6),
                  child: Text(
                    'Việc đã bắt đầu làm theo quy trình này, hoàn tác hết các bước mới đổi được quy trình.',
                    style: TextStyle(fontSize: 12, color: Color(Brand.muted)),
                  ),
                ),
              if (_workflow != null)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    _workflow!.steps
                        .map(
                          (s) =>
                              s.label +
                              (s.onlyDelivery ? ' (chỉ đơn ship)' : '') +
                              (s.requirePhoto ? ' (ảnh)' : '') +
                              (s.stock == 'in'
                                  ? ' +kho'
                                  : s.stock == 'out'
                                  ? ' −kho'
                                  : ''),
                        )
                        .join('  →  '),
                    style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
                  ),
                ),
            ],
            if (_order && !_isEdit)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Text(
                  'Tạo đơn hàng (mã DHO + thẻ Trello) như ở mục Đơn chat trên web, rồi giao cho bếp.',
                  style: TextStyle(fontSize: 12, color: Color(Brand.muted)),
                ),
              ),
            if (!_menuOnly) const _Label('Mức ưu tiên'),
            if (!_menuOnly)
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final v in [3, 2, 1, 0])
                    ChoiceChip(
                      label: Text(priorityLabels[v]),
                      selected: _priority == v,
                      avatar: v >= 2 ? Icon(v == 3 ? Icons.priority_high : Icons.arrow_upward, size: 16) : null,
                      onSelected: (_) => setState(() => _priority = v),
                    ),
                ],
              ),
            if (_hasCustomer) ...[
              const _Label('Khách hàng'),
              TextField(
                controller: _customer,
                textCapitalization: TextCapitalization.words,
                decoration: InputDecoration(
                  labelText: _order ? 'Tên khách *' : 'Tên khách / đơn vị *',
                  hintText: _order ? null : 'vd: Men Mộc, Chị Hương',
                  border: border,
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _phone,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(labelText: 'Số điện thoại', border: border),
              ),
              const _Label('Hình thức nhận'),
              SegmentedButton<bool>(
                segments: const [
                  ButtonSegment(value: false, label: Text('Lấy tại CH'), icon: Icon(Icons.storefront_outlined)),
                  ButtonSegment(value: true, label: Text('Đi ship'), icon: Icon(Icons.local_shipping_outlined)),
                ],
                selected: {_ship},
                onSelectionChanged: (s) => setState(() => _ship = s.first),
              ),
              if (_ship) ...[
                const SizedBox(height: 10),
                TextField(
                  controller: _address,
                  minLines: 1,
                  maxLines: 3,
                  decoration: const InputDecoration(labelText: 'Địa chỉ giao *', border: border),
                ),
              ],
            ],
            _Label(_order ? 'Bánh *' : (_wholesale ? 'Hàng đặt *' : (_waste ? 'Món cần hủy *' : 'Món cần làm *'))),
            if (_store)
              const Padding(
                padding: EdgeInsets.only(bottom: 8),
                child: Text(
                  'Mỗi món là 1 việc riêng, chọn nhiều món sẽ tạo nhiều việc. '
                  'Chỉ chọn món trong menu, bấm vào ô tên để chọn, đơn vị tính theo menu.',
                  style: TextStyle(fontSize: 12, color: Color(Brand.muted)),
                ),
              ),
            if (_order)
              const Padding(
                padding: EdgeInsets.only(bottom: 8),
                child: Text(
                  'Giá gõ theo nghìn: 350 = 350.000đ',
                  style: TextStyle(fontSize: 12, color: Color(Brand.muted)),
                ),
              ),
            if (_itemsLocked)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(
                  _order
                      ? 'Đã làm bước có tính kho thành phẩm, chỉ sửa được giá, không đổi bánh / số lượng.'
                      : 'Đã làm bước có tính kho thành phẩm, không đổi sản phẩm được nữa.',
                  style: TextStyle(fontSize: 12, color: Color(Brand.warn)),
                ),
              ),
            for (var i = 0; i < _items.length; i++) _itemRow(i),
            // Sửa bánh lẻ / bán sẵn: 1 việc = 1 món → không thêm món
            if (!_itemsLocked && !(_store && _isEdit))
              Wrap(
                spacing: 4,
                children: [
                  TextButton.icon(
                    onPressed: () => _pickProduct(),
                    icon: Icon(_menuOnly ? Icons.add : Icons.search),
                    label: Text(_menuOnly ? 'Thêm món từ menu' : 'Chọn từ menu'),
                  ),
                  if (!_menuOnly)
                    TextButton.icon(
                      onPressed: () => setState(() => _items.add(_ItemRow())),
                      icon: const Icon(Icons.add),
                      label: Text(_order ? 'Gõ bánh khác' : 'Gõ món khác'),
                    ),
                ],
              ),
            if (_order) ...[
              const SizedBox(height: 4),
              TextField(
                controller: _cakeMsg,
                minLines: 1,
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: 'Nội dung chữ trên bánh',
                  hintText: 'vd: Happy Birthday Mẹ Đan',
                  border: border,
                ),
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  if (_ship) ...[Expanded(child: _moneyField(_shipFee, 'Phí ship')), const SizedBox(width: 10)],
                  Expanded(child: _moneyField(_deposit, 'Đã cọc')),
                ],
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _accessories,
                minLines: 2,
                maxLines: 5,
                decoration: InputDecoration(
                  labelText: 'Phụ kiện tặng kèm',
                  border: border,
                  alignLabelWithHint: true,
                  suffixIcon: IconButton(
                    tooltip: 'Không tặng',
                    onPressed: () => setState(() => _accessories.clear()),
                    icon: const Icon(Icons.clear),
                  ),
                ),
              ),
            ],
            if (_waste) ...[
              const _Label('Lý do hủy *'),
              TextField(
                controller: _detail,
                minLines: 2,
                maxLines: 5,
                textCapitalization: TextCapitalization.sentences,
                decoration: const InputDecoration(
                  hintText: 'vd: rơi vỡ khi bày tủ, bánh bị móp, chảy kem',
                  border: border,
                  alignLabelWithHint: true,
                ),
              ),
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    for (final r in const ['Rơi vỡ', 'Móp méo', 'Chảy kem', 'Mốc / hỏng', 'Khách trả lại'])
                      ActionChip(
                        label: Text(r),
                        onPressed: () => setState(() {
                          final cur = _detail.text.trim();
                          _detail.text = cur.isEmpty ? r : '$cur, ${r.toLowerCase()}';
                        }),
                      ),
                  ],
                ),
              ),
            ],
            if (!_waste) _Label(_order ? 'Ngày giờ nhận *' : (_wholesale ? 'Giờ trả hàng *' : 'Giờ hoàn thành *')),
            if (_store)
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.schedule),
                title: Text(
                  _due == null ? 'Chọn giờ' : fmtDue(_due),
                  style: TextStyle(fontWeight: _due == null ? null : FontWeight.w600),
                ),
                trailing: const Icon(Icons.chevron_right),
                onTap: _pickTime,
              ),
            if (!_menuOnly) ...[
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  ActionChip(label: const Text('Hôm nay 17h'), onPressed: () => _quickDue(0, 17)),
                  ActionChip(label: const Text('Mai 8h'), onPressed: () => _quickDue(1, 8)),
                  ActionChip(label: const Text('Mai 10h'), onPressed: () => _quickDue(1, 10)),
                  ActionChip(label: const Text('Mai 14h'), onPressed: () => _quickDue(1, 14)),
                ],
              ),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.schedule),
                title: Text(
                  _due == null ? 'Chọn ngày giờ khác' : fmtDue(_due),
                  style: TextStyle(fontWeight: _due == null ? null : FontWeight.w600),
                ),
                trailing: _due == null
                    ? const Icon(Icons.chevron_right)
                    : IconButton(onPressed: () => setState(() => _due = null), icon: const Icon(Icons.clear)),
                onTap: _pickDue,
              ),
            ],
            if (_groups.isNotEmpty || _groupId != null) ...[
              const SizedBox(height: 8),
              DropdownButtonFormField<int>(
                key: ValueKey('grp-${_groups.length}'),
                initialValue: _groupId ?? 0,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Giao cho nhóm',
                  border: border,
                  prefixIcon: Icon(Icons.groups_outlined),
                ),
                items: [
                  const DropdownMenuItem(value: 0, child: Text('Không giao nhóm')),
                  if (_groupId != null && !_groups.any((g) => g.id == _groupId))
                    DropdownMenuItem(value: _groupId!, child: Text(_editing?.assignedGroupName ?? 'Nhóm #$_groupId')),
                  for (final g in _groups)
                    DropdownMenuItem(
                      value: g.id,
                      child: Text('${g.name} (${g.members.length} người)', overflow: TextOverflow.ellipsis),
                    ),
                ],
                onChanged: (v) => setState(() => _groupId = v == null || v == 0 ? null : v),
              ),
              if (_groupId != null)
                Padding(
                  padding: const EdgeInsets.only(top: 4, left: 4),
                  child: Text(
                    'Mọi thành viên nhóm thấy việc ở "Của tôi" và nhận thông báo'
                    '${_groups.where((g) => g.id == _groupId).firstOrNull?.members.isNotEmpty == true ? ': ${_groups.firstWhere((g) => g.id == _groupId).members.join(', ')}' : ''}',
                    style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
                  ),
                ),
            ],
            if (AppScope.of(context).canAssign) ...[
              const SizedBox(height: 12),
              PeopleField(
                label: 'Người hỗ trợ (tổ, tầng khác)',
                value: _helpers,
                workersOnly: true,
                addLabel: 'Gọi người hỗ trợ',
                onChanged: (v) => setState(() => _helpers = v),
              ),
            ],
            if (!_menuOnly) ...[
              const SizedBox(height: 8),
              if (_workers.isEmpty)
                TextField(
                  controller: _assignee,
                  decoration: const InputDecoration(
                    labelText: 'Giao cho (tên nhân viên)',
                    hintText: 'Để trống = ai rảnh thì nhận',
                    border: border,
                  ),
                )
              else
                DropdownButtonFormField<String>(
                  initialValue: _assignee.text,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Giao cho', border: border),
                  items: [
                    DropdownMenuItem(
                      value: '',
                      child: Text(
                        _groupId != null ? 'Chưa giao người, ai trong nhóm cũng nhận' : 'Chưa giao, ai rảnh thì nhận',
                      ),
                    ),
                    // Sửa việc: người đang làm không còn trong danh sách thợ vẫn phải có (tránh lỗi dropdown)
                    if (_assignee.text.isNotEmpty && !_workers.contains(_assignee.text))
                      DropdownMenuItem(value: _assignee.text, child: Text(_assignee.text)),
                    for (final w in _workers)
                      DropdownMenuItem(value: w, child: Text(_onShift.contains(w) ? '$w · đang trong ca' : w)),
                  ],
                  onChanged: (v) => _assignee.text = v ?? '',
                ),
              const SizedBox(height: 12),
              TextField(
                controller: _detail,
                minLines: 2,
                maxLines: 8,
                decoration: InputDecoration(
                  labelText: _order ? 'Ghi chú nội bộ (chỉ bếp / nhân viên xem)' : 'Ghi chú',
                  hintText: _order
                      ? 'vd: cốt socola, kem bơ, mẫu theo ảnh khách gửi'
                      : 'vd: lốc không tem, đầu giờ chiều làm luôn để trả ship',
                  border: border,
                  alignLabelWithHint: true,
                ),
              ),
            ],
            if (!_isEdit && !_menuOnly) ...[
              const SizedBox(height: 16),
              Text('Ảnh mẫu (ảnh khách gửi để bếp làm theo)', style: Theme.of(context).textTheme.labelLarge),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (var i = 0; i < _refPhotos.length; i++)
                    Stack(
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(8),
                          child: xfileImage(_refPhotos[i], width: 76, height: 76, fit: BoxFit.cover),
                        ),
                        Positioned(
                          right: 2,
                          top: 2,
                          child: GestureDetector(
                            onTap: () => setState(() => _refPhotos.removeAt(i)),
                            child: const CircleAvatar(
                              radius: 10,
                              backgroundColor: Color(Brand.muted),
                              child: Icon(Icons.close, size: 13, color: Colors.white),
                            ),
                          ),
                        ),
                      ],
                    ),
                  if (_refPhotos.length < 10)
                    InkWell(
                      onTap: _addRefPhotos,
                      borderRadius: BorderRadius.circular(8),
                      child: Container(
                        width: 76,
                        height: 76,
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: Color(Brand.faint)),
                        ),
                        child: const Icon(Icons.add_a_photo_outlined, color: Color(Brand.muted)),
                      ),
                    ),
                ],
              ),
            ],
            if (_busy) ...[const SizedBox(height: 16), const LinearProgressIndicator()],
          ],
        ),
      ),
    );
  }

  /// Đầu màn sửa: ai tạo, ai sửa lần cuối (lịch sử chi tiết ở mục "Bình luận & hoạt động" của việc).
  Widget _editBanner() {
    final t = _editing!;
    final lines = [
      'Tạo bởi ${t.createdBy.isEmpty ? '—' : t.createdBy}${t.createdAt != null ? ' · ${fmtDateTime(t.createdAt)}' : ''}',
      if (t.editedBy != null) 'Sửa lần cuối: ${t.editedBy}${t.editedAt != null ? ' · ${fmtDateTime(t.editedAt)}' : ''}',
    ];
    return Container(
      padding: const EdgeInsets.all(10),
      margin: const EdgeInsets.only(bottom: 4),
      decoration: BoxDecoration(color: const Color(Brand.cream), borderRadius: BorderRadius.circular(8)),
      child: Row(
        children: [
          const Icon(Icons.history, size: 18, color: Color(Brand.muted)),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              '${taskKindLabels[t.kind] ?? t.kind}\n${lines.join('\n')}',
              style: const TextStyle(fontSize: 12.5, color: Color(Brand.muted), height: 1.4),
            ),
          ),
        ],
      ),
    );
  }

  Widget _moneyField(TextEditingController c, String label) => TextField(
    controller: c,
    keyboardType: TextInputType.number,
    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
    decoration: InputDecoration(labelText: label, suffixText: 'k', border: const OutlineInputBorder(), isDense: true),
  );

  Widget _itemRow(int i) {
    const border = OutlineInputBorder();
    final r = _items[i];
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        children: [
          Expanded(
            child: TextField(
              controller: r.name,
              readOnly: _itemsLocked || _menuOnly,
              onTap: _menuOnly && !_itemsLocked ? () => _pickProduct(i) : null,
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                labelText: _order ? 'Bánh / size' : (_menuOnly ? 'Chọn món' : 'Tên bánh'),
                helperText: r.linkedId != null ? 'Theo menu' : null,
                helperStyle: TextStyle(fontSize: 12, color: Color(Brand.good)),
                border: border,
                isDense: true,
                suffixIconConstraints: const BoxConstraints(minWidth: 32, minHeight: 32),
                suffixIcon: _itemsLocked
                    ? null
                    : IconButton(
                        tooltip: 'Chọn từ menu',
                        visualDensity: VisualDensity.compact,
                        onPressed: () => _pickProduct(i),
                        icon: Icon(
                          r.linkedId != null ? Icons.check_circle_outline : Icons.search,
                          size: 20,
                          color: r.linkedId != null ? Color(Brand.good) : null,
                        ),
                      ),
              ),
            ),
          ),
          const SizedBox(width: 6),
          SizedBox(
            width: 54,
            child: TextField(
              controller: r.qty,
              readOnly: _itemsLocked,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: const InputDecoration(labelText: 'SL', border: border, isDense: true),
            ),
          ),
          const SizedBox(width: 6),
          SizedBox(
            width: 84,
            child: _order
                ? TextField(
                    controller: r.price,
                    keyboardType: TextInputType.number,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    decoration: const InputDecoration(labelText: 'Giá', suffixText: 'k', border: border, isDense: true),
                  )
                : TextField(
                    controller: r.unit,
                    readOnly: _itemsLocked || _menuOnly,
                    decoration: InputDecoration(
                      labelText: 'ĐVT',
                      border: border,
                      isDense: true,
                      suffixIconConstraints: const BoxConstraints(minWidth: 24, minHeight: 24),
                      suffixIcon: _itemsLocked || _menuOnly
                          ? null
                          : PopupMenuButton<String>(
                              padding: EdgeInsets.zero,
                              icon: const Icon(Icons.arrow_drop_down, size: 20),
                              onSelected: (u) => setState(() => r.unit.text = u),
                              itemBuilder: (_) => [
                                for (final u in unitSuggestions) PopupMenuItem(value: u, child: Text(u)),
                              ],
                            ),
                    ),
                  ),
          ),
          IconButton(
            visualDensity: VisualDensity.compact,
            onPressed: _items.length == 1 || _itemsLocked ? null : () => setState(() => _items.removeAt(i).dispose()),
            icon: const Icon(Icons.remove_circle_outline),
          ),
        ],
      ),
    );
  }
}

class _Label extends StatelessWidget {
  const _Label(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 18, bottom: 8),
    child: Text(text, style: const TextStyle(fontWeight: FontWeight.w600)),
  );
}
