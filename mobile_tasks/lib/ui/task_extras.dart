import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../api.dart';
import '../config.dart';
import '../models.dart';
import '../session.dart';
import 'widgets.dart';

/// Phần thay Trello trong màn chi tiết việc: ảnh mẫu, checklist, bình luận + nhật ký hoạt động.

final _picker = ImagePicker();

/// Hỏi chụp ảnh / chọn từ thư viện. Trả danh sách ảnh (đã thu nhỏ 1600px).
Future<List<XFile>> pickPhotos(BuildContext context, {int max = 10}) async {
  final src = await showModalBottomSheet<ImageSource>(
    context: context,
    builder: (c) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(
            leading: const Icon(Icons.photo_camera_outlined),
            title: const Text('Chụp ảnh'),
            onTap: () => Navigator.pop(c, ImageSource.camera),
          ),
          ListTile(
            leading: const Icon(Icons.photo_library_outlined),
            title: const Text('Chọn từ thư viện'),
            onTap: () => Navigator.pop(c, ImageSource.gallery),
          ),
        ],
      ),
    ),
  );
  if (src == null) return [];
  try {
    if (src == ImageSource.camera) {
      final f = await _picker.pickImage(source: ImageSource.camera, maxWidth: 1600, maxHeight: 1600, imageQuality: 85);
      return f == null ? [] : [f];
    }
    if (max <= 1) {
      final f = await _picker.pickImage(source: ImageSource.gallery, maxWidth: 1600, maxHeight: 1600, imageQuality: 85);
      return f == null ? [] : [f];
    }
    final list = await _picker.pickMultiImage(maxWidth: 1600, maxHeight: 1600, imageQuality: 85, limit: max);
    return list.take(max).toList();
  } catch (e) {
    if (context.mounted) showSnack(context, 'Không mở được máy ảnh / thư viện: $e', error: true);
    return [];
  }
}

FormData photoForm(List<XFile> files, {Map<String, String> fields = const {}}) => FormData.fromMap({
  ...fields,
  'photos': [
    for (var i = 0; i < files.length; i++)
      xfilePart(files[i], filename: 'anh_${DateTime.now().millisecondsSinceEpoch}_$i.jpg'),
  ],
});

class SectionHeading extends StatelessWidget {
  const SectionHeading(this.text, {super.key, this.trailing});
  final String text;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 18, bottom: 6),
    child: Row(
      children: [
        Expanded(
          child: Text(
            text.toUpperCase(),
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w700,
              color: Color(Brand.muted),
              letterSpacing: 0.6,
            ),
          ),
        ),
        ?trailing,
      ],
    ),
  );
}

// ───────────────────────── Ảnh mẫu ─────────────────────────

class RefPhotosSection extends StatefulWidget {
  const RefPhotosSection({super.key, required this.task, required this.onChanged});
  final ProductionTask task;
  final ValueChanged<ProductionTask> onChanged;

  @override
  State<RefPhotosSection> createState() => _RefPhotosSectionState();
}

class _RefPhotosSectionState extends State<RefPhotosSection> {
  bool _uploading = false;

