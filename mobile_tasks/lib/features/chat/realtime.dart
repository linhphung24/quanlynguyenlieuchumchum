import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show kIsWeb;

import '../../api.dart';

/// Sự kiện realtime từ GET /api/chat/stream (Server-Sent Events). Sự kiện chỉ chứa ID — màn hình tự tải lại dữ liệu.
/// type: message | thread | account | order | ready (vừa kết nối / kết nối lại → nên tải lại toàn bộ)
class ChatEvent {
  ChatEvent(this.type, this.data);
  final String type;
  final Map<String, dynamic> data;

  int? get threadId => data['threadId'] is int ? data['threadId'] as int : null;
  String? get direction => data['direction'] as String?;
}

/// Chỉ chạy khi app đang mở (iOS/Android sẽ ngắt kết nối nền) — app ở nền nhận tin qua thông báo đẩy.
class ChatRealtime {
  ChatRealtime(this.api);
  final ApiClient api;

  final _ctl = StreamController<ChatEvent>.broadcast();
  Stream<ChatEvent> get events => _ctl.stream;

  bool _running = false;
  CancelToken? _cancel;
  // Mỗi lần start là 1 thế hệ mới; vòng lặp cũ (đang chờ thử lại) tự dừng khi thế hệ đổi
  int _gen = 0;

  void start() {
    if (_running) return;
    _running = true;
    _loop(++_gen);
  }

  void stop() {
    _running = false;
    _gen++;
    _cancel?.cancel();
  }

  Future<void> _loop(int gen) async {
    bool alive() => _running && gen == _gen;
    if (kIsWeb) {
      // Bản web: trình duyệt (XHR của dio) nhận hết phản hồi rồi mới trả → không đọc SSE được.
      // Thay bằng phát `poll` định kỳ → hộp thư + hội thoại tự tải lại (Dashboard bỏ qua, đã tự tải mỗi 60 giây).
      while (alive()) {
        _ctl.add(ChatEvent('poll', const {}));
        await Future<void>.delayed(const Duration(seconds: 8));
      }
      return;
    }
    while (alive()) {
      try {
        _cancel = CancelToken();
        final res = await api.dio.get<ResponseBody>(
          '/api/chat/stream',
          cancelToken: _cancel,
          options: Options(
            responseType: ResponseType.stream,
            // Server gửi ping mỗi 25 giây; quá 60 giây im lặng coi như đứt
            receiveTimeout: const Duration(seconds: 60),
            headers: {'Accept': 'text/event-stream'},
          ),
        );
        String? event;
        final data = StringBuffer();
        final lines = utf8.decoder.bind(res.data!.stream).transform(const LineSplitter());
        await for (final line in lines) {
          if (!alive()) break;
          if (line.isEmpty) {
            if (event != null) {
              Map<String, dynamic> d = const {};
              try {
                if (data.isNotEmpty) d = (jsonDecode(data.toString()) as Map).cast<String, dynamic>();
              } catch (_) {}
              _ctl.add(ChatEvent(event == 'chat' ? '${d['type'] ?? ''}' : event, d));
            }
            event = null;
            data.clear();
          } else if (line.startsWith('event:')) {
            event = line.substring(6).trim();
          } else if (line.startsWith('data:')) {
            data.write(line.substring(5).trim());
          }
        }
      } catch (_) {
        // Mất mạng / server khởi động lại → thử lại
      }
      if (alive()) await Future<void>.delayed(const Duration(seconds: 5));
    }
  }
}
