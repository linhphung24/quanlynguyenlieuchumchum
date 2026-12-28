import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

import '../config.dart';

/// 1 chiếc bánh bày tủ (bước "chụp từng chiếc") kèm mã tem `U0000123` — server: listTaskUnits (fgUnits.ts).
class TaskUnit {
  TaskUnit(this.j);
  final Map<String, dynamic> j;
  int get id => (j['id'] as num).toInt();
  String get code => '${j['code'] ?? ''}';
  String get photoUrl => '${j['photoUrl'] ?? ''}';
  String get itemName => '${j['itemName'] ?? ''}';
  String get status => '${j['status'] ?? ''}';
  String? get orderCode => j['orderCode'] as String?;

  static List<TaskUnit> listOf(dynamic v) =>
      v is List ? v.whereType<Map>().map((e) => TaskUnit(e.cast<String, dynamic>())).toList() : const [];
}

const _statusLabels = {'available': 'Đang bày', 'reserved': 'Khách web đã đặt', 'sold': 'Đã bán', 'removed': 'Đã gỡ'};

Color _statusColor(String s) => switch (s) {
  'available' => Color(Brand.good),
  'reserved' => Color(Brand.warn),
  'removed' => Color(Brand.danger),
  _ => Color(Brand.muted),
};

/// Mã tem in to, chữ cách — đọc rõ khi so với tem cầm trên tay.
class UnitCodeText extends StatelessWidget {
  const UnitCodeText(this.code, {super.key, this.size = 22});
  final String code;
  final double size;

  @override
  Widget build(BuildContext context) => Text(
    code,
    style: TextStyle(
      fontSize: size,
      fontWeight: FontWeight.w900,
      letterSpacing: size * 0.08,
      fontFeatures: const [FontFeature.tabularFigures()],
      color: const Color(Brand.brown),
    ),
  );
}

