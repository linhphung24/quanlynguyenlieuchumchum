import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:network_info_plus/network_info_plus.dart';

import '../../api.dart';
import '../../config.dart';
import '../../session.dart';
import '../../ui/widgets.dart';
import '../sales/sales_format.dart';
import 'hr_common.dart';
import 'hr_timesheet_screen.dart';
import 'presence.dart';

/// Chấm công: 1 nút "CHẤM CÔNG" (server tự biết là vào hay ra) bằng GPS, Wi-Fi, mã QR, chụp ảnh khuôn mặt (ngoài vùng) + selfie;
/// chấm xong hiện popup "Chấm công thành công". Kèm xác minh điện thoại (tên máy + mã máy) — máy đã được quản lý xác minh
/// thì hết ca mà quên chấm ra, hệ thống tự chấm ra. Bảng công tháng ở màn Bảng công.
/// Server: `GET /api/hr/attendance/me?deviceId=`, `POST /api/hr/attendance/punch`, `POST /api/hr/attendance/device`.
class AttendanceScreen extends StatefulWidget {
  const AttendanceScreen({super.key});

  @override
  State<AttendanceScreen> createState() => _AttendanceScreenState();
}

class _AttendanceScreenState extends State<AttendanceScreen> {
  Map<String, dynamic>? _d;
  String? _error;
  bool _loading = true;
  bool _busy = false;
  String _status = '';
  Timer? _clock;
  DateTime _now = DateTime.now();

