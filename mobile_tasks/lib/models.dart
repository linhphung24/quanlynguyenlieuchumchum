/// Công việc sản xuất — khớp `ProductionTask` ở server (src/lib/production/tasks.ts).
class TaskItem {
  TaskItem({
    required this.name,
    required this.qty,
    this.unit,
    this.note,
    this.menuItemId,
    this.price,
    this.productId,
    this.receivedQty,
    this.countedQty,
  });
  final String name;
  final num qty;

  /// Đơn vị: hộp, lốc, kg, cái...
  final String? unit;
  final String? note;

  /// Món trong Menu bán (chọn từ danh sách sản phẩm) — để kho thành phẩm khớp đúng món
  final int? menuItemId;

  /// Giá bán (chỉ đơn bánh đặt)
  final num? price;

  /// Gọi nguyên liệu: Products.Id (kho nguyên liệu) + số THỰC NHẬN người nhận đã xác nhận
  final int? productId;
  final num? receivedQty;

  /// Kiểm kê cuối ca: `qty` = tồn theo dữ liệu lúc chốt ca, `countedQty` = số đếm thực tế (null = chưa kiểm)
  final num? countedQty;

  factory TaskItem.fromJson(Map<String, dynamic> j) => TaskItem(
    name: '${j['name'] ?? ''}',
    qty: (j['qty'] as num?) ?? 0,
    unit: j['unit'] as String?,
    note: j['note'] as String?,
    menuItemId: (j['menuItemId'] as num?)?.toInt(),
    price: j['price'] as num?,
    productId: (j['productId'] as num?)?.toInt(),
    receivedQty: j['receivedQty'] as num?,
    countedQty: j['countedQty'] as num?,
  );

  Map<String, dynamic> toJson() => {
    'name': name,
    'qty': qty,
    if (unit != null && unit!.isNotEmpty) 'unit': unit,
    if (note != null && note!.isNotEmpty) 'note': note,
    if (menuItemId != null) 'menuItemId': menuItemId,
    if (price != null) 'price': price,
    if (productId != null) 'productId': productId,
  };
}

/// Sản phẩm trong Menu bán (GET /api/production/menu-items).
class MenuItem {
  MenuItem(this.j);
  final Map<String, dynamic> j;
  // Nhận cả dạng /api/production/menu-items (id, name...) lẫn /api/pos/menu (Id, Name...)
  dynamic _v(String k) => j[k] ?? j[k[0].toUpperCase() + k.substring(1)];
  int get id => ((_v('id') as num?) ?? 0).toInt();
  String get code => '${_v('code') ?? ''}';
  String get name => '${_v('name') ?? ''}';
  String get category => '${_v('category') ?? ''}';
  String get unit => '${_v('unit') ?? ''}';
  num get price => num.tryParse('${_v('price') ?? 0}') ?? 0;
}

/// Nhóm nhân sự để giao việc theo nhóm (GET /api/production/workers → groups).
class WorkerGroup {
  WorkerGroup(this.j);
  final Map<String, dynamic> j;
  int get id => (j['id'] as num).toInt();
  String get name => '${j['name'] ?? ''}';
  List<String> get members => ((j['members'] as List?) ?? const []).map((e) => '$e').toList();
}

/// Thông tin đơn chat của bánh đặt (để quản lý sửa đơn).
class OrderInfo {
  OrderInfo(this.j);
  final Map<String, dynamic> j;
  List<TaskItem> get items =>
      ((j['Items'] as List?) ?? const []).map((e) => TaskItem.fromJson((e as Map).cast<String, dynamic>())).toList();
  String get cakeMessage => '${j['CakeMessage'] ?? ''}';
  String get accessories => '${j['Accessories'] ?? ''}';
  num get shippingFee => (j['ShippingFee'] as num?) ?? 0;
  num get deposit => (j['Deposit'] as num?) ?? 0;
  num get total => (j['Total'] as num?) ?? 0;
  String get note => '${j['Note'] ?? ''}';
}

class TaskPhoto {
  TaskPhoto({required this.id, required this.url, required this.name});
  final String id;
  final String url;
  final String name;
  factory TaskPhoto.fromJson(Map<String, dynamic> j) =>
      TaskPhoto(id: '${j['id'] ?? ''}', url: '${j['url'] ?? ''}', name: '${j['name'] ?? ''}');
}

