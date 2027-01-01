const _marks = {
  'a': 'àáạảãâầấậẩẫăằắặẳẵ',
  'e': 'èéẹẻẽêềếệểễ',
  'i': 'ìíịỉĩ',
  'o': 'òóọỏõôồốộổỗơờớợởỡ',
  'u': 'ùúụủũưừứựửữ',
  'y': 'ỳýỵỷỹ',
  'd': 'đ',
};
final _plain = {
  for (final e in _marks.entries)
    for (final c in e.value.split('')) c: e.key,
};

/// Dấu viết rời khỏi chữ (iPhone, máy Mac)
final _loose = RegExp('[\u0300-\u036f]');

/// Chữ thường, bỏ dấu tiếng Việt: gõ "con", "cong" đều tìm ra "CÔNG TY". Dùng cho mọi ô tìm kiếm.
String foldVi(String s) => s.toLowerCase().replaceAll(_loose, '').split('').map((c) => _plain[c] ?? c).join();