  @override
  void initState() {
    super.initState();
    _clock = Timer.periodic(const Duration(seconds: 1), (_) => setState(() => _now = DateTime.now()));
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _load();
      _checkLocPerm();
    });
  }

  @override
  void dispose() {
    _clock?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final api = AppScope.of(context).api;
      final d = await api.get('/api/hr/attendance/me', query: {'deviceId': await _deviceId()});
      if (!mounted) return;
      setState(() {
        _d = (d as Map).cast<String, dynamic>();
        _error = null;
      });
    } catch (e) {
      if (mounted) {
        setState(
          () => _error = e is ApiException && e.status == 404
              ? 'Server chưa hỗ trợ chấm công, cần cập nhật server'
              : errorMessage(e),
        );
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  List<Map<String, dynamic>> get _locations => [
    for (final l in (_d?['locations'] as List? ?? const [])) (l as Map).cast<String, dynamic>(),
  ];

  bool _anyMethod(String m) => _locations.any((l) => (l['Methods'] as List? ?? const []).contains(m));
  bool get _needSelfie => _locations.any((l) => l['RequireSelfie'] == true);
  Map<String, dynamic>? get _device => _d?['device'] is Map ? (_d!['device'] as Map).cast<String, dynamic>() : null;
  Map<String, dynamic> get _policy =>
      _d?['devicePolicy'] is Map ? (_d!['devicePolicy'] as Map).cast<String, dynamic>() : const {};

  static String get _platform => kIsWeb ? 'pwa' : (defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android');

  /// Gửi yêu cầu quản lý xác minh điện thoại này.
  Future<void> _requestDevice() async {
    final s = AppScope.of(context);
    try {
      await s.api.post(
        '/api/hr/attendance/device',
        data: {'deviceId': await _deviceId(), 'deviceName': deviceName(), 'platform': _platform},
      );
      if (mounted) showSnack(context, 'Đã gửi yêu cầu, chờ quản lý xác minh');
      _load();
    } catch (e) {
      if (mounted) {
        showSnack(
          context,
          e is ApiException && e.status == 404 ? 'Server chưa hỗ trợ, cần cập nhật server' : errorMessage(e),
          error: true,
        );
      }
    }
  }

  // ───────────────────────── Chấm công ─────────────────────────

  /// `photo` = chấm bằng chụp ảnh khuôn mặt (địa điểm cho phép cách `photo`) — luôn chụp, vị trí chỉ để ghi lại.
  Future<void> _punch({String? qr, bool photo = false}) async {
    if (_busy) return;
    final s = AppScope.of(context);
    setState(() {
      _busy = true;
      _status = 'Đang lấy vị trí...';
    });
    try {
      final fields = <String, dynamic>{'kind': 'auto', 'deviceId': await _deviceId(), 'deviceName': deviceName()};
      if (qr != null) {
        fields['qr'] = qr;
      } else {
        final pos = await _position(
          required: !photo && !_anyMethod('wifi') && !_anyMethod('qr') && !_anyMethod('photo'),
        );
        if (pos != null) {
          fields['lat'] = '${pos.latitude}';
          fields['lng'] = '${pos.longitude}';
          fields['accuracy'] = '${pos.accuracy}';
          fields['mocked'] = pos.isMocked ? '1' : '0';
        }
        if (_anyMethod('wifi')) {
          final w = await _wifi();
          if (w.$1 != null) fields['wifiSsid'] = w.$1;
          if (w.$2 != null) fields['wifiBssid'] = w.$2;
        }
      }

      XFile? selfie;
      if (_needSelfie || photo) {
        if (mounted) setState(() => _status = 'Chụp ảnh khuôn mặt...');
        selfie = await ImagePicker().pickImage(
          source: ImageSource.camera,
          preferredCameraDevice: CameraDevice.front,
          maxWidth: 900,
          imageQuality: 70,
        );
        if (selfie == null) {
          if (mounted) showSnack(context, 'Chưa chụp ảnh, chưa chấm công', error: true);
          return;
        }
      }

      if (mounted) setState(() => _status = 'Đang gửi...');
      if (selfie != null) await preloadFiles([selfie]);
      final res = await s.api.postForm(
        '/api/hr/attendance/punch',
        () => FormData.fromMap({...fields, if (selfie != null) 'selfie': xfilePart(selfie, filename: 'selfie.jpg')}),
      );
      if (!mounted) return;
      final p = (res as Map)['punch'] is Map ? (res['punch'] as Map) : const {};
      final at = parseTime(p['PunchAt']) ?? DateTime.now();
      final shift = '${p['ShiftName'] ?? ''}';
      await showDialog<void>(
        context: context,
        builder: (c) => AlertDialog(
          icon: const Icon(Icons.check_circle, color: Color(Brand.goodMid), size: 56),
          title: const Text('Chấm công thành công', textAlign: TextAlign.center),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                DateFormat('HH:mm').format(at),
                style: const TextStyle(fontSize: 34, fontWeight: FontWeight.w800, color: Color(Brand.brown)),
              ),
              Text(DateFormat('dd/MM/yyyy').format(at), style: const TextStyle(color: Color(Brand.muted))),
              if (shift.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(shift, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13)),
                ),
            ],
          ),
          actions: [
            SizedBox(
              width: double.infinity,
              child: FilledButton(onPressed: () => Navigator.pop(c), child: const Text('OK')),
            ),
          ],
        ),
      );
      _load();
    } catch (e) {
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (c) => AlertDialog(
          icon: Icon(Icons.error_outline, color: Color(Brand.danger), size: 44),
          title: const Text('Chưa chấm được công'),
          content: Text(errorMessage(e)),
          actions: [
            if (_anyMethod('photo') && !photo && qr == null)
              TextButton(
                onPressed: () {
                  Navigator.pop(c);
                  _punch(photo: true);
                },
                child: const Text('Chấm bằng chụp ảnh'),
              ),
            if (_anyMethod('qr') && qr == null)
              TextButton(
                onPressed: () {
                  Navigator.pop(c);
                  _scanQr();
                },
                child: const Text('Quét mã QR'),
              ),
            FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Đóng')),
          ],
        ),
      );
      if (e is ApiException && e.status == 403) _load(); // vd máy chưa xác minh → hiện trạng thái mới
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _status = '';
        });
      }
    }
  }

  /// Vị trí hiện tại. `required` = chỉ chấm được bằng GPS → lỗi quyền / tắt định vị thì báo luôn.
  Future<Position?> _position({required bool required}) async {
    Never fail(String m) => throw ApiException(m);
    if (!await Geolocator.isLocationServiceEnabled()) {
      if (required) fail('Điện thoại đang tắt định vị (GPS), bật lên rồi chấm lại');
      return null;
    }
    var p = await Geolocator.checkPermission();
    if (p == LocationPermission.denied) p = await Geolocator.requestPermission();
    if (p == LocationPermission.denied || p == LocationPermission.deniedForever) {
      if (required) {
        fail(
          p == LocationPermission.deniedForever
              ? 'App chưa được cấp quyền vị trí, vào Cài đặt điện thoại > ChumChumBakery > Vị trí'
              : 'Cần cho phép app dùng vị trí để chấm công',
        );
      }
      return null;
    }
    try {
      return await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 15)),
      );
    } catch (_) {
      final last = await Geolocator.getLastKnownPosition();
      if (last != null && DateTime.now().difference(last.timestamp).inMinutes < 2) return last;
      if (required) fail('Không lấy được vị trí, ra chỗ thoáng hoặc bật Wi-Fi rồi thử lại');
      return null;
    }
  }

  /// (tên Wi-Fi, địa chỉ bộ phát) — iPhone / thiếu quyền trả null.
  Future<(String?, String?)> _wifi() async {
    try {
      final info = NetworkInfo();
      final name = (await info.getWifiName())?.replaceAll('"', '');
      final bssid = await info.getWifiBSSID();
      return (name, bssid);
    } catch (_) {
      return (null, null);
    }
  }

  /// Mã ngẫu nhiên riêng của máy (cài lại app → mã mới) — để quản lý biết chấm từ máy nào.
  Future<String> _deviceId() => hrDeviceId();

  LocationPermission? _locPerm;

  Future<void> _checkLocPerm() async {
    if (kIsWeb) return;
    final p = await Geolocator.checkPermission();
    if (mounted) setState(() => _locPerm = p);
  }

  /// Tự chấm ra cần đọc Wi-Fi khi app ở nền → quyền vị trí "Luôn cho phép".
  Future<void> _askAlwaysLocation() async {
    var p = await Geolocator.checkPermission();
    if (p == LocationPermission.denied) p = await Geolocator.requestPermission();
    // Android 11+ / iPhone: "Luôn cho phép" phải chọn trong Cài đặt
    if (p != LocationPermission.always) {
      if (mounted) {
        await showDialog<void>(
          context: context,
          builder: (c) => AlertDialog(
            title: const Text('Cho phép vị trí "Luôn luôn"'),
            content: const Text(
              'Để hệ thống tự chấm ra khi bạn quên, app cần kiểm tra Wi-Fi cửa hàng lúc hết ca kể cả khi app đang tắt.\n\n'
              'Mở Cài đặt > Quyền > Vị trí > chọn "Luôn cho phép" (iPhone: "Luôn luôn").',
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(c), child: const Text('Để sau')),
              FilledButton(
                onPressed: () {
                  Navigator.pop(c);
                  Geolocator.openAppSettings();
                },
                child: const Text('Mở Cài đặt'),
              ),
            ],
          ),
        );
      }
    }
    _checkLocPerm();
  }

  Future<void> _scanQr() async {
    final code = await Navigator.of(context).push<String>(MaterialPageRoute(builder: (_) => const _QrScanScreen()));
    if (code != null && mounted) _punch(qr: code);
  }

  /// Cho quản lý khai báo Wi-Fi: xem tên + địa chỉ bộ phát đang bắt.
  Future<void> _showDeviceInfo() async {
    String gps = '…';
    final w = await _wifi();
    try {
      final p = await _position(required: false);
      gps = p == null
          ? 'Không lấy được'
          : '${p.latitude.toStringAsFixed(6)}, ${p.longitude.toStringAsFixed(6)} (sai số ~${p.accuracy.round()} m)';
    } catch (e) {
      gps = errorMessage(e);
    }
    if (!mounted) return;
    showDialog<void>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Vị trí & Wi-Fi của máy'),
        content: SelectableText(
          'GPS: $gps\nWi-Fi: ${w.$1 ?? 'không đọc được'}\nBSSID: ${w.$2 ?? 'không đọc được'}\n\n'
          'Quản lý dùng các số này để khai báo địa điểm chấm công trên web.',
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('Đóng'))],
      ),
    );
  }

  // ───────────────────────── Giao diện ─────────────────────────

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: hrBg,
    appBar: hrAppBar(
      'Chấm công',
      actions: [
        IconButton(
          tooltip: 'Vị trí & Wi-Fi của máy',
          icon: const Icon(Icons.my_location_outlined),
          onPressed: _showDeviceInfo,
        ),
      ],
    ),
    body: _punchBody(),
  );

  Widget _punchBody() {
    final d = _d;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(12),
        children: [
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(_error!, style: TextStyle(color: Color(Brand.danger))),
            ),
          if (_loading && d == null)
            const Padding(
              padding: EdgeInsets.all(32),
              child: Center(child: CircularProgressIndicator()),
            ),
          if (d != null && d['enabled'] != true)
            const _Card(
              child: Padding(
                padding: EdgeInsets.all(16),
                child: Text('Bạn chưa được thiết lập chấm công. Liên hệ quản lý để được gán ca và địa điểm.'),
              ),
            ),
          if (d != null && d['enabled'] == true) ...[
            _punchCard(d),
            const SizedBox(height: 12),
            _deviceCard(),
            const SizedBox(height: 12),
            _todayCard(d),
            const SizedBox(height: 12),
            _Card(
              child: ListTile(
                leading: const Icon(Icons.calendar_month_outlined, color: hrBrand),
                title: Text(
                  'Tháng này: ${asNum((d['totals'] as Map?)?['days']).toInt()} ngày đi làm · ${fmtHours(asNum((d['totals'] as Map?)?['minutes']).toInt())}',
                ),
                subtitle: const Text('Xem bảng công, giờ vào – ra từng ngày'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () =>
                    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const TimesheetScreen())),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _punchCard(Map<String, dynamic> d) {
    final last = d['lastPunch'] is Map ? (d['lastPunch'] as Map).cast<String, dynamic>() : null;
    final lastAt = parseTime(last?['PunchAt']);
    final shifts = [for (final s in (d['todayShifts'] as List? ?? const [])) (s as Map).cast<String, dynamic>()];
    const color = Color(Brand.orange);
    return _Card(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 18, 16, 16),
        child: Column(
          children: [
            Text(
              DateFormat('HH:mm:ss').format(_now),
              style: const TextStyle(
                fontSize: 40,
                fontWeight: FontWeight.w800,
                color: Color(Brand.brown),
                letterSpacing: 1,
              ),
            ),
            Text(DateFormat("EEEE, dd/MM/yyyy", 'vi').format(_now), style: const TextStyle(color: Color(Brand.muted))),
            const SizedBox(height: 10),
            Text(
              lastAt != null && DateUtils.isSameDay(lastAt, _now)
                  ? 'Chấm gần nhất lúc ${DateFormat('HH:mm').format(lastAt)}'
                  : 'Hôm nay chưa chấm công',
              style: const TextStyle(fontWeight: FontWeight.w600, color: Color(Brand.muted)),
            ),
            if (shifts.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  'Ca hôm nay: ${shifts.map((s) => s['Kind'] == 'flex' ? '${s['Name']} (tính giờ)' : '${s['Name']} ${s['StartTime']}–${s['EndTime']}').join(' · ')}',
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 13),
                ),
              ),
            const SizedBox(height: 18),
            SizedBox(
              width: 170,
              height: 170,
              child: ElevatedButton(
                style: ElevatedButton.styleFrom(
                  shape: const CircleBorder(),
                  backgroundColor: color,
                  foregroundColor: Colors.white,
                  elevation: 4,
                ),
                onPressed: _busy ? null : () => _punch(),
                child: _busy
                    ? Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const CircularProgressIndicator(color: Colors.white),
                          const SizedBox(height: 10),
                          Text(_status, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12)),
                        ],
                      )
                    : const Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.fingerprint, size: 56),
                          SizedBox(height: 6),
                          Text('Chấm công', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                        ],
                      ),
              ),
            ),
            const SizedBox(height: 12),
            if (_anyMethod('qr'))
              OutlinedButton.icon(
                onPressed: _busy ? null : _scanQr,
                icon: const Icon(Icons.qr_code_scanner),
                label: const Text('Quét mã QR tại quầy'),
              ),
            if (_anyMethod('photo'))
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: OutlinedButton.icon(
                  onPressed: _busy ? null : () => _punch(photo: true),
                  icon: const Icon(Icons.photo_camera_front_outlined),
                  label: const Text('Chấm bằng chụp ảnh (ngoài tiệm)'),
                ),
              ),
            const SizedBox(height: 6),
            Text(
              [
                for (final l in _locations)
                  '${l['Name']}: ${[if ((l['Methods'] as List).contains('gps')) 'GPS ${l['RadiusM']} m', if ((l['Methods'] as List).contains('wifi')) 'Wi-Fi ${(l['WifiNames'] as List? ?? const []).join('/')}', if ((l['Methods'] as List).contains('qr')) 'QR', if ((l['Methods'] as List).contains('photo')) 'chụp ảnh'].join(', ')}',
              ].join('\n'),
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
            ),
          ],
        ),
      ),
    );
  }

  /// Điện thoại này: tên máy, mã máy, trạng thái xác minh của quản lý.
  Widget _deviceCard() {
    final dev = _device;
    final status = '${dev?['Status'] ?? ''}';
    final autoOut = _policy['autoOutEnabled'] == true;
    final (label, fg, bg) = switch (status) {
      'approved' => ('Đã xác minh', Brand.good, Brand.goodBg),
      'pending' => ('Chờ quản lý xác minh', Brand.warn, Brand.warnBg),
      'rejected' => ('Bị từ chối', Brand.danger, Brand.dangerBg),
      'revoked' => ('Đã bị thu hồi', Brand.danger, Brand.dangerBg),
      _ => ('Chưa xác minh', Brand.muted, Brand.line),
    };
    final canRequest = dev == null || status == 'rejected' || status == 'revoked';
    return _Card(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.phone_android, color: hrBrand),
                const SizedBox(width: 8),
                const Expanded(
                  child: Text('Điện thoại chấm công', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(color: Color(bg), borderRadius: BorderRadius.circular(8)),
                  child: Text(
                    label,
                    style: TextStyle(color: Color(fg), fontSize: 12, fontWeight: FontWeight.w700),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text('Tên máy: ${dev?['DeviceName'] ?? deviceName()}', style: const TextStyle(fontSize: 13)),
            FutureBuilder<String>(
              future: _deviceId(),
              builder: (_, snap) => SelectableText(
                'Mã máy (device ID): ${snap.data ?? '…'}',
                style: const TextStyle(fontSize: 13, fontFamily: 'monospace'),
              ),
            ),
            if (status == 'approved' && dev?['DecidedBy'] != null)
              Text(
                'Xác minh bởi ${dev!['DecidedBy']}',
                style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
              ),
            if ((status == 'rejected' || status == 'revoked') && (dev?['Note'] ?? '').toString().isNotEmpty)
              Text('Lý do: ${dev!['Note']}', style: const TextStyle(fontSize: 12, color: Color(Brand.danger))),
            const SizedBox(height: 6),
            Text(
              status == 'approved'
                  ? (autoOut
                        ? 'Hết ca mà quên chấm ra, hệ thống kiểm tra máy còn bắt Wi-Fi cửa hàng rồi mới tự chấm ra. Về trước giờ hết ca thì KHÔNG được chấm hộ.'
                        : 'Máy này đã được xác minh.')
                  : 'Gửi yêu cầu để quản lý xác minh máy này${autoOut ? ', máy đã xác minh được tự chấm ra khi hết ca nếu bạn quên chấm' : ''}.'
                        '${_policy['requireVerifiedDevice'] == true ? ' Tiệm chỉ cho chấm công từ máy đã xác minh.' : ''}',
              style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
            ),
            // Android không xin quyền vị trí nền (bỏ khỏi manifest cho Google Play) → chỉ iPhone mới bật được
            if (status == 'approved' &&
                autoOut &&
                !kIsWeb &&
                defaultTargetPlatform == TargetPlatform.iOS &&
                _locPerm != null &&
                _locPerm != LocationPermission.always)
              Container(
                margin: const EdgeInsets.only(top: 8),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(color: const Color(Brand.warnBg), borderRadius: BorderRadius.circular(10)),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Chưa bật vị trí "Luôn cho phép", lúc hết ca app không kiểm tra được Wi-Fi cửa hàng nên hệ thống sẽ KHÔNG tự chấm ra giúp bạn.',
                      style: TextStyle(fontSize: 12, color: Color(Brand.warn)),
                    ),
                    TextButton.icon(
                      onPressed: _askAlwaysLocation,
                      icon: const Icon(Icons.location_on_outlined),
                      label: const Text('Bật "Luôn cho phép"'),
                    ),
                  ],
                ),
              ),
            if (canRequest)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: OutlinedButton.icon(
                  onPressed: _requestDevice,
                  icon: const Icon(Icons.verified_user_outlined),
                  label: Text(dev == null ? 'Gửi yêu cầu xác minh' : 'Gửi lại yêu cầu xác minh'),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _todayCard(Map<String, dynamic> d) {
    final punches = [for (final p in (d['todayPunches'] as List? ?? const [])) (p as Map).cast<String, dynamic>()];
    return _Card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 14, 16, 4),
            child: Text('Hôm nay', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
          ),
          if (punches.isEmpty)
            const Padding(
              padding: EdgeInsets.fromLTRB(16, 4, 16, 14),
              child: Text('Chưa có lượt chấm', style: TextStyle(color: Color(Brand.muted))),
            ),
          for (final p in punches) _PunchTile(p),
        ],
      ),
    );
  }
}