  Future<void> _add() async {
    final t = widget.task;
    final files = await pickPhotos(context, max: 10 - t.refPhotos.length);
    if (files.isEmpty || !mounted) return;
    setState(() => _uploading = true);
    try {
      final api = AppScope.of(context).api;
      await preloadFiles(files);
      final d = await api.postForm('/api/production/tasks/${t.id}/ref-photos', () => photoForm(files));
      widget.onChanged(ProductionTask((d['task'] as Map).cast<String, dynamic>()));
      if (mounted) showSnack(context, 'Đã thêm ảnh mẫu');
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  Future<void> _remove(TaskPhoto p) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Xoá ảnh mẫu này?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Không')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Xoá')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      final d = await AppScope.of(context).api
          .delete('/api/production/tasks/${widget.task.id}/ref-photos', query: {'photoId': p.id});
      widget.onChanged(ProductionTask((d['task'] as Map).cast<String, dynamic>()));
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.task;
    final session = AppScope.of(context);
    final canAdd = t.status != 'cancelled' && t.refPhotos.length < 10;
    if (t.refPhotos.isEmpty && !canAdd) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SectionHeading(
          'Ảnh mẫu',
          trailing: canAdd
              ? TextButton.icon(
                  onPressed: _uploading ? null : _add,
                  icon: _uploading
                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Icon(Icons.add_a_photo_outlined, size: 18),
                  label: const Text('Thêm'),
                )
              : null,
        ),
        if (t.refPhotos.isEmpty)
          const Text('Chưa có ảnh mẫu khách gửi', style: TextStyle(color: Color(Brand.muted)))
        else
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final p in t.refPhotos)
                GestureDetector(
                  onLongPress: session.canAssign ? () => _remove(p) : null,
                  child: NetPhoto(url: session.api.absoluteUrl(p.url), size: 104),
                ),
            ],
          ),
      ],
    );
  }
}

// ───────────────────────── Checklist ─────────────────────────

class ChecklistSection extends StatefulWidget {
  const ChecklistSection({super.key, required this.task, required this.onChanged});
  final ProductionTask task;
  final ValueChanged<ProductionTask> onChanged;

  @override
  State<ChecklistSection> createState() => _ChecklistSectionState();
}

class _ChecklistSectionState extends State<ChecklistSection> {
  final _ctl = TextEditingController();
  bool _busy = false;
  bool _adding = false;

  @override
  void dispose() {
    _ctl.dispose();
    super.dispose();
  }

  Future<void> _op(Map<String, dynamic> body) async {
    setState(() => _busy = true);
    try {
      final d = await AppScope.of(context).api
          .patch('/api/production/tasks/${widget.task.id}', data: {'action': 'checklist', ...body});
      widget.onChanged(ProductionTask((d['task'] as Map).cast<String, dynamic>()));
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _add() async {
    final text = _ctl.text.trim();
    if (text.isEmpty) return;
    _ctl.clear();
    await _op({'op': 'add', 'text': text});
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.task;
    final list = t.checklist;
    final editable = t.status != 'cancelled';
    if (list.isEmpty && !editable) return const SizedBox.shrink();
    final done = list.where((c) => c.done).length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SectionHeading(
          list.isEmpty ? 'Checklist' : 'Checklist · $done/${list.length}',
          trailing: editable && !_adding
              ? TextButton.icon(
                  onPressed: () => setState(() => _adding = true),
                  icon: const Icon(Icons.add, size: 18),
                  label: const Text('Thêm mục'),
                )
              : null,
        ),
        if (list.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: LinearProgressIndicator(
                value: done / list.length,
                minHeight: 5,
                backgroundColor: Colors.black12,
                color: Color(Brand.goodMid),
              ),
            ),
          ),
        for (final c in list)
          Dismissible(
            key: ValueKey('cl-${c.id}'),
            // Mục bắt buộc của quy trình không vuốt xoá được (quản lý xoá trên web)
            direction: editable && !c.required ? DismissDirection.endToStart : DismissDirection.none,
            background: Container(
              alignment: Alignment.centerRight,
              padding: const EdgeInsets.only(right: 16),
              color: Color(Brand.dangerBgLight),
              child: Icon(Icons.delete_outline, color: Color(Brand.danger)),
            ),
            confirmDismiss: (_) async {
              await _op({'op': 'remove', 'itemId': c.id});
              return false; // danh sách vẽ lại theo dữ liệu server
            },
            child: CheckboxListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              value: c.done,
              onChanged: !editable || _busy ? null : (v) => _op({'op': 'toggle', 'itemId': c.id, 'done': v ?? false}),
              title: Text(
                c.text,
                style: TextStyle(
                  fontSize: 15,
                  decoration: c.done ? TextDecoration.lineThrough : null,
                  color: c.done ? Color(Brand.muted) : null,
                ),
              ),
              subtitle: c.required || (c.done && c.doneBy != null)
                  ? Text(
                      [
                        if (c.required) 'Bắt buộc · ${c.stepLabel ?? c.stepKey}',
                        if (c.done && c.doneBy != null) c.doneBy!,
                      ].join(' · '),
                      style: TextStyle(fontSize: 12, color: c.required ? Color(Brand.warn) : null),
                    )
                  : null,
            ),
          ),
        if (_adding)
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _ctl,
                  autofocus: true,
                  textInputAction: TextInputAction.done,
                  decoration: const InputDecoration(hintText: 'Mục cần làm', isDense: true),
                  onSubmitted: (_) => _add(),
                ),
              ),
              IconButton(onPressed: _busy ? null : _add, icon: const Icon(Icons.check)),
              IconButton(
                onPressed: () => setState(() {
                  _adding = false;
                  _ctl.clear();
                }),
                icon: const Icon(Icons.close),
              ),
            ],
          ),
        if (list.isNotEmpty && editable)
          const Text('Vuốt sang trái để xoá mục', style: TextStyle(fontSize: 11, color: Color(Brand.faint))),
      ],
    );
  }
}

