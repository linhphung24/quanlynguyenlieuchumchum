import 'package:flutter/material.dart';

import '../config.dart';

import 'package:intl/intl.dart';

import '../api.dart';
import '../models.dart';
import '../session.dart';
import 'task_detail_screen.dart';
import 'widgets.dart';

/// Số ngày app giữ việc đã hoàn thành. Xem lâu hơn: web → Công việc bếp → Đã hoàn thành.
const finishedKeepDays = 3;

/// Việc đã xong bước cuối quy trình trong [finishedKeepDays] ngày gần nhất (mới xong trước), nhóm theo ngày.
class FinishedTasksScreen extends StatefulWidget {
  const FinishedTasksScreen({super.key});

  @override
  State<FinishedTasksScreen> createState() => _FinishedTasksScreenState();
}

class _FinishedTasksScreenState extends State<FinishedTasksScreen> {
  List<ProductionTask> _tasks = [];
  bool _loading = true;
  String? _error;
  String _kind = '';
  bool _mine = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() => _loading = true);
    try {
      final d = await AppScope.of(context).api.get(
        '/api/production/tasks',
        query: {
          'status': 'finished',
          'days': '$finishedKeepDays',
          if (_kind.isNotEmpty) 'kind': _kind,
          if (_mine) 'mine': '1',
        },
      );
      if (!mounted) return;
      final cut = DateTime.now().subtract(const Duration(days: finishedKeepDays));
      final list =
          ((d['tasks'] as List?) ?? const [])
              .map((e) => ProductionTask((e as Map).cast<String, dynamic>()))
              // Server cũ chưa hiểu status=finished → lọc lại phía app
              .where((t) => t.isFinished && (t.finishedAt?.isAfter(cut) ?? false))
              .toList()
            ..sort((a, b) => b.finishedAt!.compareTo(a.finishedAt!));
      setState(() {
        _tasks = list;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _open(ProductionTask t) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => TaskDetailScreen(taskId: t.id, initial: t),
      ),
    );
    _load();
  }

  static String _dayLabel(DateTime d) {
    final now = DateTime.now();
    final diff = DateTime(d.year, d.month, d.day).difference(DateTime(now.year, now.month, now.day)).inDays;
    if (diff == 0) return 'Hôm nay';
    if (diff == -1) return 'Hôm qua';
    return DateFormat('EEEE dd/MM', 'vi').format(d);
  }

  @override
  Widget build(BuildContext context) {
    Widget chip(String label, String value) => Padding(
      padding: const EdgeInsets.only(right: 8),
      child: ChoiceChip(
        label: Text(label),
        selected: _kind == value,
        onSelected: (_) {
          setState(() => _kind = value);
          _load();
        },
      ),
    );
    final children = <Widget>[];
    String? lastDay;
    for (final t in _tasks) {
      final day = _dayLabel(t.finishedAt!);
      if (day != lastDay) {
        final n = _tasks.where((x) => _dayLabel(x.finishedAt!) == day).length;
        children.add(
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 4),
            child: Text(
              '$day · $n việc',
              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Color(Brand.muted)),
            ),
          ),
        );
        lastDay = day;
      }
      children.add(_FinishedCard(task: t, onTap: () => _open(t)));
    }

    return Scaffold(
      appBar: AppBar(
        title: const Text('Đã hoàn thành', style: TextStyle(fontWeight: FontWeight.w700)),
      ),
      body: Column(
        children: [
          Container(
            color: Colors.white,
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  chip('Tất cả', ''),
                  chip('Bánh đặt', 'order'),
                  chip('Bánh lẻ', 'retail'),
                  chip('Đơn sỉ', 'wholesale'),
                  chip('Bán sẵn', 'ready'),
                  chip('Hủy hàng', 'waste'),
                  chip('Gọi NVL', 'material'),
                  FilterChip(
                    label: const Text('Của tôi'),
                    selected: _mine,
                    onSelected: (v) {
                      setState(() => _mine = v);
                      _load();
                    },
                  ),
                ],
              ),
            ),
          ),
          Container(
            width: double.infinity,
            color: const Color(Brand.orangeBg),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            child: const Text(
              'App chỉ lưu việc hoàn thành trong $finishedKeepDays ngày gần nhất. Xem lâu hơn trên web: Công việc bếp > Đã hoàn thành.',
              style: TextStyle(fontSize: 12, color: Color(Brand.muted)),
            ),
          ),
          if (_error != null)
            MaterialBanner(
              content: Text(_error!),
              actions: [TextButton(onPressed: _load, child: const Text('Thử lại'))],
            ),
          Expanded(
            child: _loading && _tasks.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : RefreshIndicator(
                    onRefresh: _load,
                    child: _tasks.isEmpty
                        ? ListView(
                            children: const [
                              SizedBox(height: 120),
                              Icon(Icons.task_alt, size: 48, color: Color(Brand.faint)),
                              SizedBox(height: 12),
                              Text(
                                'Chưa có việc hoàn thành trong $finishedKeepDays ngày',
                                textAlign: TextAlign.center,
                                style: TextStyle(color: Color(Brand.muted)),
                              ),
                            ],
                          )
                        : ListView(padding: const EdgeInsets.only(bottom: 32), children: children),
                  ),
          ),
        ],
      ),
    );
  }
}

class _FinishedCard extends StatelessWidget {
  const _FinishedCard({required this.task, required this.onTap});
  final ProductionTask task;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = task;
    final items = t.items.map(fmtItem).join(' · ');
    final photo = t.photos.isNotEmpty ? t.photos.first : (t.refPhotos.isNotEmpty ? t.refPhotos.first : null);
    final thumb = photo == null ? null : AppScope.of(context).api.absoluteUrl(photo.url);
    final log = t.stepLog;
    final by = log.isNotEmpty ? log.last.by : (t.deliveredBy ?? t.receivedBy ?? t.completedBy ?? '');
    final lastLabel = log.isNotEmpty ? log.last.label : 'Hoàn thành';
    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
      elevation: 0,
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: const BorderSide(color: Color(Brand.line)),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        KindChip(t),
                        if (t.isShip) ...[
                          const SizedBox(width: 8),
                          const Icon(Icons.local_shipping_outlined, size: 14, color: Color(Brand.muted)),
                        ],
                        const Spacer(),
                        Icon(Icons.task_alt, size: 16, color: Color(Brand.good)),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(t.title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                    if (items.isNotEmpty) ...[
                      const SizedBox(height: 3),
                      Text(items, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
                    ],
                    const SizedBox(height: 6),
                    Text(
                      '$lastLabel ${fmtDateTime(t.finishedAt)}${by.isNotEmpty ? ' · $by' : ''}',
                      style: TextStyle(fontSize: 12, color: Color(Brand.good)),
                    ),
                  ],
                ),
              ),
              if (thumb != null) ...[const SizedBox(width: 10), NetPhoto(url: thumb, size: 64)],
            ],
          ),
        ),
      ),
    );
  }
}
