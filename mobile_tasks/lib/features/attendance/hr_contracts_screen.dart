import 'package:flutter/material.dart';

import '../../api.dart';
import '../../config.dart';
import '../../session.dart';
import 'hr_common.dart';

/// Hợp đồng sắp hết hạn / đã quá hạn (mở từ thông báo đẩy). Ký tiếp, sửa làm trên web.
class ExpiringContractsScreen extends StatefulWidget {
  const ExpiringContractsScreen({super.key});

  @override
  State<ExpiringContractsScreen> createState() => _ExpiringContractsScreenState();
}

class _ExpiringContractsScreenState extends State<ExpiringContractsScreen> {
  List<Map<String, dynamic>>? _list;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final d = await AppScope.of(context).api.get('/api/hr/contracts', query: {'expiring': '1'});
      if (mounted) {
        setState(() {
          _list = hrList(d['contracts']);
          _error = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    }
  }

  String _dmy(Object? iso) => iso == null ? '' : '$iso'.split('-').reversed.join('/');

  @override
  Widget build(BuildContext context) {
    final list = _list;
    return Scaffold(
      backgroundColor: hrBg,
      appBar: hrAppBar('Hợp đồng cần xử lý'),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(12),
          children: [
            if (_error != null)
              HrCard(child: Text(_error!))
            else if (list == null)
              const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator()))
            else if (list.isEmpty)
              const HrCard(child: Text('Không có hợp đồng nào sắp hết hạn.'))
            else ...[
              for (final c in list)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: HrCard(
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('${c['UserName']}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                              Text(
                                '${c['ContractNo']}'.isEmpty ? 'Chưa có số hợp đồng' : '${c['ContractNo']}',
                                style: const TextStyle(fontSize: 13, color: Color(Brand.muted)),
                              ),
                              Text('Hết hạn ${_dmy(c['EndDate'])}', style: const TextStyle(fontSize: 13)),
                            ],
                          ),
                        ),
                        Text(
                          hrInt(c['DaysLeft']) < 0
                              ? 'Quá ${-hrInt(c['DaysLeft'])} ngày'
                              : hrInt(c['DaysLeft']) == 0
                              ? 'Hôm nay'
                              : 'Còn ${hrInt(c['DaysLeft'])} ngày',
                          style: TextStyle(
                            fontWeight: FontWeight.w700,
                            color: Color(hrInt(c['DaysLeft']) <= 7 ? Brand.danger : Brand.brown),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              const Padding(
                padding: EdgeInsets.all(8),
                child: Text(
                  'Ký tiếp hoặc chấm dứt hợp đồng trên web, mục Nhân sự, Hợp đồng.',
                  style: TextStyle(fontSize: 13, color: Color(Brand.muted)),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