List<TaskPhoto> _photos(dynamic v) =>
    ((v as List?) ?? const []).map((e) => TaskPhoto.fromJson((e as Map).cast<String, dynamic>())).toList();

DateTime? _date(dynamic v) => v == null ? null : DateTime.tryParse('$v')?.toLocal();

/// 1 mục checklist (thay checklist Trello).
class ChecklistItem {
  ChecklistItem(this.j);
  final Map<String, dynamic> j;
  String get id => '${j['id'] ?? ''}';
  String get text => '${j['text'] ?? ''}';
  bool get done => j['done'] == true;
  String? get doneBy => j['doneBy'] as String?;

  /// Mục bắt buộc chép từ checklist của bước quy trình — phải tích mới qua bước đó (chỉ quản lý xoá được)
  String? get stepKey => j['stepKey'] as String?;
  String? get stepLabel => j['stepLabel'] as String?;
  bool get required => stepKey != null && stepKey!.isNotEmpty;
}

/// Bình luận ('comment') hoặc dòng nhật ký hoạt động ('event').
class TaskComment {
  TaskComment(this.j);
  final Map<String, dynamic> j;
  int get id => (j['Id'] as num).toInt();
  bool get isEvent => j['Kind'] == 'event';
  String get user => '${j['UserName'] ?? ''}';
  String get body => '${j['Body'] ?? ''}';
  List<TaskPhoto> get photos => _photos(j['Photos']);
  DateTime? get createdAt => _date(j['CreatedAt']);
}

class ProductionTask {
  ProductionTask(this.j);
  final Map<String, dynamic> j;

  int get id => (j['Id'] as num).toInt();
  String get code => '${j['Code'] ?? ''}';
  String get kind => '${j['Kind'] ?? ''}'; // order | wholesale | retail
  bool get isOrder => kind == 'order';
  bool get isWholesale => kind == 'wholesale';
  String get title => '${j['Title'] ?? ''}';
  String get detail => '${j['Detail'] ?? ''}';

  /// 0 thấp · 1 bình thường · 2 cao · 3 gấp
  int get priority => (j['Priority'] as num?)?.toInt() ?? 1;
  String get status => '${j['Status'] ?? ''}'; // todo | doing | done | received | delivered | cancelled
  bool get isOpen => status == 'todo' || status == 'doing';
  DateTime? get dueAt => _date(j['DueAt']);
  String? get assignedTo => j['AssignedTo'] as String?;

  /// Người hỗ trợ (gọi thêm từ tổ / tầng khác)
  List<String> get helpers => [for (final n in (j['Helpers'] as List? ?? const [])) '$n'];

  /// Kiểm kê: counting | matched | pending (lệch, chờ xử lý) | resolved. Null = việc khác / server cũ
  String? get stocktakeState => j['StocktakeState'] as String?;
  Map<String, dynamic>? get stocktakeReview =>
      j['StocktakeReview'] is Map ? (j['StocktakeReview'] as Map).cast<String, dynamic>() : null;

  /// Nhóm nhân sự được giao (Quản trị → App Bếp: tab & nhóm)
  int? get assignedGroupId => (j['AssignedGroupId'] as num?)?.toInt();
  String? get assignedGroupName => j['AssignedGroupName'] as String?;

  /// Tổ phụ trách bước đang chờ làm
  int? get stepGroupId => (j['StepGroupId'] as num?)?.toInt();

  /// Tab trên bảng (server tính theo cấu hình; '_other' = Khác). Null = server cũ.
  String? get boardTab => j['BoardTab'] as String?;
  String? get completedBy => j['CompletedBy'] as String?;
  DateTime? get completedAt => _date(j['CompletedAt']);
  DateTime? get customerNotifiedAt => _date(j['CustomerNotifiedAt']);
  String? get notifyError => j['NotifyError'] as String?;
  String? get orderCode => j['OrderCode'] as String?;
  String? get customerName => j['CustomerName'] as String?;
  String? get phone => j['Phone'] as String?;
  String? get address => j['Address'] as String?;
  String? get deliveryMethod => j['DeliveryMethod'] as String?;
  bool get isShip => deliveryMethod == 'delivery';
  String? get receivedBy => j['ReceivedBy'] as String?;
  DateTime? get receivedAt => _date(j['ReceivedAt']);
  String? get deliveredBy => j['DeliveredBy'] as String?;
  DateTime? get deliveredAt => _date(j['DeliveredAt']);
  bool get isRetail => kind == 'retail';
  String get createdBy => '${j['CreatedBy'] ?? ''}';
  DateTime? get createdAt => _date(j['CreatedAt']);

