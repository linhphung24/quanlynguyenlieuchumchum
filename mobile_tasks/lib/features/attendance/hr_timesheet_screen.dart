import 'package:flutter/material.dart';

import '../../config.dart';

import 'package:intl/intl.dart';

import '../../fold.dart';
import '../../session.dart';
import '../sales/sales_format.dart';
import 'hr_common.dart';
import 'hr_requests_screen.dart';

// Bảng công (bố cục HappyTime): tab Của tôi / Nhân viên; khoảng ngày của tháng; ô Tổng công / Giờ làm / Làm thêm / Muộn-sớm;
// dòng Nghỉ phép · Không lương · Công tác...; bảng "Ngày công" (cột ngày cố định, cuộn ngang) và "Chấm công" (giờ vào – ra).
// Server: GET /api/hr/me/timesheet?month&userId, GET /api/hr/timesheet?month (bảng cả công ty), GET /api/hr/attendance?board=1.

class TimesheetScreen extends StatefulWidget {
  const TimesheetScreen({super.key});

  @override
  State<TimesheetScreen> createState() => _TimesheetScreenState();
}

class _TimesheetScreenState extends State<TimesheetScreen> {
  bool? _canBoard;

  @override
  Widget build(BuildContext context) {
    final mine = MyTimesheetView(onCanBoard: (v) => _canBoard == v ? null : setState(() => _canBoard = v));
    if (_canBoard != true) {
      return Scaffold(backgroundColor: hrBg, appBar: hrAppBar('Bảng công'), body: mine);
    }
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        backgroundColor: hrBg,
        appBar: hrAppBar('Bảng công', bottom: hrTabBar(const ['Của tôi', 'Nhân viên'])),
        body: TabBarView(children: [mine, const _CompanyView()]),
      ),
    );
  }
}

/// Bảng công 1 người. `userId` null = của tôi (có nút Tạo đơn).
class MyTimesheetView extends StatefulWidget {
  const MyTimesheetView({super.key, this.userId, this.initialMonth, this.onCanBoard});
  final int? userId;
  final DateTime? initialMonth;
  final ValueChanged<bool>? onCanBoard;

  @override
  State<MyTimesheetView> createState() => _MyTimesheetViewState();
}

class _MyTimesheetViewState extends State<MyTimesheetView> with AutomaticKeepAliveClientMixin {
  late DateTime _month = widget.initialMonth ?? DateTime(DateTime.now().year, DateTime.now().month);
  Map<String, dynamic>? _d;
  String? _error;
  bool _loading = false;
  bool _punchView = false;
  Map<String, dynamic>? _reqMeta;

  @override
  bool get wantKeepAlive => true;