// ───────────────────────── Bình luận + hoạt động ─────────────────────────

class CommentsSection extends StatefulWidget {
  const CommentsSection({super.key, required this.taskId, required this.comments, required this.onChanged});
  final int taskId;
  final List<TaskComment> comments;
  final VoidCallback onChanged;

  @override
  State<CommentsSection> createState() => _CommentsSectionState();
}

class _CommentsSectionState extends State<CommentsSection> {
  final _ctl = TextEditingController();
  final List<XFile> _files = [];
  bool _sending = false;
  bool _showEvents = true;

  @override
  void dispose() {
    _ctl.dispose();
    super.dispose();
  }

  Future<void> _attach() async {
    final files = await pickPhotos(context, max: 10 - _files.length);
    if (files.isNotEmpty && mounted) setState(() => _files.addAll(files));
  }

  Future<void> _send() async {
    final text = _ctl.text.trim();
    if (text.isEmpty && _files.isEmpty) return;
    setState(() => _sending = true);
    final api = AppScope.of(context).api;
    try {
      final path = '/api/production/tasks/${widget.taskId}/comments';
      if (_files.isEmpty) {
        await api.post(path, data: {'body': text});
      } else {
        final files = List<XFile>.from(_files);
        await preloadFiles(files);
        await api.postForm(path, () => photoForm(files, fields: {'body': text}));
      }
      _ctl.clear();
      _files.clear();
      FocusManager.instance.primaryFocus?.unfocus();
      widget.onChanged();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _delete(TaskComment c) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Xoá bình luận này?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Không')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Xoá')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await AppScope.of(context).api
          .delete('/api/production/tasks/${widget.taskId}/comments', query: {'commentId': '${c.id}'});
      widget.onChanged();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = AppScope.of(context);
    final shown = _showEvents ? widget.comments : widget.comments.where((c) => !c.isEvent).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SectionHeading(
          'Bình luận & hoạt động',
          trailing: TextButton(
            onPressed: () => setState(() => _showEvents = !_showEvents),
            child: Text(_showEvents ? 'Ẩn hoạt động' : 'Hiện hoạt động'),
          ),
        ),
        Container(
          padding: const EdgeInsets.fromLTRB(12, 4, 4, 4),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: Colors.black12),
          ),
          child: Column(
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(
                    child: TextField(
                      controller: _ctl,
                      minLines: 1,
                      maxLines: 5,
                      textCapitalization: TextCapitalization.sentences,
                      decoration: const InputDecoration(hintText: 'Viết bình luận...', border: InputBorder.none),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Đính kèm ảnh',
                    onPressed: _sending || _files.length >= 10 ? null : _attach,
                    icon: const Icon(Icons.image_outlined),
                  ),
                  IconButton(
                    tooltip: 'Gửi',
                    onPressed: _sending ? null : _send,
                    icon: _sending
                        ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                        : const Icon(Icons.send, color: Color(Brand.orange)),
                  ),
                ],
              ),
              if (_files.isNotEmpty)
                SizedBox(
                  height: 64,
                  child: ListView(
                    scrollDirection: Axis.horizontal,
                    children: [
                      for (var i = 0; i < _files.length; i++)
                        Padding(
                          padding: const EdgeInsets.only(right: 6, bottom: 6),
                          child: Stack(
                            children: [
                              ClipRRect(
                                borderRadius: BorderRadius.circular(6),
                                child: xfileImage(_files[i], width: 58, height: 58, fit: BoxFit.cover),
                              ),
                              Positioned(
                                right: 0,
                                top: 0,
                                child: GestureDetector(
                                  onTap: () => setState(() => _files.removeAt(i)),
                                  child: const CircleAvatar(
                                    radius: 9,
                                    backgroundColor: Color(Brand.muted),
                                    child: Icon(Icons.close, size: 12, color: Colors.white),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        if (shown.isEmpty) const Text('Chưa có bình luận', style: TextStyle(color: Color(Brand.muted))),
        for (final c in shown)
          c.isEvent
              ? _EventRow(c: c, api: session.api)
              : _CommentRow(
                  c: c,
                  api: session.api,
                  onDelete: c.user == session.displayName || session.canAssign ? () => _delete(c) : null,
                ),
      ],
    );
  }
}

class _EventRow extends StatelessWidget {
  const _EventRow({required this.c, required this.api});
  final TaskComment c;
  final ApiClient api;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Padding(
          padding: EdgeInsets.only(top: 2),
          child: Icon(Icons.history, size: 15, color: Color(Brand.faint)),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text.rich(
                TextSpan(
                  style: const TextStyle(fontSize: 13, color: Color(Brand.muted)),
                  children: [
                    TextSpan(
                      text: c.user,
                      style: const TextStyle(fontWeight: FontWeight.w600, color: Colors.black87),
                    ),
                    TextSpan(text: ' ${c.body}'),
                    TextSpan(
                      text: '  ·  ${fmtDateTime(c.createdAt)}',
                      style: const TextStyle(fontSize: 12, color: Color(Brand.faint)),
                    ),
                  ],
                ),
              ),
              if (c.photos.isNotEmpty) ...[
                const SizedBox(height: 4),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [for (final p in c.photos) NetPhoto(url: api.absoluteUrl(p.url), size: 56)],
                ),
              ],
            ],
          ),
        ),
      ],
    ),
  );
}