String fmtHours(int minutes) {
  final h = minutes ~/ 60;
  final m = minutes % 60;
  return m == 0 ? '${h}g' : '${h}g${m.toString().padLeft(2, '0')}';
}

class _Card extends StatelessWidget {
  const _Card({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => Card(
    elevation: 0,
    color: Colors.white,
    margin: EdgeInsets.zero,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(14),
      side: BorderSide(color: Color(Brand.line)),
    ),
    clipBehavior: Clip.antiAlias,
    child: child,
  );
}

const _methodLabels = {
  'gps': 'GPS',
  'wifi': 'Wi-Fi',
  'qr': 'Mã QR',
  'photo': 'Chụp ảnh',
  'manual': 'Thủ công',
  'device': 'Máy vân tay',
  'auto': 'Tự chấm ra',
};

class _PunchTile extends StatelessWidget {
  const _PunchTile(this.p);
  final Map<String, dynamic> p;

  @override
  Widget build(BuildContext context) {
    final at = parseTime(p['PunchAt']);
    final isIn = p['Kind'] == 'in';
    final late = asNum(p['LateMinutes']).toInt();
    final early = asNum(p['EarlyMinutes']).toInt();
    final selfie = '${p['SelfieUrl'] ?? ''}';
    final s = AppScope.of(context);
    return ListTile(
      dense: true,
      leading: Icon(isIn ? Icons.login : Icons.logout, color: isIn ? Color(Brand.good) : Color(Brand.muted)),
      title: Text(
        '${isIn ? 'Vào' : 'Ra'} ${at == null ? '' : DateFormat('HH:mm').format(at)}'
        '${late > 0 ? ' · muộn $late phút' : ''}${early > 0 ? ' · về sớm $early phút' : ''}',
        style: TextStyle(fontWeight: FontWeight.w600, color: late > 0 || early > 0 ? Color(Brand.danger) : null),
      ),
      subtitle: Text(
        [
          if ((p['ShiftName'] ?? '').toString().isNotEmpty) '${p['ShiftName']}',
          '${p['LocationName'] ?? ''} · ${_methodLabels[p['Method']] ?? p['Method']}',
          if ((p['Note'] ?? '').toString().isNotEmpty) '${p['Note']}',
        ].join('\n'),
      ),
      trailing: selfie.isEmpty ? null : NetPhoto(url: s.absoluteUrl(selfie)!, size: 40),
    );
  }
}

/// Quét mã QR chấm công đang hiện trên màn hình tại quầy.
class _QrScanScreen extends StatefulWidget {
  const _QrScanScreen();