  bool get _mine => widget.userId == null;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final d = await AppScope.of(context).api.get(
        '/api/hr/me/timesheet',
        query: {'month': DateFormat('yyyy-MM').format(_month), if (widget.userId != null) 'userId': '${widget.userId}'},
      );
      if (!mounted) return;
      setState(() {
        _d = (d as Map).cast<String, dynamic>();
        _error = null;
      });
      widget.onCanBoard?.call(_d?['canBoard'] == true);
    } catch (e) {
      if (mounted) setState(() => _error = hrApiError(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _setMonth(DateTime m) {
    setState(() {
      _month = DateTime(m.year, m.month);
      _d = null;
    });
    _load();
  }

  Future<void> _createRequest({DateTime? date}) async {
    final api = AppScope.of(context).api;
    try {
      _reqMeta ??= ((await api.get('/api/hr/requests')) as Map).cast<String, dynamic>();
    } catch (e) {
      if (mounted) showSnackErr(context, hrApiError(e));
      return;
    }
    if (!mounted) return;
    final ok = await startCreateRequest(context, meta: _reqMeta!, date: date);
    if (ok == true) {
      _reqMeta = null;
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final d = _d;
    final first = DateTime(_month.year, _month.month);
    final last = DateTime(_month.year, _month.month + 1, 0);
    final body = RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.only(bottom: 96),
        children: [
          // Khoảng ngày + chọn tháng
          Container(
            color: Colors.white,
            padding: const EdgeInsets.fromLTRB(4, 4, 8, 4),
            child: Row(
              children: [
                IconButton(
                  icon: const Icon(Icons.chevron_left),
                  onPressed: () => _setMonth(DateTime(_month.year, _month.month - 1)),
                ),
                Expanded(
                  child: Text(
                    '${hrDmy.format(first)}  →  ${hrDmy.format(last)}',
                    style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: Color(Brand.brown)),
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.chevron_right),
                  onPressed: () => _setMonth(DateTime(_month.year, _month.month + 1)),
                ),
                IconButton(
                  icon: const Icon(Icons.calendar_month_outlined),
                  onPressed: () async {
                    final m = await pickMonth(context, _month);
                    if (m != null) _setMonth(m);
                  },
                ),
              ],
            ),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.all(16),
              child: Text(_error!, style: TextStyle(color: Color(Brand.danger))),
            ),
          if (d == null && _error == null)
            const Padding(
              padding: EdgeInsets.all(40),
              child: Center(child: CircularProgressIndicator()),
            ),
          if (d != null && d['row'] == null) const HrEmpty('Chưa được thiết lập chấm công', icon: Icons.fingerprint),
          if (d != null && d['row'] != null) ..._content(d),
        ],
      ),
    );
    if (!_mine) return body;
    return Scaffold(
      backgroundColor: hrBg,
      body: body,
      floatingActionButton: FloatingActionButton.extended(
        foregroundColor: Colors.white,
        onPressed: () => _createRequest(),
        icon: const Icon(Icons.add),
        label: const Text('Tạo đơn', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
      ),
    );
  }

  List<Widget> _content(Map<String, dynamic> d) {
    final row = (d['row'] as Map).cast<String, dynamic>();
    final t = (row['totals'] as Map?)?.cast<String, dynamic>() ?? const {};
    final days = hrList(row['days']);
    final std = asNum(d['standardDays']);
    final units = asNum(t['units']) + asNum(t['paidLeave']) + asNum(t['business']);
    final hourly = row['EmploymentType'] == 'parttime';
    final requests = hrList(d['requests']);
    final punches = hrList(d['punches']);
    return [
      if (!_mine)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
          child: Text(
            '${row['Name']}${'${row['Department'] ?? ''}'.isEmpty ? '' : ' · ${row['Department']}'}',
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
          ),
        ),
      if (d['locked'] == true)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
          child: Row(
            children: [
              Icon(Icons.lock_outline, size: 16, color: Color(Brand.good)),
              const SizedBox(width: 6),
              Text('Bảng công tháng này đã khoá', style: TextStyle(color: Color(Brand.good))),
            ],
          ),
        ),
      SizedBox(
        height: 126,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
          children: [
            _KpiCard(
              color: Colors.white,
              title: hourly ? 'Tổng giờ tính lương' : 'Tổng công ghi nhận',
              value: hourly ? hrHours(hrInt(t['roundedMinutes'])) : hrNum(units),
              unit: hourly ? 'giờ' : null,
              sub: hourly ? null : '/${hrNum(std)}',
            ),
            _KpiCard(color: Colors.white, title: 'Tổng số giờ làm', value: hrHours(hrInt(t['minutes'])), unit: 'giờ'),
            _KpiCard(
              color: Colors.white,
              title: 'Tổng giờ làm thêm',
              value: hrHours(hrInt(t['otMinutes'])),
              unit: 'giờ',
            ),
            _KpiCard(
              color: hrInt(t['lateCount']) + hrInt(t['earlyCount']) > 0 ? const Color(Brand.dangerBg) : Colors.white,
              title: 'Đi muộn / về sớm',
              value: '${hrInt(t['lateCount']) + hrInt(t['earlyCount'])}',
              unit: 'lần',
              sub: '${hrInt(t['lateMinutes']) + hrInt(t['earlyMinutes'])} phút',
            ),
          ],
        ),
      ),
      const SizedBox(height: 14),
      Container(
        color: Colors.white,
        height: 84,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(vertical: 12),
          children: [
            _MiniStat('Nghỉ phép', '${hrNum(asNum(t['paidLeave']))} công'),
            _MiniStat('Nghỉ không lương', '${hrNum(asNum(t['unpaidLeave']))} công'),
            _MiniStat('Công tác', '${hrNum(asNum(t['business']))} công'),
            _MiniStat('Nghỉ lễ', '${hrNum(asNum(t['holidayPaidDays']))} công'),
            _MiniStat('Vắng', '${hrInt(t['absent'])} ngày', alert: hrInt(t['absent']) > 0),
            _MiniStat('Quên chấm ra', '${hrInt(t['missingOut'])} lần', alert: hrInt(t['missingOut']) > 0, last: true),
          ],
        ),
      ),
      const SizedBox(height: 10),
      Container(
        color: Colors.white,
        padding: const EdgeInsets.fromLTRB(8, 4, 8, 0),
        child: Row(
          children: [
            _SubTab('Ngày công', !_punchView, () => setState(() => _punchView = false)),
            _SubTab('Chấm công', _punchView, () => setState(() => _punchView = true)),
            const Spacer(),
            IconButton(
              tooltip: 'Tải lại',
              onPressed: _loading ? null : _load,
              icon: _loading
                  ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.refresh),
            ),
          ],
        ),
      ),
      if (_punchView)
        _PunchTable(days: days, punches: punches)
      else
        _DayTable(
          days: days,
          requests: requests,
          onCreate: _mine ? (d) => _createRequest(date: d) : null,
        ),
    ];
  }
}

