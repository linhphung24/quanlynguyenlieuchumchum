import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api.dart';
import '../config.dart';
import '../features/delivery/call_ship_screen.dart';
import '../models.dart';
import '../session.dart';
import 'create_task_screen.dart';
import 'people_picker.dart';
import 'step_screen.dart';
import 'stocktake_review.dart';
import 'task_extras.dart';
import 'unit_labels.dart';
import 'violations_screen.dart';
import 'widgets.dart';

class TaskDetailScreen extends StatefulWidget {
  const TaskDetailScreen({super.key, required this.taskId, this.initial});
  final int taskId;
  final ProductionTask? initial;

  @override
  State<TaskDetailScreen> createState() => _TaskDetailScreenState();
}

class _TaskDetailScreenState extends State<TaskDetailScreen> {
  ProductionTask? _task;
  List<TaskComment> _comments = const [];
  List<TaskUnit> _units = const [];

  /// Tăng để khối Vi phạm tải lại (ghi vi phạm từ khung kiểm kê lệch)
  int _violationsVersion = 0;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _task = widget.initial;
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final api = AppScope.of(context).api;
    try {
      final d = await api.get('/api/production/tasks/${widget.taskId}');
      if (mounted) {
        setState(() {
          _task = ProductionTask((d['task'] as Map).cast<String, dynamic>());
          _units = TaskUnit.listOf(d['units']);
          _error = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    }
    await _loadComments();
  }

  Future<void> _loadComments() async {
    try {
      final d = await AppScope.of(context).api.get('/api/production/tasks/${widget.taskId}/comments');
      if (!mounted) return;
      setState(
        () => _comments = ((d['comments'] as List?) ?? const [])
            .map((e) => TaskComment((e as Map).cast<String, dynamic>()))
            .toList(),
      );
    } catch (_) {}
  }

  /// Phần con (checklist, ảnh mẫu) đổi việc → cập nhật + tải lại nhật ký.
  void _taskChanged(ProductionTask t) {
    setState(() => _task = t);
    _loadComments();
  }

  Future<void> _action(String action, {String? success}) async {
    setState(() => _busy = true);
    try {
      final d = await AppScope.of(context).api
          .patch('/api/production/tasks/${widget.taskId}', data: {'action': action});
      if (!mounted) return;
      setState(() => _task = ProductionTask((d['task'] as Map).cast<String, dynamic>()));
      if (success != null) showSnack(context, success);
      _loadComments();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
      _load();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Báo cáo lệch khi nhận hàng chuyển: chi tiết + quản lý chọn cách xử lý.
  Widget _discrepancyBox(ProductionTask t) {
    final d = t.discrepancy!;
    final r = d.resolved;
    final canResolve = r == null && AppScope.of(context).canAssign;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: r == null ? Color(Brand.dangerBgLight) : Color(Brand.goodBg),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: r == null ? Color(Brand.dangerSoft) : Color(Brand.goodSoft)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            r == null ? 'BÁO CÁO LỆCH, chờ quản lý xử lý' : 'Báo cáo lệch đã xử lý',
            style: TextStyle(fontWeight: FontWeight.w800, color: r == null ? Color(Brand.danger) : Color(Brand.good)),
          ),
          const SizedBox(height: 6),
          for (final l in d.lines)
            Text(
              '${l['name']}: gửi ${fmtQty(l['sent'] as num? ?? 0)} → nhận ${fmtQty(l['received'] as num? ?? 0)}'
              '${(l['unit'] ?? '').toString().isEmpty ? '' : ' ${l['unit']}'}',
            ),
          if (d.note.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text('Lý do: ${d.note}')),
          Text('Báo bởi ${d.reportedBy}', style: const TextStyle(fontSize: 12, color: Color(Brand.muted))),
          if (r != null) ...[
            const Divider(),
            if (r['shortage'] != null) Text('Phần thiếu: ${shortageLabels[r['shortage']] ?? r['shortage']}'),
            if (r['surplus'] != null) Text('Phần thừa: ${surplusLabels[r['surplus']] ?? r['surplus']}'),
            if ('${r['note'] ?? ''}'.isNotEmpty) Text('Ghi chú: ${r['note']}'),
            Text('Xử lý bởi ${r['by'] ?? ''}', style: const TextStyle(fontSize: 12, color: Color(Brand.muted))),
          ],
          if (canResolve)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: FilledButton.icon(
                onPressed: _busy ? null : () => _resolveDiscrepancy(d),
                icon: const Icon(Icons.rule),
                label: const Text('Xử lý lệch'),
              ),
            ),
        ],
      ),
    );
  }

  Future<void> _resolveDiscrepancy(TransferDiscrepancy d) async {
    String? shortage = d.hasShortage ? 'loss' : null;
    String? surplus = d.hasSurplus ? 'dest' : null;
    final note = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => StatefulBuilder(
        builder: (c, set) => AlertDialog(
          title: const Text('Xử lý báo cáo lệch'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (d.hasShortage) ...[
                  const Text('Phần nhận THIẾU', style: TextStyle(fontWeight: FontWeight.w700)),
                  RadioGroup<String>(
                    groupValue: shortage,
                    onChanged: (v) => set(() => shortage = v),
                    child: Column(
                      children: [
                        for (final e in shortageLabels.entries)
                          RadioListTile<String>(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            value: e.key,
                            title: Text(e.value),
                          ),
                      ],
                    ),
                  ),
                ],
                if (d.hasSurplus) ...[
                  const Text('Phần nhận THỪA', style: TextStyle(fontWeight: FontWeight.w700)),
                  RadioGroup<String>(
                    groupValue: surplus,
                    onChanged: (v) => set(() => surplus = v),
                    child: Column(
                      children: [
                        for (final e in surplusLabels.entries)
                          RadioListTile<String>(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            value: e.key,
                            title: Text(e.value),
                          ),
                      ],
                    ),
                  ),
                ],
                TextField(
                  controller: note,
                  minLines: 1,
                  maxLines: 3,
                  decoration: const InputDecoration(labelText: 'Ghi chú xử lý'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Đóng')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Xác nhận xử lý')),
          ],
        ),
      ),
    );
    final text = note.text.trim();
    note.dispose();
    if (ok != true || !mounted) return;
    setState(() => _busy = true);
    try {
      final res = await AppScope.of(context).api.patch(
        '/api/production/tasks/${widget.taskId}',
        data: {'action': 'resolve_discrepancy', 'shortage': ?shortage, 'surplus': ?surplus, 'note': text},
      );
      if (!mounted) return;
      setState(() => _task = ProductionTask((res['task'] as Map).cast<String, dynamic>()));
      showSnack(context, 'Đã xử lý báo cáo lệch');
      _loadComments();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _changeHelpers() async {
    final t = _task!;
    final r = await pickPeople(context, title: 'Người hỗ trợ', selected: t.helpers, workersOnly: true);
    if (r == null || !mounted) return;
    setState(() => _busy = true);
    try {
      final d = await AppScope.of(context).api
          .patch('/api/production/tasks/${t.id}', data: {'action': 'update', 'helpers': r});
      if (!mounted) return;
      setState(() => _task = ProductionTask((d['task'] as Map).cast<String, dynamic>()));
      showSnack(context, 'Đã cập nhật người hỗ trợ');
      _loadComments();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _reviewed(ProductionTask t) {
    setState(() {
      _task = t;
      _violationsVersion++;
    });
    _loadComments();
  }

  /// Quản lý đổi mức ưu tiên (server yêu cầu quyền giao việc).
  Future<void> _changePriority() async {
    final t = _task!;
    final p = await showModalBottomSheet<int>(
      context: context,
      builder: (c) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Padding(
              padding: EdgeInsets.all(16),
              child: Text('Mức ưu tiên', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
            ),
            for (final v in [3, 2, 1, 0])
              ListTile(
                leading: PriorityChip(v, showNormal: true),
                trailing: v == t.priority ? const Icon(Icons.check, color: Color(Brand.orange)) : null,
                onTap: () => Navigator.pop(c, v),
              ),
          ],
        ),
      ),
    );
    if (p == null || p == t.priority || !mounted) return;
    setState(() => _busy = true);
    try {
      final d = await AppScope.of(context).api
          .patch('/api/production/tasks/${widget.taskId}', data: {'action': 'update', 'priority': p});
      if (!mounted) return;
      setState(() => _task = ProductionTask((d['task'] as Map).cast<String, dynamic>()));
      showSnack(context, 'Đã đổi ưu tiên: ${priorityLabels[p]}');
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Làm bước quy trình (bước cần ảnh mở màn chụp ảnh).
  Future<void> _runStep(WorkflowStep step) async {
    final t = _task!;
    setState(() => _busy = true);
    try {
      final updated = await runWorkflowStep(context, t, step);
      if (updated != null && mounted) {
        setState(() => _task = updated);
        _load(); // tải lại nhật ký + ảnh bánh / mã tem vừa tạo
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _confirmUndo() async {
    final t = _task!;
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Hoàn tác bước "${t.currentStepLabel}"?'),
        content: const Text('Việc lùi về bước trước. Phát sinh kho thành phẩm của bước này (nếu có) sẽ bị xoá.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Không')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Hoàn tác')),
        ],
      ),
    );
    if (ok == true) _action('undo', success: 'Đã hoàn tác 1 bước');
  }

  /// Quản lý sửa thông tin việc / đơn (màn Lên việc ở chế độ sửa).
  Future<void> _edit() async {
    final t = _task!;
    final r = await Navigator.of(context)
        .push<Object?>(MaterialPageRoute(builder: (_) => CreateTaskScreen(task: t), fullscreenDialog: true));
    if (!mounted || r == null) return;
    if (r is ProductionTask) setState(() => _task = r);
    _load();
  }

  bool _canEdit(ProductionTask t, Session s) =>
      s.canAssign && t.status != 'cancelled' && !t.isTransfer && !(t.isOrder && t.isFinished);

  Future<void> _confirmCancel() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Huỷ công việc này?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Không')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Color(Brand.danger)),
            onPressed: () => Navigator.pop(c, true),
            child: const Text('Huỷ việc'),
          ),
        ],
      ),
    );
    if (ok == true) _action('cancel', success: 'Đã huỷ công việc');
  }

  @override
  Widget build(BuildContext context) {
    final t = _task;
    final session = AppScope.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(t?.code ?? 'Công việc'),
        actions: [
          if (t != null && _canEdit(t, session))
            IconButton(
              tooltip: 'Sửa thông tin',
              onPressed: _busy ? null : _edit,
              icon: const Icon(Icons.edit_outlined),
            ),
          if (t != null && !t.isOrder && t.isOpen && session.canAssign)
            IconButton(
              tooltip: 'Huỷ việc',
              onPressed: _busy ? null : _confirmCancel,
              icon: const Icon(Icons.delete_outline),
            ),
          if (t != null &&
              session.canAssign &&
              t.stepIndex >= 0 &&
              t.status != 'cancelled' &&
              t.stocktakeReview == null)
            PopupMenuButton<String>(
              onSelected: (_) => _confirmUndo(),
              itemBuilder: (_) => [PopupMenuItem(value: 'undo', child: Text('Hoàn tác bước "${t.currentStepLabel}"'))],
            ),
        ],
      ),
      body: t == null
          ? Center(child: _error != null ? Text(_error!) : const CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(padding: const EdgeInsets.fromLTRB(16, 12, 16, 120), children: _body(t, session)),
            ),
      bottomNavigationBar: t == null ? null : _actions(t),
    );
  }

  List<Widget> _body(ProductionTask t, Session session) {
    final api = session.api;
    return [
      Row(
        children: [
          KindChip(t),
          const SizedBox(width: 8),
          InkWell(
            borderRadius: BorderRadius.circular(20),
            onTap: session.canAssign && t.isOpen && !_busy ? _changePriority : null,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                PriorityChip(t.priority, showNormal: true),
                if (session.canAssign && t.isOpen)
                  const Icon(Icons.arrow_drop_down, size: 18, color: Color(Brand.muted)),
              ],
            ),
          ),
          const Spacer(),
          StatusChip(t),
        ],
      ),
      const SizedBox(height: 8),
      Text(
        t.title,
        style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: Color(Brand.brown)),
      ),
      const SizedBox(height: 12),
      _InfoRow(
        icon: Icons.schedule,
        text: t.dueAt == null ? 'Chưa hẹn giờ' : '${fmtDue(t.dueAt)}  ·  ${fmtCountdown(t.dueAt)}',
        color: t.overdue ? Color(Brand.danger) : null,
        bold: true,
      ),
      if ((t.isOrder || t.isWholesale) && t.customerName != null)
        _InfoRow(
          icon: Icons.person_outline,
          text: '${t.customerName}${t.phone != null ? '  ·  ${t.phone}' : ''}',
          onLongPress: t.phone == null
              ? null
              : () {
                  Clipboard.setData(ClipboardData(text: t.phone!));
                  showSnack(context, 'Đã chép số điện thoại');
                },
        ),
      if (t.isOrder || t.isWholesale)
        _InfoRow(
          icon: t.isShip ? Icons.local_shipping_outlined : Icons.storefront_outlined,
          text: t.isShip ? 'Đi ship${(t.address ?? '').isNotEmpty ? ' · ${t.address}' : ''}' : 'Khách lấy tại cửa hàng',
        ),
      if (t.isTransfer)
        _InfoRow(
          icon: Icons.local_shipping_outlined,
          text: '${t.fromStoreName.isEmpty ? '?' : t.fromStoreName}  →  ${t.storeName.isEmpty ? '?' : t.storeName}',
          bold: true,
        )
      else if (t.storeName.isNotEmpty && AppScope.of(context).stores.length > 1)
        _InfoRow(icon: Icons.storefront_outlined, text: 'Cửa hàng: ${t.storeName}', color: Color(Brand.muted)),
      if (t.assignedTo != null) _InfoRow(icon: Icons.badge_outlined, text: 'Người làm: ${t.assignedTo}'),
      if (t.assignedGroupName != null) _InfoRow(icon: Icons.groups_outlined, text: 'Nhóm: ${t.assignedGroupName}'),
      if (t.helpers.isNotEmpty) _InfoRow(icon: Icons.group_add_outlined, text: 'Hỗ trợ: ${t.helpers.join(', ')}'),
      if (AppScope.of(context).canAssign && !t.isFinished && t.status != 'cancelled')
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: _busy ? null : _changeHelpers,
            icon: const Icon(Icons.person_add_alt, size: 18),
            label: Text(t.helpers.isEmpty ? 'Gọi người hỗ trợ' : 'Đổi người hỗ trợ'),
          ),
        ),
      if (t.createdBy.isNotEmpty)
        _InfoRow(
          icon: Icons.person_add_alt_outlined,
          text: 'Tạo bởi ${t.createdBy}${t.createdAt != null ? ' · ${fmtDateTime(t.createdAt)}' : ''}',
          color: Color(Brand.muted),
        ),
      if (t.editedBy != null)
        _InfoRow(
          icon: Icons.edit_note,
          text: 'Sửa lần cuối: ${t.editedBy}${t.editedAt != null ? ' · ${fmtDateTime(t.editedAt)}' : ''}',
          color: Color(Brand.muted),
        ),
      if (t.items.isNotEmpty) ...[
        _Heading(
          t.isMaterial
              ? 'Nguyên liệu gọi'
              : t.isStocktake
              ? 'Kiểm kê (số trái = theo dữ liệu)'
              : t.isTransfer
              ? 'Hàng chuyển (số trái = số gửi)'
              : 'Sản phẩm',
        ),
        ...t.items.map(
          (i) => Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  constraints: const BoxConstraints(minWidth: 44),
                  padding: const EdgeInsets.symmetric(vertical: 2, horizontal: 6),
                  decoration: BoxDecoration(color: const Color(Brand.cream), borderRadius: BorderRadius.circular(6)),
                  alignment: Alignment.center,
                  child: Text(
                    '${fmtQty(i.qty)}${(i.unit ?? '').isEmpty ? '' : ' ${i.unit}'}',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(i.name, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w500)),
                      if (i.note != null && i.note!.isNotEmpty)
                        Text(i.note!, style: const TextStyle(color: Color(Brand.muted))),
                      if ((t.isMaterial || t.isTransfer) && i.receivedQty != null)
                        Text(
                          'Thực nhận ${fmtQty(i.receivedQty!)}${(i.unit ?? '').isEmpty ? '' : ' ${i.unit}'}',
                          style: TextStyle(
                            fontWeight: FontWeight.w600,
                            color: i.receivedQty != i.qty ? Color(Brand.warn) : Color(Brand.good),
                          ),
                        ),
                      if (t.isStocktake)
                        Text(
                          i.countedQty == null
                              ? 'Chưa kiểm'
                              : 'Thực tế ${fmtQty(i.countedQty!)}'
                                    '${i.countedQty == i.qty ? ' · Khớp' : ' · lệch ${i.countedQty! > i.qty ? '+' : ''}${fmtQty(i.countedQty! - i.qty)}'}',
                          style: TextStyle(
                            fontWeight: FontWeight.w600,
                            color: i.countedQty == null
                                ? Color(Brand.muted)
                                : (i.countedQty == i.qty ? Color(Brand.good) : Color(Brand.danger)),
                          ),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
      if (t.detail.isNotEmpty) ...[
        const _Heading('Nội dung'),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: Color(Brand.line)),
          ),
          child: SelectableText(t.detail, style: const TextStyle(height: 1.45)),
        ),
      ],
      if (t.isMaterial && (t.invoiceCode != null || t.invoiceError != null)) ...[
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: t.invoiceError != null && t.invoiceCode == null
                ? Color(Brand.dangerBgLight)
                : const Color(Brand.cream),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Text(
            t.invoiceCode != null
                ? 'Phiếu xuất kho ${t.invoiceCode}, ${t.invoiceStatus == 'approved'
                      ? 'kế toán đã duyệt'
                      : t.invoiceStatus == 'rejected'
                      ? 'kế toán từ chối'
                      : t.invoiceStatus == null
                      ? 'phiếu đã bị xoá'
                      : 'chờ kế toán duyệt'}'
                : 'Chưa lập được phiếu xuất kho: ${t.invoiceError}, báo quản lý lập lại trên web',
            style: const TextStyle(fontWeight: FontWeight.w500),
          ),
        ),
      ],
      if (t.isTransfer && t.discrepancy != null) ...[const SizedBox(height: 12), _discrepancyBox(t)],
      StocktakeReviewBox(task: t, onChanged: _reviewed),
      if (_units.isNotEmpty) UnitLabelsSection(units: _units, title: '${t.code} · ${t.title}'),
      RefPhotosSection(task: t, onChanged: _taskChanged),
      ChecklistSection(task: t, onChanged: _taskChanged),
      ..._workflow(t, api),
      if ((t.isOrder || t.isWholesale) && t.isShip && t.status != 'cancelled') ...[
        const _Heading('Giao hàng qua hãng (Ahamove / Lalamove)'),
        if (t.ship != null) ShipStatusBox(task: t, onChanged: () => _load()),
        if (t.canCallShip)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: FilledButton.tonalIcon(
              onPressed: () async {
                if (await openCallShip(context, t)) _load();
              },
              icon: const Icon(Icons.local_shipping_outlined),
              label: Text(t.ship == null ? 'Gọi ship' : 'Gọi ship lại'),
            ),
          )
        else if (t.ship == null && !t.isFinished)
          const Padding(
            padding: EdgeInsets.only(top: 4),
            child: Text(
              'Gọi ship được khi bánh đã xong (bước "Đã xong" trở đi).',
              style: TextStyle(color: Color(Brand.muted)),
            ),
          ),
      ],
      if (t.photos.isNotEmpty) ...[
        const _Heading('Ảnh thành phẩm'),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: t.photos.map((p) => NetPhoto(url: api.absoluteUrl(p.url), size: 104)).toList(),
        ),
      ],
      if ((t.isOrder || (t.isWholesale && (t.customerNotifiedAt != null || t.notifyError != null))) &&
          t.completedAt != null) ...[
        const SizedBox(height: 12),
        _notifyBox(t),
      ],
      ViolationsSection(key: ValueKey('vio-${t.id}-$_violationsVersion'), task: t),
      CommentsSection(taskId: t.id, comments: _comments, onChanged: _loadComments),
    ];
  }

  Widget _notifyBox(ProductionTask t) {
    final ok = t.notifyError == null && t.customerNotifiedAt != null;
    final color = ok ? Color(Brand.good) : Color(Brand.danger);
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.06),
        border: Border.all(color: color.withValues(alpha: 0.35)),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(ok ? Icons.mark_chat_read_outlined : Icons.error_outline, color: color, size: 20),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  ok ? 'Đã gửi ảnh cho khách lúc ${fmtDateTime(t.customerNotifiedAt)}' : 'Chưa gửi được ảnh cho khách',
                  style: TextStyle(color: color, fontWeight: FontWeight.w600),
                ),
              ),
            ],
          ),
          if (!ok && t.notifyError != null) ...[
            const SizedBox(height: 6),
            Text(t.notifyError!, style: const TextStyle(fontSize: 13)),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: _busy ? null : () => _action('resend', success: 'Đã gửi lại ảnh cho khách'),
              icon: const Icon(Icons.send_outlined, size: 18),
              label: const Text('Gửi lại cho khách'),
            ),
          ],
        ],
      ),
    );
  }

  /// Nút bước tiếp theo của quy trình. Bước kế được bỏ qua → hiện thêm bước sau nó.
  Widget? _actions(ProductionTask t) {
    final next = t.nextSteps;
    if (next.isEmpty) return null;
    final rights = AppScope.of(context).effectiveRights;
    return SafeArea(
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
        decoration: const BoxDecoration(
          color: Colors.white,
          border: Border(top: BorderSide(color: Color(Brand.line))),
        ),
        child: Row(
          children: [
            for (var i = 0; i < next.length && i < 3; i++) ...[
              if (i > 0) const SizedBox(width: 10),
              Expanded(
                flex: i == next.length - 1 ? 2 : 1,
                child: (i == next.length - 1 ? FilledButton.icon : OutlinedButton.icon)(
                  onPressed: _busy || !rights.canDo(next[i]) ? null : () => _runStep(next[i]),
                  style: ButtonStyle(minimumSize: WidgetStateProperty.all(const Size.fromHeight(50))),
                  icon: Icon(next[i].requirePhoto ? Icons.photo_camera_outlined : Icons.check),
                  label: Text(next[i].label, overflow: TextOverflow.ellipsis),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// Các bước của quy trình: đã làm (ai, lúc nào, ảnh, kho), bước tiếp theo, bước còn lại.
  List<Widget> _workflow(ProductionTask t, ApiClient api) {
    final steps = t.steps;
    if (steps.isEmpty) return const [];
    final log = {for (final e in t.stepLog) e.key: e};
    final nextKeys = t.nextSteps.map((s) => s.key).toSet();
    return [
      _Heading('Quy trình${t.workflowName != null ? ' · ${t.workflowName}' : ''}'),
      for (var i = 0; i < steps.length; i++)
        if (!steps[i].notApplicable)
          _StepTile(
            index: i,
            step: steps[i],
            done: i <= t.stepIndex,
            isNext: nextKeys.contains(steps[i].key),
            last: i == steps.length - 1,
            entry: log[steps[i].key],
            skipped: i <= t.stepIndex && log[steps[i].key] == null && t.stepLog.isNotEmpty,
            api: api,
          ),
    ];
  }
}

class _Heading extends StatelessWidget {
  const _Heading(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 18, bottom: 8),
    child: Text(
      text,
      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: Color(Brand.brown)),
    ),
  );
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.icon, required this.text, this.color, this.bold = false, this.onLongPress});
  final IconData icon;
  final String text;
  final Color? color;
  final bool bold;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context) => InkWell(
    onLongPress: onLongPress,
    child: Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        children: [
          Icon(icon, size: 18, color: color ?? Color(Brand.muted)),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              text,
              style: TextStyle(fontSize: 15, color: color, fontWeight: bold ? FontWeight.w600 : null),
            ),
          ),
        ],
      ),
    ),
  );
}

