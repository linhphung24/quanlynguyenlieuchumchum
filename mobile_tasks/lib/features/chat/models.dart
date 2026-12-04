/// Kiểu dữ liệu khớp với JSON của /api/chat/* (cột MSSQL → tên PascalCase).
library;

int asInt(dynamic v) => v is int ? v : int.tryParse('${v ?? ''}') ?? 0;
bool asBool(dynamic v) => v == true || v == 1 || v == '1' || v == 'true';
String? asStr(dynamic v) => v == null ? null : '$v';
DateTime? asDate(dynamic v) => v == null ? null : DateTime.tryParse('$v')?.toLocal();

const channelLabels = {'facebook': 'Messenger', 'zalo_oa': 'Zalo OA', 'zalo_personal': 'Zalo cá nhân'};

class ChatAccount {
  ChatAccount.fromJson(Map<String, dynamic> j)
    : id = asInt(j['Id']),
      channel = asStr(j['Channel']) ?? '',
      name = asStr(j['Name']),
      avatarUrl = asStr(j['AvatarUrl']),
      status = asStr(j['Status']) ?? '',
      live = j['Live'] == null ? null : asBool(j['Live']);

  final int id;
  final String channel;
  final String? name;
  final String? avatarUrl;
  final String status;
  final bool? live;
}

class ChatThread {
  ChatThread.fromJson(Map<String, dynamic> j)
    : id = asInt(j['Id']),
      accountId = asInt(j['AccountId']),
      channel = asStr(j['Channel']) ?? '',
      lastMessage = asStr(j['LastMessage']),
      lastMessageAt = asDate(j['LastMessageAt']),
      lastDirection = asStr(j['LastDirection']),
      unreadCount = asInt(j['UnreadCount']),
      status = asStr(j['Status']) ?? 'open',
      assignedTo = asStr(j['AssignedTo']),
      accountName = asStr(j['AccountName']),
      accountAvatar = asStr(j['AccountAvatar']),
      accountActive = j['AccountActive'] == null ? true : asBool(j['AccountActive']),
      displayName = asStr(j['DisplayName']),
      avatarUrl = asStr(j['AvatarUrl'] ?? j['ContactAvatar']),
      contactPhone = asStr(j['ContactPhone']),
      customerName = asStr(j['CustomerName']),
      // Nhóm Zalo cá nhân: danh sách trả IsGroup, chi tiết hội thoại trả PlatformThreadId 'g:…'
      isGroup = asBool(j['IsGroup']) || (asStr(j['PlatformThreadId']) ?? '').startsWith('g:');

  final int id;
  final int accountId;
  final String channel;
  final String? lastMessage;
  final DateTime? lastMessageAt;
  final String? lastDirection;
  final int unreadCount;
  final String status;
  final String? assignedTo;
  final String? accountName;
  final String? accountAvatar;
  final bool accountActive;
  final String? displayName;
  final String? avatarUrl;
  final String? contactPhone;
  final String? customerName;
  final bool isGroup;

  String get title => customerName ?? displayName ?? 'Khách hàng';
}

class Attachment {
  Attachment.fromJson(Map<String, dynamic> j)
    : type = asStr(j['type']) ?? 'file',
      url = asStr(j['url']) ?? '',
      name = asStr(j['name']),
      thumb = asStr(j['thumb']);

  final String type;
  final String url;
  final String? name;
  final String? thumb;

  bool get isImage => type == 'image' || type == 'sticker';
}

class ChatMessage {
  ChatMessage.fromJson(Map<String, dynamic> j)
    : id = asInt(j['Id']),
      direction = asStr(j['Direction']) ?? 'in',
      msgType = asStr(j['MsgType']) ?? 'text',
      content = asStr(j['Content']),
      attachments = ((j['Attachments'] as List?) ?? const [])
          .whereType<Map>()
          .map((a) => Attachment.fromJson(a.cast<String, dynamic>()))
          .toList(),
      senderName = asStr(j['SenderName']),
      sentBy = asStr(j['SentBy']),
      sentAt = asDate(j['SentAt']) ?? DateTime.now();

  final int id;
  final String direction;
  final String msgType;
  final String? content;
  final List<Attachment> attachments;
  final String? senderName;
  final String? sentBy;
  final DateTime sentAt;

  bool get isOut => direction == 'out';
}