void showSnackErr(BuildContext context, String msg) =>
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg), backgroundColor: Color(Brand.danger)));

class _KpiCard extends StatelessWidget {
  const _KpiCard({required this.color, required this.title, required this.value, this.unit, this.sub});
  final Color color;
  final String title;
  final String value;
  final String? unit;
  final String? sub;

  @override
  Widget build(BuildContext context) => Container(
    width: 170,
    margin: const EdgeInsets.only(right: 12),
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(18)),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(title, maxLines: 2, style: const TextStyle(fontSize: 14, color: Color(Brand.brown))),
        const Spacer(),
        Text.rich(
          TextSpan(
            children: [
              TextSpan(
                text: value,
                style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: Color(Brand.brown)),
              ),
              if (unit != null)
                TextSpan(
                  text: ' $unit',
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                ),
            ],
          ),
        ),
        if (sub != null) Text(sub!, style: const TextStyle(fontSize: 14, color: Color(Brand.muted))),
      ],
    ),
  );
}

class _MiniStat extends StatelessWidget {
  const _MiniStat(this.label, this.value, {this.alert = false, this.last = false});
  final String label;
  final String value;
  final bool alert;
  final bool last;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 18),
    decoration: BoxDecoration(
      border: last ? null : Border(right: BorderSide(color: Color(Brand.lineStrong), width: 1.5)),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        Text(label, style: const TextStyle(fontSize: 14, color: Color(Brand.brown))),
        const SizedBox(height: 4),
        Text(
          value,
          style: TextStyle(
            fontSize: 17,
            fontWeight: FontWeight.w700,
            color: alert ? Color(Brand.danger) : Color(Brand.brown),
          ),
        ),
      ],
    ),
  );
}

class _SubTab extends StatelessWidget {
  const _SubTab(this.label, this.active, this.onTap);
  final String label;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => InkWell(
    onTap: onTap,
    child: Padding(
      padding: const EdgeInsets.fromLTRB(10, 10, 10, 0),
      child: Column(
        children: [
          Text(
            label,
            style: TextStyle(
              fontSize: 17,
              fontWeight: FontWeight.w700,
              color: active ? const Color(Brand.brown) : Color(Brand.muted),
            ),
          ),
          const SizedBox(height: 8),
          Container(width: 28, height: 3, color: active ? hrBrand : Colors.transparent),
        ],
      ),
    ),
  );
}

