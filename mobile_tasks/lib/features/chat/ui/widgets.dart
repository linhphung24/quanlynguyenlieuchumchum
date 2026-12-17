import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

import '../../../config.dart';
import '../models.dart';

const _weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
String _pad2(int n) => n.toString().padLeft(2, '0');

String fmtHm(DateTime d) => '${_pad2(d.hour)}:${_pad2(d.minute)}';

/// Giống fmtTime trên web: hôm nay → giờ, trong tuần → thứ + giờ, cũ hơn → dd/mm/yy.
String fmtListTime(DateTime? d) {
  if (d == null) return '';
  final now = DateTime.now();
  if (d.year == now.year && d.month == now.month && d.day == now.day) return fmtHm(d);
  if (now.difference(d).inDays < 7) return '${_weekdays[d.weekday - 1]} ${fmtHm(d)}';
  return '${_pad2(d.day)}/${_pad2(d.month)}/${_pad2(d.year % 100)}';
}

String fmtDay(DateTime d) {
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(d.year, d.month, d.day);
  final diff = today.difference(day).inDays;
  if (diff == 0) return 'Hôm nay';
  if (diff == 1) return 'Hôm qua';
  return '${_weekdays[d.weekday - 1]}, ${_pad2(d.day)}/${_pad2(d.month)}/${d.year}';
}

Color channelColor(String channel) => switch (channel) {
  'facebook' => const Color(0xFF3B82F6),
  'zalo_oa' => const Color(0xFF0EA5E9),
  'zalo_personal' => const Color(0xFF06B6D4),
  _ => Color(Brand.faint),
};

String initialsOf(String? name) {
  final parts = (name ?? '?').trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return '?';
  final last = parts.last[0];
  return (parts.length > 1 ? '$last${parts.first[0]}' : last).toUpperCase();
}

/// Ảnh đại diện khách + chấm màu kênh.
class ChatAvatar extends StatelessWidget {
  const ChatAvatar({super.key, this.url, this.name, required this.channel, this.size = 44});
  final String? url;
  final String? name;
  final String channel;
  final double size;

  @override
  Widget build(BuildContext context) {
    final hasUrl = url != null && url!.isNotEmpty;
    return SizedBox(
      width: size,
      height: size,
      child: Stack(
        children: [
          CircleAvatar(
            radius: size / 2,
            backgroundColor: const Color(Brand.cream),
            foregroundImage: hasUrl ? CachedNetworkImageProvider(url!) : null,
            child: Text(
              initialsOf(name),
              style: TextStyle(fontSize: size * 0.32, fontWeight: FontWeight.w700, color: const Color(Brand.orange)),
            ),
          ),
          Positioned(
            right: 0,
            bottom: 0,
            child: Container(
              width: size * 0.28,
              height: size * 0.28,
              decoration: BoxDecoration(
                color: channelColor(channel),
                shape: BoxShape.circle,
                border: Border.all(color: Colors.white, width: 2),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Nhãn tài khoản cửa hàng (Page / OA / số Zalo) mà hội thoại đi qua.
class AccountTag extends StatelessWidget {
  const AccountTag({super.key, this.name, this.avatar, required this.channel, this.fontSize = 11, this.bold = false});
  final String? name;
  final String? avatar;
  final String channel;
  final double fontSize;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    final hasAvatar = avatar != null && avatar!.isNotEmpty;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (hasAvatar)
          CircleAvatar(radius: fontSize * 0.6, foregroundImage: CachedNetworkImageProvider(avatar!))
        else
          Container(
            width: fontSize * 0.7,
            height: fontSize * 0.7,
            decoration: BoxDecoration(color: channelColor(channel), shape: BoxShape.circle),
          ),
        const SizedBox(width: 4),
        Flexible(
          child: Text(
            name ?? channelLabels[channel] ?? channel,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: fontSize,
              color: Color(Brand.muted),
              fontWeight: bold ? FontWeight.w600 : FontWeight.normal,
            ),
          ),
        ),
      ],
    );
  }
}

void showSnack(BuildContext context, String msg, {bool error = false}) {
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      content: Text(msg),
      backgroundColor: error ? Color(Brand.danger) : null,
      behavior: SnackBarBehavior.floating,
    ),
  );
}