/// Ô 1 chiếc: ảnh vuông + mã tem ngay dưới ảnh.
class _UnitTile extends StatelessWidget {
  const _UnitTile({required this.unit, required this.index, required this.onTap});
  final TaskUnit unit;
  final int index;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => InkWell(
    onTap: onTap,
    borderRadius: BorderRadius.circular(12),
    child: Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(Brand.line)),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          AspectRatio(
            aspectRatio: 1,
            child: Stack(
              fit: StackFit.expand,
              children: [
                CachedNetworkImage(
                  imageUrl: unit.photoUrl,
                  fit: BoxFit.cover,
                  placeholder: (_, _) => Container(color: Color(Brand.line)),
                  errorWidget: (_, _, _) =>
                      Container(color: Color(Brand.line), child: const Icon(Icons.broken_image_outlined)),
                ),
                Positioned(
                  left: 6,
                  top: 6,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                    decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(10)),
                    child: Text(
                      '${index + 1}',
                      style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
            child: Column(
              children: [
                FittedBox(fit: BoxFit.scaleDown, child: UnitCodeText(unit.code, size: 20)),
                if (unit.status != 'available')
                  Text(
                    _statusLabels[unit.status] ?? unit.status,
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: _statusColor(unit.status)),
                  ),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}

/// Lưới ảnh bánh + mã tem (mục trong chi tiết việc).
class UnitLabelsSection extends StatelessWidget {
  const UnitLabelsSection({super.key, required this.units, required this.title});
  final List<TaskUnit> units;
  final String title;

  @override
  Widget build(BuildContext context) {
    final shown = units.where((u) => u.status != 'removed').toList();
    if (shown.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 18, bottom: 8),
          child: Row(
            children: [
              const Expanded(
                child: Text('Ảnh bánh & mã tem', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
              ),
              TextButton.icon(
                onPressed: () => openUnitLabels(context, units: shown, title: title),
                icon: const Icon(Icons.fullscreen, size: 20),
                label: const Text('Xem để dán tem'),
              ),
            ],
          ),
        ),
        GridView.count(
          crossAxisCount: 3,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 8,
          crossAxisSpacing: 8,
          childAspectRatio: 0.74,
          children: [
            for (var i = 0; i < shown.length; i++)
              _UnitTile(
                unit: shown[i],
                index: i,
                onTap: () => openUnitLabels(context, units: shown, title: title, initial: i),
              ),
          ],
        ),
      ],
    );
  }
}

Future<void> openUnitLabels(
  BuildContext context, {
  required List<TaskUnit> units,
  required String title,
  int? initial,
  bool justTaken = false,
}) => Navigator.of(context).push(
  MaterialPageRoute<void>(
    builder: (_) => UnitLabelsScreen(units: units, title: title, initial: initial, justTaken: justTaken),
  ),
);

/// Màn dán tem: danh sách ảnh to, mã tem to ngay dưới từng ảnh. Bấm ảnh → xem từng chiếc toàn màn (vuốt qua lại).
class UnitLabelsScreen extends StatelessWidget {
  const UnitLabelsScreen({super.key, required this.units, required this.title, this.initial, this.justTaken = false});
  final List<TaskUnit> units;
  final String title;
  final int? initial;
  final bool justTaken;

  @override
  Widget build(BuildContext context) {
    if (initial != null) return _UnitPager(units: units, initial: initial!);
    final wide = MediaQuery.sizeOf(context).width >= 600;
    return Scaffold(
      appBar: AppBar(title: Text('Dán tem · ${units.length} chiếc')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 32),
        children: [
          Container(
            padding: const EdgeInsets.all(12),
            margin: const EdgeInsets.only(bottom: 12),
            decoration: BoxDecoration(color: const Color(Brand.warnBg), borderRadius: BorderRadius.circular(12)),
            child: Text(
              '${justTaken ? 'Đã lưu ảnh. ' : ''}$title\n'
              'Dán tem có mã đúng như dưới ảnh lên đúng chiếc bánh trong ảnh. '
              'Tem in ở quầy (POS > In tem mã vạch > Tem chờ in).',
              style: const TextStyle(color: Color(Brand.warn), fontWeight: FontWeight.w600),
            ),
          ),
          GridView.count(
            crossAxisCount: wide ? 3 : 2,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            childAspectRatio: 0.78,
            children: [
              for (var i = 0; i < units.length; i++)
                _UnitTile(
                  unit: units[i],
                  index: i,
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => _UnitPager(units: units, initial: i),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Xem từng chiếc toàn màn: ảnh lớn + mã tem rất to bên dưới, vuốt sang chiếc kế.
class _UnitPager extends StatefulWidget {
  const _UnitPager({required this.units, required this.initial});
  final List<TaskUnit> units;
  final int initial;

  @override
  State<_UnitPager> createState() => _UnitPagerState();
}

class _UnitPagerState extends State<_UnitPager> {
  late final PageController _pc = PageController(initialPage: widget.initial);
  late int _i = widget.initial;

  @override
  void dispose() {
    _pc.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Colors.black,
    appBar: AppBar(
      backgroundColor: Colors.black,
      foregroundColor: Colors.white,
      titleTextStyle: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700),
      title: Text('Chiếc ${_i + 1}/${widget.units.length}'),
    ),
    body: PageView.builder(
      controller: _pc,
      itemCount: widget.units.length,
      onPageChanged: (i) => setState(() => _i = i),
      itemBuilder: (_, i) {
        final u = widget.units[i];
        return Column(
          children: [
            Expanded(
              child: InteractiveViewer(
                maxScale: 5,
                child: Center(
                  child: CachedNetworkImage(imageUrl: u.photoUrl, fit: BoxFit.contain),
                ),
              ),
            ),
            Container(
              width: double.infinity,
              color: Colors.white,
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 22),
              child: SafeArea(
                top: false,
                child: Column(
                  children: [
                    const Text(
                      'Mã tem',
                      style: TextStyle(color: Color(Brand.muted), fontWeight: FontWeight.w600),
                    ),
                    FittedBox(fit: BoxFit.scaleDown, child: UnitCodeText(u.code, size: 44)),
                    Text(
                      [
                        u.itemName,
                        if (u.status != 'available') _statusLabels[u.status] ?? u.status,
                        if (u.orderCode != null) 'Đơn ${u.orderCode}',
                      ].join(' · '),
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Color(Brand.muted)),
                    ),
                  ],
                ),
              ),
            ),
          ],
        );
      },
    ),
  );
}