  /// Người sửa THÔNG TIN lần cuối (không tính làm bước quy trình)
  String? get editedBy => j['EditedBy'] as String?;
  DateTime? get editedAt => _date(j['EditedAt']);

  /// Thông tin đơn chat (chỉ bánh đặt): giá từng bánh, phí ship, cọc, chữ trên bánh, phụ kiện, ghi chú nội bộ
  OrderInfo? get order => j['Order'] is Map ? OrderInfo((j['Order'] as Map).cast<String, dynamic>()) : null;
  int? get workflowId => (j['WorkflowId'] as num?)?.toInt();

  /// Đã làm bước có tính kho thành phẩm → server không cho đổi sản phẩm (việc cũ chưa có bản chụp quy trình: không tính kho)
  bool get stockLocked {
    if (j['HasStepSnapshot'] != true) return false;
    final s = steps;
    for (var i = 0; i <= stepIndex && i < s.length; i++) {
      if (s[i].stock != 'none') return true;
    }
    return false;
  }

  /// Đổi quy trình chỉ được khi chưa làm bước nào
  bool get workflowLocked => stepIndex >= 0 || stepLog.isNotEmpty;

  List<TaskItem> get items =>
      ((j['Items'] as List?) ?? const []).map((e) => TaskItem.fromJson((e as Map).cast<String, dynamic>())).toList();
  List<TaskPhoto> get photos => _photos(j['Photos']);

  /// Ảnh mẫu khách gửi (để bếp làm theo)
  List<TaskPhoto> get refPhotos => _photos(j['RefPhotos']);
  List<ChecklistItem> get checklist =>
      ((j['Checklist'] as List?) ?? const []).map((e) => ChecklistItem((e as Map).cast<String, dynamic>())).toList();
  int get commentCount => (j['CommentCount'] as num?)?.toInt() ?? 0;

  bool get overdue => isOpen && dueAt != null && dueAt!.isBefore(DateTime.now());

  // ── Quy trình (Quản trị → Quy trình sản xuất) ──
  String? get workflowName => j['WorkflowName'] as String?;
  List<WorkflowStep> get steps => _steps(j['Steps']);

  /// Bước đã làm gần nhất (-1 = chưa làm bước nào)
  int get stepIndex => (j['StepIndex'] as num?)?.toInt() ?? -1;

  /// Bước bấm được tiếp theo (bước kế + bước sau nó nếu bước kế được bỏ qua)
  List<WorkflowStep> get nextSteps => _steps(j['NextSteps']);
  List<StepLogEntry> get stepLog =>
      ((j['StepLog'] as List?) ?? const []).map((e) => StepLogEntry((e as Map).cast<String, dynamic>())).toList();
  bool get isFinished => j['IsFinished'] == true;

  /// Lúc xong bước cuối quy trình (server mới); server cũ → lấy lần làm bước gần nhất
  DateTime? get finishedAt {
    final v = _date(j['FinishedAt']);
    if (v != null || !isFinished) return v;
    final log = stepLog;
    return log.isNotEmpty ? log.last.at : (deliveredAt ?? receivedAt ?? completedAt);
  }

  bool get hasThread => j['HasThread'] == true;

  /// Chuyến ship gần nhất qua Ahamove / Lalamove (null = chưa gọi ship / server cũ)
  ShipInfo? get ship => j['Ship'] is Map ? ShipInfo((j['Ship'] as Map).cast<String, dynamic>()) : null;

  /// Gọi ship được: đơn đi ship (bánh đặt / đơn sỉ), bánh đã xong, chưa có chuyến đang chạy
  bool get canCallShip =>
      (isOrder || isWholesale) &&
      isShip &&
      !isFinished &&
      (status == 'done' || status == 'received') &&
      !(ship?.active ?? false);

