import 'package:chumchum_bep/fold.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('tìm không phân biệt hoa thường và dấu', () {
    expect(foldVi('CÔNG TY'), 'cong ty');
    expect(foldVi('CÔNG TY').contains(foldVi('con')), isTrue);
    expect(foldVi('Đường ĐEN, bột mì, trứng, ủ, kỹ'), 'duong den, bot mi, trung, u, ky');
    expect(foldVi('co\u0302ng'), 'cong');
  });
}
