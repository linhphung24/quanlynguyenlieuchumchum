import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

import '../config.dart';

/// Chữ cái đầu của 2 từ cuối (tên người Việt: "Nguyễn Văn An" → "VA").
String userInitials(String name) {
  final parts = name.trim().split(RegExp(r'\s+')).where((e) => e.isNotEmpty).toList();
  if (parts.isEmpty) return '?';
  if (parts.length == 1) return parts.first.characters.first.toUpperCase();
  return (parts[parts.length - 2].characters.first + parts.last.characters.first).toUpperCase();
}

/// Ảnh đại diện nhân viên; chưa có ảnh → chữ cái đầu trên nền kem.
class UserAvatar extends StatelessWidget {
  const UserAvatar({super.key, required this.name, this.url, this.size = 40});
  final String name;
  final String? url;
  final double size;

  @override
  Widget build(BuildContext context) {
    final has = url != null && url!.isNotEmpty;
    return CircleAvatar(
      radius: size / 2,
      backgroundColor: const Color(Brand.cream),
      foregroundImage: has ? CachedNetworkImageProvider(url!) : null,
      child: Text(
        userInitials(name),
        style: TextStyle(fontSize: size * 0.36, fontWeight: FontWeight.w700, color: const Color(Brand.orange)),
      ),
    );
  }
}