  /// Gọi nguyên liệu: phiếu xuất kho NVL sinh khi người nhận xác nhận (chờ kế toán duyệt)
  bool get isMaterial => kind == 'material';

  /// Kiểm kê cuối ca (tự tạo khi chốt ca POS)
  bool get isStocktake => kind == 'stocktake';

  /// Chuyển hàng thành phẩm giữa các kho (xưởng → cửa hàng) — không giấy tờ
  bool get isTransfer => kind == 'transfer';

  /// Cửa hàng / kho của việc (chuyển hàng: kho ĐẾN)
  int get storeId => (j['StoreId'] as num?)?.toInt() ?? 1;
  String get storeName => '${j['StoreName'] ?? ''}';

  /// Chuyển hàng: kho ĐI
  String get fromStoreName => '${j['FromStoreName'] ?? ''}';

  /// Chuyển hàng: báo cáo lệch khi nhận (+ quản lý xử lý)
  TransferDiscrepancy? get discrepancy =>
      j['Discrepancy'] is Map ? TransferDiscrepancy((j['Discrepancy'] as Map).cast<String, dynamic>()) : null;
  String? get invoiceCode => j['InvoiceCode'] as String?;
  String? get invoiceStatus => j['InvoiceStatus'] as String?; // pending | approved | rejected
  String? get invoiceError => j['InvoiceError'] as String?;

  /// "Gato đã xong" / "Chưa làm"
  String get currentStepLabel {
    if (status == 'cancelled') return 'Đã huỷ';
    final s = steps;
    return stepIndex >= 0 && stepIndex < s.length ? s[stepIndex].label : 'Chưa làm';
  }

  bool isFinalStep(WorkflowStep s) => steps.isNotEmpty && steps.last.key == s.key;
}

/// Chuyến ship qua hãng vận chuyển — khớp Ship ở server (mapTask, src/lib/production/tasks.ts).
class ShipInfo {
  ShipInfo(this.j);
  final Map<String, dynamic> j;
  int get id => (j['Id'] as num).toInt();
  String get provider => '${j['Provider'] ?? ''}';
  String get providerLabel => provider == 'ahamove'
      ? 'Ahamove'
      : provider == 'lalamove'
      ? 'Lalamove'
      : provider;

  /// booking | assigning | accepted | picked_up | completed | cancelled | failed
  String get status => '${j['Status'] ?? ''}';
  bool get active => const ['booking', 'assigning', 'accepted', 'picked_up'].contains(status);
  String get statusLabel => shipStatusLabel(status);
  String? get shareLink => j['ShareLink'] as String?;
  String? get driverName => j['DriverName'] as String?;
  String? get driverPhone => j['DriverPhone'] as String?;
  String? get driverPlate => j['DriverPlate'] as String?;
  int? get fee => (j['Fee'] as num?)?.toInt();
  bool get recipientPays => j['FeePayer'] == 'recipient';
  int get cod => (j['Cod'] as num?)?.toInt() ?? 0;
}

String shipStatusLabel(String s) =>
    const {
      'booking': 'Đang gửi yêu cầu',
      'assigning': 'Đang tìm tài xế',
      'accepted': 'Tài xế đang tới lấy hàng',
      'picked_up': 'Đang giao',
      'completed': 'Đã giao xong',
      'cancelled': 'Đã huỷ',
      'failed': 'Không giao được',
    }[s] ??
    s;

List<WorkflowStep> _steps(dynamic v) =>
    ((v as List?) ?? const []).map((e) => WorkflowStep((e as Map).cast<String, dynamic>())).toList();

/// 1 bước của quy trình — khớp WorkflowStep ở server (src/lib/production/workflows.ts).
class WorkflowStep {
  WorkflowStep(this.j);
  final Map<String, dynamic> j;
  String get key => '${j['key'] ?? ''}';
  String get label => '${j['label'] ?? ''}';

  /// Trạng thái việc sau bước: doing | done | received | delivered
  String get phase => '${j['phase'] ?? ''}';