class _CommentRow extends StatelessWidget {
  const _CommentRow({required this.c, required this.api, this.onDelete});
  final TaskComment c;
  final ApiClient api;
  final VoidCallback? onDelete;

  @override
  Widget build(BuildContext context) {
    final initial = c.user.trim().isEmpty ? '?' : c.user.trim().split(RegExp(r'\s+')).last[0].toUpperCase();
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          CircleAvatar(
            radius: 15,
            backgroundColor: const Color(Brand.cream),
            child: Text(
              initial,
              style: const TextStyle(color: Color(Brand.orange), fontWeight: FontWeight.w700, fontSize: 13),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: GestureDetector(
              onLongPress: onDelete,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(
                          text: c.user,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        TextSpan(
                          text: '  ${fmtDateTime(c.createdAt)}',
                          style: const TextStyle(fontSize: 12, color: Color(Brand.faint)),
                        ),
                      ],
                    ),
                  ),
                  if (c.body.isNotEmpty)
                    Container(
                      margin: const EdgeInsets.only(top: 3),
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: Colors.black12),
                      ),
                      child: SelectableText(c.body, style: const TextStyle(fontSize: 15, height: 1.35)),
                    ),
                  if (c.photos.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [for (final p in c.photos) NetPhoto(url: api.absoluteUrl(p.url), size: 84)],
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
