import 'package:flutter/widgets.dart';

import '../../session.dart';
import 'realtime.dart';

/// Trạng thái dùng chung của phân hệ Chat khách hàng (thuộc [Session], tạo 1 lần cho cả app).
class ChatServices {
  ChatServices(this.session) : realtime = ChatRealtime(session.api);

  final Session session;
  final ChatRealtime realtime;

  /// Số tài khoản kênh (Page / OA / số Zalo). > 1 thì hiện nhãn tài khoản trên hội thoại và tin nhắn.
  int accountCount = 0;

  /// Hội thoại đang mở — không hiện banner tin mới cho chính hội thoại này.
  int? openThreadId;
}

/// Lấy [ChatServices] từ cây widget (qua [AppScope] của app).
class ChatScope {
  static ChatServices of(BuildContext context) => AppScope.of(context).chat;
}