  /// Ai xác nhận: kitchen (bếp) | store (cửa hàng) | manager (quản lý)
  String get actor => '${j['actor'] ?? 'kitchen'}';
  bool get requirePhoto => j['requirePhoto'] == true;
  int get minPhotos => requirePhoto ? ((j['minPhotos'] as num?)?.toInt() ?? 1).clamp(1, 40) : 0;

  /// Chụp riêng TỪNG chiếc (số ảnh = số bánh) — mỗi ảnh lên web cho khách chọn đúng chiếc
  bool get photoPerUnit => j['photoPerUnit'] == true;

  /// Tổ phụ trách bước (nhóm nhân sự) — tab tổ trên app
  int? get groupId => (j['groupId'] as num?)?.toInt();
  bool get requireChecklist => j['requireChecklist'] == true;

  /// Server tính: Id các mục checklist bắt buộc của bước (cài trong quy trình)
  List<String> get checklistIds => ((j['checklistIds'] as List?) ?? const []).map((e) => '$e').toList();
  bool get notifyCustomer => j['notifyCustomer'] == true;

  /// none | in (tăng kho thành phẩm) | out (giảm kho)
  String get stock => '${j['stock'] ?? 'none'}';
  bool get optional => j['optional'] == true;

  /// Chỉ áp dụng cho hàng cần ship (vd "Giao hàng")
  bool get onlyDelivery => j['onlyDelivery'] == true;

  /// Server tính: bước không áp dụng cho việc này (bước chỉ đơn ship ở đơn lấy tại CH) → ẩn
  bool get notApplicable => j['notApplicable'] == true;
  String? get hint => (j['hint'] as String?)?.trim().isEmpty ?? true ? null : j['hint'] as String;

  /// Gọi nguyên liệu: bước cuối — người nhận chụp ảnh + xác nhận đúng số lượng (pop-up) → phiếu xuất kho NVL
  bool get confirmQty => j['confirmQty'] == true;

  /// Kiểm kê cuối ca: bước cuối = bảng kiểm kê (theo dữ liệu · thực tế · tick khớp) → Hoàn thành
  bool get countStock => j['countStock'] == true;

  /// Chuyển hàng: bước cuối — cửa hàng nhận đếm số thực nhận (cho phép 0; lệch phải ghi lý do → báo quản lý)
  bool get receiveQty => j['receiveQty'] == true;

  /// Bước phải mở màn xác nhận (chụp ảnh / kiểm checklist / báo kho) thay vì bấm là xong
  bool get needsScreen =>
      requirePhoto || requireChecklist || checklistIds.isNotEmpty || stock != 'none' || confirmQty || countStock;
}

class StepLogEntry {
  StepLogEntry(this.j);
  final Map<String, dynamic> j;
  String get key => '${j['key'] ?? ''}';
  String get label => '${j['label'] ?? ''}';
  String get by => '${j['by'] ?? ''}';
  DateTime? get at => _date(j['at']);
  String? get note => j['note'] as String?;
  List<TaskPhoto> get photos => _photos(j['photos']);
  List<String> get stock => ((j['stock'] as List?) ?? const []).map((e) => '$e').toList();
}

/// Quy trình (để chọn khi lên việc).
class Workflow {
  Workflow(this.j);
  final Map<String, dynamic> j;
  int get id => (j['Id'] as num).toInt();
  String get name => '${j['Name'] ?? ''}';
  String get kind => '${j['Kind'] ?? ''}';
  bool get isDefault => j['IsDefault'] == true;
  String get description => '${j['Description'] ?? ''}';
  List<WorkflowStep> get steps => _steps(j['Steps']);
}

/// Quyền trên Công việc sản xuất (server trả kèm danh sách việc) → bấm được bước của nhóm nào.
class TaskRights {
  const TaskRights({this.view = true, this.create = false, this.edit = false});
  final bool view;
  final bool create;
  final bool edit;
  factory TaskRights.fromJson(Map<String, dynamic> j) =>
      TaskRights(view: j['view'] == true, create: j['create'] == true, edit: j['edit'] == true);
  bool canDo(WorkflowStep s) => switch (s.actor) {
    'manager' => create,
    'kitchen' => edit,
    _ => view,
  };
}

const actorLabels = {'kitchen': 'bếp', 'store': 'cửa hàng', 'manager': 'quản lý'};

