import 'package:flutter/material.dart';

import '../../config.dart';

import 'package:intl/intl.dart';

import '../../session.dart';
import 'hr_common.dart';

// Lịch làm 3 tuần tới (ca quản lý đã xếp / ca mặc định, ngày lễ, ngày nghỉ có đơn). Server: GET /api/hr/me/schedule.

class ScheduleScreen extends StatefulWidget {
  const ScheduleScreen({super.key});

  @override
  State<ScheduleScreen> createState() => _ScheduleScreenState();
}

class _ScheduleScreenState extends State<ScheduleScreen> {
  List<Map<String, dynamic>>? _days;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final d = await AppScope.of(context).api.get('/api/hr/me/schedule', query: {'days': '21'});
      if (!mounted) return;
      setState(() {
        _days = [for (final x in (d['days'] as List? ?? const [])) (x as Map).cast<String, dynamic>()];
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = hrApiError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(backgroundColor: Colors.white, appBar: hrAppBar('Lịch làm'), body: _body());
  }

  Widget _body() {
    if (_error != null && _days == null) return hrErrorView(_error!, _load);
    if (_days == null) return const Center(child: CircularProgressIndicator());
    final wd = DateFormat('EEE', 'vi');
    final today = hrYmd.format(DateTime.now());
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        padding: const EdgeInsets.symmetric(vertical: 8),
        itemCount: _days!.length + 1,
        separatorBuilder: (_, _) => const Divider(height: 1),
        itemBuilder: (context, i) {
          if (i == _days!.length) {
            return const Padding(
              padding: EdgeInsets.all(16),
              child: Text(
                'Ca in đậm = quản lý đã xếp. Ca mờ = ca mặc định. Muốn đổi ca: gửi đơn Đổi ca ở mục Đơn từ.',
                style: TextStyle(color: Color(Brand.muted), fontSize: 12),
              ),
            );
          }
          final day = _days![i];
          final date = DateTime.tryParse('${day['date']}');
          final shifts = [for (final x in (day['shifts'] as List? ?? const [])) (x as Map).cast<String, dynamic>()];
          final scheduled = day['scheduled'] == true;
          final holiday = day['holiday'];
          final leave = (day['leave'] as Map?)?.cast<String, dynamic>();
          final isToday = day['date'] == today;
          return Container(
            color: isToday ? const Color(Brand.orangeBg) : null,
            child: ListTile(
              leading: SizedBox(
                width: 48,
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      date == null ? '' : wd.format(date),
                      style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
                    ),
                    Text(date == null ? '' : hrDm.format(date), style: const TextStyle(fontWeight: FontWeight.w700)),
                  ],
                ),
              ),
              title: Wrap(
                spacing: 6,
                runSpacing: 4,
                children: [
                  if (shifts.isEmpty)
                    Text(
                      'Nghỉ',
                      style: TextStyle(
                        color: scheduled ? Color(Brand.brown) : Color(Brand.faint),
                        fontWeight: scheduled ? FontWeight.w600 : null,
                      ),
                    ),
                  for (final s in shifts)
                    Text(
                      s['Kind'] == 'flex' ? '${s['Name']}' : '${s['Name']} ${s['StartTime']}–${s['EndTime']}',
                      style: TextStyle(
                        fontWeight: scheduled ? FontWeight.w700 : FontWeight.normal,
                        color: scheduled ? Color(Brand.brown) : Color(Brand.muted),
                      ),
                    ),
                ],
              ),
              subtitle: holiday != null || leave != null
                  ? Text(
                      [
                        if (holiday != null) 'Lễ: $holiday',
                        if (leave != null) '${leave['label']}${leave['halfDay'] == true ? ' (nửa ngày)' : ''}',
                      ].join(' · '),
                      style: TextStyle(color: holiday != null ? Color(Brand.danger) : hrBrand),
                    )
                  : null,
            ),
          );
        },
      ),
    );
  }
}