const _rowH = 62.0;
final _wdUpper = DateFormat('EEEE', 'vi');

Widget _dateCell(String ymd, {bool today = false}) {
  final d = DateTime.tryParse(ymd);
  return Column(
    mainAxisAlignment: MainAxisAlignment.center,
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(
        d == null ? ymd : hrDm.format(d),
        style: TextStyle(
          fontSize: 16,
          fontWeight: FontWeight.w700,
          color: today ? const Color(Brand.link) : Color(Brand.muted),
        ),
      ),
      Text(
        d == null ? '' : _wdUpper.format(d),
        style: TextStyle(fontSize: 12, color: today ? const Color(Brand.link) : Color(Brand.muted)),
      ),
    ],
  );
}

/// Bảng "Ngày công": cột Ngày cố định, các cột còn lại cuộn ngang.
class _DayTable extends StatelessWidget {
  const _DayTable({required this.days, required this.requests, this.onCreate});
  final List<Map<String, dynamic>> days;
  final List<Map<String, dynamic>> requests;
  final ValueChanged<DateTime>? onCreate;

  @override
  Widget build(BuildContext context) {
    final today = hrYmd.format(DateTime.now());
    final cols = <(String, double)>[
      if (onCreate != null) ('Tạo đơn', 76),
      ('Công\nthực tế', 84),
      ('Giờ\nlàm việc', 84),
      ('Đi muộn\n(phút)', 80),
      ('Về sớm\n(phút)', 80),
      ('Làm thêm\n(giờ)', 84),
      ('Đơn từ', 150),
    ];
    Widget head(String t, double w) => Container(
      width: w,
      height: 56,
      alignment: Alignment.centerLeft,
      padding: const EdgeInsets.symmetric(horizontal: 8),
      child: Text(t, style: const TextStyle(fontSize: 12, color: Color(Brand.muted), height: 1.2)),
    );
    Color bg(int i, String date) =>
        date == today ? const Color(Brand.orangeBg) : (i.isOdd ? const Color(Brand.surface50) : Colors.white);
    String codeOf(Map<String, dynamic> d) => '${d['code'] ?? ''}';

    List<Map<String, dynamic>> reqsOf(String date) => requests
        .where(
          (r) =>
              '${r['FromDate']}'.compareTo(date) <= 0 &&
              '${r['ToDate']}'.compareTo(date) >= 0 &&
              r['Status'] != 'cancelled',
        )
        .toList();

    Widget cell(double w, Widget child) => Container(
      width: w,
      height: _rowH,
      alignment: Alignment.centerLeft,
      padding: const EdgeInsets.symmetric(horizontal: 8),
      child: child,
    );

    return Container(
      color: Colors.white,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Cột ngày (cố định)
          Container(
            width: 96,
            decoration: BoxDecoration(
              border: Border(right: BorderSide(color: Color(Brand.lineStrong))),
            ),
            child: Column(
              children: [
                head('Ngày', 96),
                for (final (i, d) in days.indexed)
                  Container(
                    height: _rowH,
                    color: bg(i, '${d['date']}'),
                    padding: const EdgeInsets.only(left: 14),
                    alignment: Alignment.centerLeft,
                    child: _dateCell('${d['date']}', today: d['date'] == today),
                  ),
              ],
            ),
          ),
          Expanded(
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(children: [for (final c in cols) head(c.$1, c.$2)]),
                  for (final (i, d) in days.indexed)
                    Container(
                      color: bg(i, '${d['date']}'),
                      child: Row(
                        children: [
                          if (onCreate != null)
                            cell(
                              76,
                              IconButton(
                                icon: const Icon(Icons.add_circle_outline, color: Color(Brand.muted)),
                                onPressed: () => onCreate!(DateTime.parse('${d['date']}')),
                              ),
                            ),
                          cell(
                            84,
                            Text(
                              d['holiday'] != null && codeOf(d).isEmpty ? 'L' : codeOf(d),
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                                color: d['absent'] == true || d['missingOut'] == true
                                    ? Color(Brand.danger)
                                    : Color(Brand.brown),
                              ),
                            ),
                          ),
                          cell(
                            84,
                            Text(
                              hrInt(d['minutes']) > 0 ? hrHours(hrInt(d['minutes'])) : '',
                              style: const TextStyle(fontSize: 15),
                            ),
                          ),
                          cell(
                            80,
                            Text(
                              hrInt(d['lateMinutes']) > 0 ? '${d['lateMinutes']}' : '',
                              style: TextStyle(
                                fontSize: 15,
                                color: d['lateExcused'] == true ? Color(Brand.muted) : Color(Brand.danger),
                              ),
                            ),
                          ),
                          cell(
                            80,
                            Text(
                              hrInt(d['earlyMinutes']) > 0 ? '${d['earlyMinutes']}' : '',
                              style: TextStyle(
                                fontSize: 15,
                                color: d['earlyExcused'] == true ? Color(Brand.muted) : Color(Brand.danger),
                              ),
                            ),
                          ),
                          cell(
                            84,
                            Text(
                              hrHours(hrInt(d['otMinutes'])),
                              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
                            ),
                          ),
                          cell(
                            150,
                            Builder(
                              builder: (context) {
                                final rs = reqsOf('${d['date']}');
                                if (rs.isEmpty) {
                                  return Text(
                                    d['holiday'] != null ? '${d['holiday']}' : '–',
                                    maxLines: 2,
                                    style: const TextStyle(color: Color(Brand.faint)),
                                  );
                                }
                                return Text(
                                  rs
                                      .map(
                                        (r) =>
                                            '${r['TypeLabel']}${r['Status'] == 'pending'
                                                ? ' (chờ)'
                                                : r['Status'] == 'rejected'
                                                ? ' (từ chối)'
                                                : ''}',
                                      )
                                      .join('\n'),
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 13,
                                    color: rs.any((r) => r['Status'] == 'pending')
                                        ? const Color(Brand.link)
                                        : Color(Brand.brown),
                                  ),
                                );
                              },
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
      ),
    );
  }
}

/// Bảng "Chấm công": mỗi ngày các cặp giờ vào – ra.
class _PunchTable extends StatelessWidget {
  const _PunchTable({required this.days, required this.punches});
  final List<Map<String, dynamic>> days;
  final List<Map<String, dynamic>> punches;

  @override
  Widget build(BuildContext context) {
    final today = hrYmd.format(DateTime.now());
    final byDate = <String, List<Map<String, dynamic>>>{};
    for (final p in punches) {
      byDate.putIfAbsent('${p['WorkDate']}'.substring(0, 10), () => []).add(p);
    }
    String pairs(List<Map<String, dynamic>> ps) {
      final out = <String>[];
      String? open;
      for (final p in ps) {
        final at = parseTime(p['PunchAt']);
        final t = at == null ? '--:--' : hrHm.format(at);
        if (p['Kind'] == 'in') {
          if (open != null) out.add('$open – --:--');
          open = t;
        } else {
          out.add('${open ?? '--:--'} – $t');
          open = null;
        }
      }
      if (open != null) out.add('$open – --:--');
      return out.join('\n');
    }

    return Container(
      color: Colors.white,
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 14, 16, 10),
            child: Row(
              children: [
                SizedBox(
                  width: 100,
                  child: Text('Ngày', style: TextStyle(fontSize: 12, color: Color(Brand.muted))),
                ),
                Text('CHECK IN - CHECK OUT', style: TextStyle(fontSize: 12, color: Color(Brand.muted))),
              ],
            ),
          ),
          Container(
            decoration: BoxDecoration(
              border: Border.all(color: Color(Brand.lineStrong)),
              borderRadius: BorderRadius.circular(12),
            ),
            clipBehavior: Clip.antiAlias,
            child: Column(
              children: [
                for (final (i, d) in days.indexed)
                  Builder(
                    builder: (context) {
                      final date = '${d['date']}';
                      final ps = byDate[date] ?? const [];
                      final late = ps.any((p) => hrInt(p['LateMinutes']) > 0 || hrInt(p['EarlyMinutes']) > 0);
                      return Container(
                        constraints: const BoxConstraints(minHeight: _rowH),
                        color: date == today
                            ? const Color(Brand.orangeBg)
                            : (i.isOdd ? const Color(Brand.surface50) : Colors.white),
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                        child: Row(
                          children: [
                            SizedBox(width: 100, child: _dateCell(date, today: date == today)),
                            Expanded(
                              child: Text(
                                ps.isEmpty ? (d['holiday'] != null ? 'Nghỉ lễ: ${d['holiday']}' : '') : pairs(ps),
                                style: TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w600,
                                  color: late
                                      ? Color(Brand.danger)
                                      : (ps.isEmpty ? Color(Brand.faint) : Color(Brand.brown)),
                                ),
                              ),
                            ),
                          ],
                        ),
                      );
                    },
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// ───────────────────────── Nhân viên (quản lý) ─────────────────────────

class _CompanyView extends StatefulWidget {
  const _CompanyView();

  @override
  State<_CompanyView> createState() => _CompanyViewState();
}

class _CompanyViewState extends State<_CompanyView> with AutomaticKeepAliveClientMixin {
  bool _today = true;
  DateTime _month = DateTime(DateTime.now().year, DateTime.now().month);
  List<Map<String, dynamic>>? _board;
  List<Map<String, dynamic>>? _rows;
  String? _error;
  String _q = '';

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final api = AppScope.of(context).api;
    try {
      if (_today) {
        final d = await api.get('/api/hr/attendance', query: {'board': '1'});
        if (mounted) setState(() => _board = hrList(d['board']));
      } else {
        final d = await api.get('/api/hr/timesheet', query: {'month': DateFormat('yyyy-MM').format(_month)});
        if (mounted) setState(() => _rows = hrList(d['rows']));
      }
      if (mounted) setState(() => _error = null);
    } catch (e) {
      if (mounted) setState(() => _error = hrApiError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final q = foldVi(_q.trim());
    bool match(Map<String, dynamic> r) => q.isEmpty || foldVi('${r['Name']} ${r['Department'] ?? ''}').contains(q);
    return Column(
      children: [
        Container(
          color: Colors.white,
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
          child: Column(
            children: [
              SegmentedButton<bool>(
                segments: const [
                  ButtonSegment(value: true, label: Text('Hôm nay')),
                  ButtonSegment(value: false, label: Text('Cả tháng')),
                ],
                selected: {_today},
                onSelectionChanged: (v) {
                  setState(() => _today = v.first);
                  _load();
                },
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  if (!_today) ...[
                    IconButton(
                      icon: const Icon(Icons.chevron_left),
                      onPressed: () {
                        setState(() {
                          _month = DateTime(_month.year, _month.month - 1);
                          _rows = null;
                        });
                        _load();
                      },
                    ),
                    Text('Th ${_month.month}/${_month.year}', style: const TextStyle(fontWeight: FontWeight.w700)),
                    IconButton(
                      icon: const Icon(Icons.chevron_right),
                      onPressed: () {
                        setState(() {
                          _month = DateTime(_month.year, _month.month + 1);
                          _rows = null;
                        });
                        _load();
                      },
                    ),
                  ],
                  Expanded(
                    child: TextField(
                      onChanged: (v) => setState(() => _q = v.trim()),
                      decoration: InputDecoration(
                        hintText: 'Tìm nhân viên',
                        isDense: true,
                        prefixIcon: const Icon(Icons.search),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        Expanded(
          child: _error != null
              ? hrErrorView(_error!, _load)
              : RefreshIndicator(onRefresh: _load, child: _today ? _boardList(match) : _monthList(match)),
        ),
      ],
    );
  }

  Widget _boardList(bool Function(Map<String, dynamic>) match) {
    final rows = _board;
    if (rows == null) return const Center(child: CircularProgressIndicator());
    final list = rows.where(match).toList();
    final inShift = list.where((r) => r['OnShift'] == true).length;
    final punched = list.where((r) => r['Today'] != null).length;
    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        Row(
          children: [
            HrStatBox(value: '${list.length}', label: 'Nhân viên'),
            const SizedBox(width: 8),
            HrStatBox(value: '$punched', label: 'Đã chấm', color: Color(Brand.good)),
            const SizedBox(width: 8),
            HrStatBox(value: '$inShift', label: 'Đang trong ca', color: hrBrand),
          ],
        ),
        const SizedBox(height: 12),
        HrCard(
          padding: EdgeInsets.zero,
          child: Column(
            children: [
              for (final (i, r) in list.indexed) ...[
                if (i > 0) const Divider(height: 1),
                Builder(
                  builder: (context) {
                    final t = (r['Today'] as Map?)?.cast<String, dynamic>();
                    final on = r['OnShift'] == true;
                    final fi = parseTime(t?['FirstIn']);
                    final lo = parseTime(t?['LastOut']);
                    final late = hrInt(t?['LateMinutes']);
                    return ListTile(
                      leading: Icon(
                        Icons.circle,
                        size: 12,
                        color: on ? Color(Brand.goodMid) : (t == null ? Color(Brand.faint) : Color(Brand.muted)),
                      ),
                      title: Text('${r['Name']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                      subtitle: Text(
                        t == null
                            ? 'Chưa chấm hôm nay${'${r['Department'] ?? ''}'.isEmpty ? '' : ' · ${r['Department']}'}'
                            : 'Vào ${fi == null ? '—' : hrHm.format(fi)} · Ra ${lo == null ? '—' : hrHm.format(lo)}${late > 0 ? ' · muộn $late phút' : ''}',
                        style: TextStyle(color: late > 0 ? Color(Brand.danger) : null),
                      ),
                      trailing: on ? Text('Trong ca', style: TextStyle(color: Color(Brand.good), fontSize: 12)) : null,
                      onTap: () => _openEmployee(r),
                    );
                  },
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }

  Widget _monthList(bool Function(Map<String, dynamic>) match) {
    final rows = _rows;
    if (rows == null) return const Center(child: CircularProgressIndicator());
    final list = rows.where(match).toList();
    return ListView.separated(
      padding: const EdgeInsets.all(12),
      itemCount: list.length,
      separatorBuilder: (_, _) => const SizedBox(height: 8),
      itemBuilder: (context, i) {
        final r = list[i];
        final t = (r['totals'] as Map?)?.cast<String, dynamic>() ?? const {};
        final units = asNum(t['units']) + asNum(t['paidLeave']) + asNum(t['business']);
        final late = hrInt(t['lateCount']) + hrInt(t['earlyCount']);
        return HrCard(
          padding: const EdgeInsets.all(14),
          onTap: () => _openEmployee(r),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${r['Name']}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                    Text(
                      [
                        if ('${r['Department'] ?? ''}'.isNotEmpty) '${r['Department']}',
                        '${hrHours(hrInt(t['minutes']))} giờ',
                        if (late > 0) '$late lần muộn/sớm',
                        if (hrInt(t['absent']) > 0) '${t['absent']} ngày vắng',
                      ].join(' · '),
                      style: TextStyle(
                        fontSize: 13,
                        color: late > 0 || hrInt(t['absent']) > 0 ? Color(Brand.danger) : Color(Brand.muted),
                      ),
                    ),
                  ],
                ),
              ),
              Text(
                hrNum(units),
                style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Color(Brand.link)),
              ),
              const Text(' công', style: TextStyle(color: Color(Brand.muted))),
            ],
          ),
        );
      },
    );
  }

  void _openEmployee(Map<String, dynamic> r) {
    final id = hrInt(r['UserId']);
    if (id == 0) return;
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => Scaffold(
          backgroundColor: hrBg,
          appBar: hrAppBar('${r['Name']}'),
          body: MyTimesheetView(userId: id, initialMonth: _today ? null : _month),
        ),
      ),
    );
  }
}