const taskStatusLabels = {
  'todo': 'Chưa làm',
  'doing': 'Đang làm',
  'done': 'Đã xong',
  'received': 'CH đã nhận',
  'delivered': 'Đã giao khách',
  'cancelled': 'Đã huỷ',
};
const taskKindLabels = {
  'order': 'Bánh đặt',
  'retail': 'Bánh lẻ',
  'wholesale': 'Đơn sỉ',
  'ready': 'Bánh bán sẵn',
  'waste': 'Hủy hàng',
  'material': 'Gọi nguyên liệu',
  'stocktake': 'Kiểm kê cuối ca',
  'transfer': 'Chuyển hàng',
};

/// Báo cáo lệch khi nhận hàng chuyển — khớp TransferDiscrepancy (src/lib/production/transfers.ts).
class TransferDiscrepancy {
  TransferDiscrepancy(this.j);
  final Map<String, dynamic> j;
  String get reportedBy => '${j['reportedBy'] ?? ''}';
  String get reportedAt => '${j['reportedAt'] ?? ''}';
  String get note => '${j['note'] ?? ''}';
  List<Map<String, dynamic>> get lines => [
    for (final e in (j['lines'] as List? ?? const [])) (e as Map).cast<String, dynamic>(),
  ];
  Map<String, dynamic>? get resolved => j['resolved'] is Map ? (j['resolved'] as Map).cast<String, dynamic>() : null;
  bool get isResolved => resolved != null;
  bool get hasShortage => lines.any((l) => (l['received'] as num? ?? 0) < (l['sent'] as num? ?? 0));
  bool get hasSurplus => lines.any((l) => (l['received'] as num? ?? 0) > (l['sent'] as num? ?? 0));
}

const shortageLabels = {
  'loss': 'Ghi hao hụt (mất / hỏng khi vận chuyển)',
  'return': 'Trả lại kho đi (chưa gửi / để quên)',
  'found': 'Cửa hàng đếm sót, nhận thêm vào kho đến',
};
const surplusLabels = {'source': 'Kho đi gửi thừa, trừ thêm kho đi', 'dest': 'Cửa hàng đếm nhầm, trừ lại kho đến'};

/// Cách xử lý kiểm kê lệch — khớp src/lib/production/stocktakeRules.ts
const stocktakeActionLabels = {
  'damaged': 'Hỏng, vỡ chưa ghi huỷ',
  'lost': 'Mất, thiếu',
  'found': 'Nhập thiếu',
  'miscount': 'Đếm sai, giữ nguyên kho',
};
List<String> stocktakeActionsFor(num delta) =>
    delta < 0 ? const ['damaged', 'lost', 'miscount'] : const ['found', 'miscount'];

/// Cách quản lý đã chọn cho 1 món lệch (null = chưa xử lý)
String? stocktakeActionOf(Map<String, dynamic>? review, Map<String, dynamic> d) {
  for (final l in (review?['lines'] as List? ?? const []).whereType<Map>()) {
    if (l['menuItemId'] == d['menuItemId'] && l['name'] == d['name']) return l['action'] as String?;
  }
  return null;
}

const stocktakeStateLabels = {
  'counting': 'Chưa kiểm kê',
  'matched': 'Khớp hết',
  'pending': 'Lệch, chờ xử lý',
  'resolved': 'Lệch, đã xử lý',
};
const priorityLabels = ['Thấp', 'Bình thường', 'Cao', 'Gấp'];

/// Đơn vị gợi ý khi nhập món (giống cách ghi trên Trello: 5h = 5 hộp, 15 lốc).
const unitSuggestions = ['hộp', 'lốc', 'cái', 'kg', 'khay', 'túi', 'set'];

/// Cửa hàng / xưởng (nhiều cửa hàng). `kind`: store | production.
class StoreBrief {
  StoreBrief({required this.id, required this.code, required this.name, required this.kind});
  final int id;
  final String code;
  final String name;
  final String kind;

  bool get isProduction => kind == 'production';

  factory StoreBrief.fromJson(Map<String, dynamic> j) => StoreBrief(
    id: (j['Id'] as num).toInt(),
    code: '${j['Code'] ?? ''}',
    name: '${j['Name'] ?? ''}',
    kind: '${j['Kind'] ?? 'store'}',
  );
}