class _StepTile extends StatelessWidget {
  const _StepTile({
    required this.index,
    required this.step,
    required this.done,
    required this.isNext,
    required this.last,
    required this.api,
    this.entry,
    this.skipped = false,
  });
  final int index;
  final WorkflowStep step;
  final bool done;
  final bool isNext;
  final bool last;
  final bool skipped;
  final StepLogEntry? entry;
  final ApiClient api;

  @override
  Widget build(BuildContext context) {
    const orange = Color(Brand.orange);
    final e = entry;
    final circle = Container(
      width: 26,
      height: 26,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: done ? (skipped ? Color(Brand.line) : orange) : Colors.white,
        border: done ? null : Border.all(color: isNext ? orange : Color(Brand.faint), width: isNext ? 2 : 1),
      ),
      child: done && !skipped
          ? const Icon(Icons.check, size: 16, color: Colors.white)
          : Text(
              '${index + 1}',
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: isNext ? orange : Color(Brand.muted)),
            ),
    );
    final tags = <String>[
      if (step.requirePhoto) 'ảnh',
      if (step.stock == 'in') '+kho',
      if (step.stock == 'out') '−kho',
      if (step.optional && !done) 'có thể bỏ qua',
      if (skipped) 'đã bỏ qua',
    ];
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Column(
            children: [
              circle,
              if (!last)
                Expanded(child: Container(width: 2, color: done ? orange.withValues(alpha: 0.6) : Color(Brand.line))),
            ],
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(top: 3, bottom: last ? 0 : 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    step.label + (tags.isEmpty ? '' : '  ·  ${tags.join(' · ')}'),
                    style: TextStyle(
                      fontWeight: FontWeight.w600,
                      color: done ? Color(Brand.brown) : (isNext ? const Color(Brand.brown) : Color(Brand.muted)),
                    ),
                  ),
                  if (e != null)
                    Text(
                      '${e.by} · ${fmtDateTime(e.at)}${(e.note ?? '').isNotEmpty ? ' · ${e.note}' : ''}',
                      style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
                    )
                  else if (!done)
                    Text(
                      'Do ${actorLabels[step.actor] ?? step.actor} xác nhận${step.hint != null ? ' · ${step.hint}' : ''}',
                      style: const TextStyle(fontSize: 12, color: Color(Brand.faint)),
                    ),
                  if (e != null && e.stock.isNotEmpty)
                    Text(
                      'Kho thành phẩm: ${e.stock.join(', ')}',
                      style: TextStyle(fontSize: 12, color: Color(Brand.good)),
                    ),
                  if (e != null && e.photos.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: e.photos.map((p) => NetPhoto(url: api.absoluteUrl(p.url), size: 64)).toList(),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