  @override
  State<_QrScanScreen> createState() => _QrScanScreenState();
}

class _QrScanScreenState extends State<_QrScanScreen> {
  final _ctl = MobileScannerController(formats: const [BarcodeFormat.qrCode]);
  bool _done = false;

  @override
  void dispose() {
    _ctl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Colors.black,
    appBar: AppBar(
      title: const Text('Quét mã QR chấm công'),
      backgroundColor: Colors.black,
      foregroundColor: Colors.white,
      titleTextStyle: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700),
    ),
    body: Stack(
      alignment: Alignment.center,
      children: [
        MobileScanner(
          controller: _ctl,
          onDetect: (c) {
            if (_done) return;
            final v = c.barcodes
                .map((b) => b.rawValue)
                .whereType<String>()
                .firstWhere((x) => x.startsWith('CCHR1.'), orElse: () => '');
            if (v.isEmpty) return;
            _done = true;
            Navigator.of(context).pop(v);
          },
        ),
        Container(
          width: 240,
          height: 240,
          decoration: BoxDecoration(
            border: Border.all(color: Colors.white, width: 3),
            borderRadius: BorderRadius.circular(16),
          ),
        ),
        const Positioned(
          bottom: 40,
          child: Text('Đưa mã QR trên màn hình quầy vào khung', style: TextStyle(color: Colors.white)),
        ),
      ],
    ),
  );
}
