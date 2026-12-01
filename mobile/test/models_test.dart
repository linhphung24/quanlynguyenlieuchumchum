import 'package:chumchum_chat/models.dart';
import 'package:chumchum_chat/ui/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('ChatThread đọc JSON từ /api/chat/threads (bit MSSQL, ngày UTC)', () {
    final t = ChatThread.fromJson({
      'Id': 12,
      'AccountId': 3,
      'Channel': 'zalo_personal',
      'LastMessage': 'Dạ em chào chị',
      'LastMessageAt': '2026-11-05T02:30:00.000Z',
      'UnreadCount': 2,
      'Status': 'open',
      'AccountName': 'Zalo Tiệm 1',
      'AccountActive': true,
      'DisplayName': 'Nguyễn Văn A',
      'CustomerName': null,
    });
    expect(t.id, 12);
    expect(t.title, 'Nguyễn Văn A');
    expect(t.accountActive, isTrue);
    expect(t.lastMessageAt!.isUtc, isFalse); // đã đổi sang giờ máy
  });

  test('ChatMessage đọc tệp đính kèm, chiều tin', () {
    final m = ChatMessage.fromJson({
      'Id': 99,
      'Direction': 'out',
      'MsgType': 'image',
      'Content': null,
      'Attachments': [
        {'type': 'image', 'url': '/api/chat/files/abc.jpg', 'name': 'abc.jpg'},
      ],
      'SentBy': 'Linh',
      'SentAt': '2026-11-05T02:30:00.000Z',
    });
    expect(m.isOut, isTrue);
    expect(m.attachments.single.isImage, isTrue);
  });

  test('asBool chấp nhận kiểu bit của MSSQL', () {
    expect(asBool(1), isTrue);
    expect(asBool(true), isTrue);
    expect(asBool(0), isFalse);
    expect(asBool(null), isFalse);
  });

  test('initialsOf và fmtListTime', () {
    expect(initialsOf('Nguyễn Văn An'), 'AN');
    expect(initialsOf(null), '?');
    final now = DateTime.now();
    expect(fmtListTime(DateTime(now.year, now.month, now.day, 8, 5)), '08:05');
    expect(fmtListTime(DateTime(2020, 1, 2)), '02/01/20');
  });
}
