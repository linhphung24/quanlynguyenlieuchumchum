import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../api.dart';
import '../chat_services.dart';
import '../../../config.dart';
import '../models.dart';
import '../realtime.dart';
import '../../sales/sales_format.dart';
import 'order_invoice.dart';
import 'thread_orders.dart';
import 'widgets.dart';

class ThreadScreen extends StatefulWidget {
  const ThreadScreen({super.key, required this.threadId, this.preview});
  final int threadId;

  /// Dữ liệu từ danh sách để hiện tiêu đề ngay trong lúc tải.
  final ChatThread? preview;

  @override
  State<ThreadScreen> createState() => _ThreadScreenState();
}

class _ThreadScreenState extends State<ThreadScreen> {
  late ChatServices _s;
  StreamSubscription<ChatEvent>? _sub;
  final _text = TextEditingController();
  final _scroll = ScrollController();
  final _picker = ImagePicker();

  ChatThread? _thread;
  String? _customerName;
  List<ChatMessage> _messages = [];
  bool _loading = true;
  bool _hasMore = false;
  bool _loadingOlder = false;
  bool _sending = false;
  String? _error;
  ThreadOrdersData? _orders;

  /// Trợ lý AI gợi ý trả lời (server bật ở Cài đặt kênh chat → Trợ lý AI). Server cũ không có API → ẩn nút.
  bool _aiEnabled = false;
  bool _aiBusy = false;

  ApiClient get _api => _s.session.api;
  String get _base => '/api/chat/threads/${widget.threadId}';

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_sub != null) return;
    _s = ChatScope.of(context);
    _s.openThreadId = widget.threadId;
    _thread = widget.preview;
    _sub = _s.realtime.events.listen(_onEvent);
    _scroll.addListener(_onScroll);
    _load();
  }

  @override
  void dispose() {
    if (_s.openThreadId == widget.threadId) _s.openThreadId = null;
    _sub?.cancel();
    _text.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _applyThread(Map<String, dynamic> d) {
    _thread = ChatThread.fromJson((d['thread'] as Map).cast<String, dynamic>());
    final c = d['customer'];
    _customerName = c is Map ? asStr(c['Name']) : null;
  }

  List<ChatMessage> _parse(dynamic list) => ((list as List?) ?? const [])
      .whereType<Map>()
      .map((m) => ChatMessage.fromJson(m.cast<String, dynamic>()))
      .toList();

  Future<void> _load() async {
    try {
      final d = await _api.get(_base, query: {'limit': 50});
      if (!mounted) return;
      setState(() {
        _applyThread(d as Map<String, dynamic>);
        _messages = _parse(d['messages']);
        _hasMore = d['hasMore'] == true;
        _error = null;
      });
      if ((_thread?.unreadCount ?? 0) > 0) _markRead();
      _loadOrders();
      _loadAi();
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  /// Đơn khách đã đặt khớp SĐT (server cũ chưa có API → bỏ qua, không báo lỗi)
  Future<void> _loadOrders() async {
    try {
      final d = await fetchThreadOrders(_api, widget.threadId);
      if (mounted) setState(() => _orders = d);
    } catch (_) {}
  }

  Future<void> _openOrders() async {
    final o = await showThreadOrders(context, _s.session, widget.threadId, initial: _orders);
    if (o != null && mounted) return _sendInvoice(o);
    _loadOrders();
  }

  /// Xem trước hóa đơn + QR của đơn rồi gửi vào hội thoại
  Future<void> _sendInvoice(ThreadOrder o) async {
    final t = _thread;
    final channel = channelLabels[t?.channel];
    final sent = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => OrderInvoiceScreen(
          api: _api,
          threadId: widget.threadId,
          orderId: o.id,
          recipient: '${t?.title ?? 'khách'}${channel != null ? ' qua $channel' : ''}',
          isGroup: t?.isGroup ?? false,
        ),
      ),
    );
    _loadOrders();
    if (sent == true) await _fetchNew();
  }

  Future<void> _fetchNew() async {
    try {
      final q = <String, dynamic>{'limit': 100};
      if (_messages.isNotEmpty) q['after'] = _messages.last.id;
      final d = await _api.get(_base, query: q);
      if (!mounted) return;
      final fresh = _parse(d['messages']);
      setState(() {
        _applyThread(d as Map<String, dynamic>);
        final ids = _messages.map((m) => m.id).toSet();
        _messages = [..._messages, ...fresh.where((m) => !ids.contains(m.id))];
      });
    } catch (_) {}
  }

  Future<void> _loadOlder() async {
    if (_loadingOlder || !_hasMore || _messages.isEmpty) return;
    setState(() => _loadingOlder = true);
    try {
      final d = await _api.get(_base, query: {'limit': 50, 'before': _messages.first.id});
      if (!mounted) return;
      setState(() {
        _messages = [..._parse(d['messages']), ..._messages];
        _hasMore = d['hasMore'] == true;
      });
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _loadingOlder = false);
    }
  }

  // Danh sách đảo ngược: cuộn lên đầu cũ = cuối danh sách
  void _onScroll() {
    if (_scroll.position.pixels > _scroll.position.maxScrollExtent - 300) _loadOlder();
  }

  void _onEvent(ChatEvent e) {
    if (e.type == 'ready' || e.type == 'poll') {
      _fetchNew();
    } else if (e.type == 'message' && e.threadId == widget.threadId) {
      _fetchNew();
      if (e.direction == 'in') _markRead();
    } else if (e.type == 'thread' && e.threadId == widget.threadId) {
      _fetchNew();
    } else if (e.type == 'order') {
      _loadOrders(); // đơn đổi trạng thái / tiền vừa về
    }
  }

  bool _leftUnread = false;

  void _markRead() {
    if (_leftUnread) return;
    _api.patch(_base, data: {'read': true}).catchError((_) => null);
  }

  /// Đánh dấu chưa đọc rồi quay lại hộp thư (ở lại màn này sẽ tự đánh dấu đã đọc khi có tin mới)
  Future<void> _markUnread() async {
    try {
      _leftUnread = true;
      await _api.patch(_base, data: {'unread': true});
      if (mounted) Navigator.of(context).maybePop();
    } catch (e) {
      _leftUnread = false;
      if (mounted) showSnack(context, errorMessage(e), error: true);
    }
  }

  Future<void> _patch(Map<String, dynamic> body) async {
    try {
      await _api.patch(_base, data: body);
      await _fetchNew();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    }
  }

  Future<void> _loadAi() async {
    try {
      final d = await _api.get('/api/ai/settings');
      final f = (d is Map ? d['features'] : null) as Map?;
      if (mounted) setState(() => _aiEnabled = f?['chatSuggest'] == true);
    } catch (_) {
      // Server cũ / lỗi mạng → không hiện nút AI
    }
  }

  /// Ô soạn trống → AI soạn câu trả lời; đã gõ ý ngắn → AI viết lại cho lịch sự, đủ ý. Không tự gửi.
  Future<void> _aiSuggest() async {
    if (_aiBusy) return;
    setState(() => _aiBusy = true);
    try {
      final d = await _api.post('$_base/ai', data: {'action': 'suggest', 'draft': _text.text});
      final reply = (d is Map ? d['reply'] : null)?.toString() ?? '';
      if (mounted && reply.isNotEmpty) {
        _text.text = reply;
        _text.selection = TextSelection.collapsed(offset: reply.length);
      }
    } catch (e) {
      if (mounted) showSnack(context, 'AI: ${errorMessage(e)}', error: true);
    } finally {
      if (mounted) setState(() => _aiBusy = false);
    }
  }

  Future<void> _sendText() async {
    final text = _text.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    try {
      await _api.post('$_base/send', data: {'text': text});
      _text.clear();
      await _fetchNew();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _sendImages({required bool camera}) async {
    List<XFile> files;
    try {
      if (camera) {
        final f = await _picker.pickImage(source: ImageSource.camera, maxWidth: 1920, imageQuality: 85);
        files = f == null ? [] : [f];
      } else {
        files = await _picker.pickMultiImage(maxWidth: 1920, imageQuality: 85);
      }
    } catch (e) {
      if (mounted) showSnack(context, 'Không mở được ảnh: $e', error: true);
      return;
    }
    if (files.isEmpty) return;
    if (files.length > 10) files = files.sublist(0, 10);
    setState(() => _sending = true);
    try {
      final form = FormData();
      final text = _text.text.trim();
      if (text.isNotEmpty) form.fields.add(MapEntry('text', text));
      for (final f in files) {
        form.files.add(
          MapEntry(
            'files',
            MultipartFile.fromBytes(await f.readAsBytes(), filename: f.name.isEmpty ? 'anh.jpg' : f.name),
          ),
        );
      }
      await _api.post('$_base/send', data: form);
      if (text.isNotEmpty) _text.clear();
    } catch (e) {
      if (mounted) showSnack(context, errorMessage(e), error: true);
    } finally {
      // Lỗi giữa chừng thì phần đã gửi vẫn nằm trong lịch sử → luôn làm mới
      await _fetchNew();
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = _thread;
    final title = _customerName ?? t?.displayName ?? widget.preview?.title ?? 'Khách hàng';
    final multi = _s.accountCount > 1;
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        title: Row(
          children: [
            ChatAvatar(url: t?.avatarUrl, name: title, channel: t?.channel ?? 'facebook', size: 36),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                  ),
                  if (t != null)
                    Row(
                      children: [
                        Text(
                          '${channelLabels[t.channel] ?? t.channel} · ',
                          style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
                        ),
                        Flexible(
                          child: AccountTag(
                            name: t.accountName,
                            avatar: t.accountAvatar,
                            channel: t.channel,
                            fontSize: 12,
                          ),
                        ),
                      ],
                    ),
                ],
              ),
            ),
          ],
        ),
        actions: [
          if (_orders != null && _orders!.orders.isNotEmpty)
            IconButton(
              tooltip: 'Đơn hàng của khách',
              onPressed: _openOrders,
              icon: Badge(
                isLabelVisible: _orders!.activeCount > 0,
                label: Text('${_orders!.activeCount}'),
                child: const Icon(Icons.receipt_long_outlined),
              ),
            ),
          if (t != null)
            PopupMenuButton<String>(
              onSelected: (v) {
                if (v == 'assign') _patch({'assignTo': 'me'});
                if (v == 'done') _patch({'status': t.status == 'done' ? 'open' : 'done'});
                if (v == 'unread') _markUnread();
              },
              itemBuilder: (_) => [
                if (t.assignedTo != _s.session.displayName)
                  const PopupMenuItem(value: 'assign', child: Text('Nhận xử lý')),
                PopupMenuItem(value: 'done', child: Text(t.status == 'done' ? 'Mở lại hội thoại' : 'Đánh dấu đã xong')),
                const PopupMenuItem(value: 'unread', child: Text('Đánh dấu chưa đọc')),
              ],
            ),
        ],
      ),
      backgroundColor: const Color(Brand.bg),
      body: Column(
        children: [
          if (t?.assignedTo != null)
            Container(
              width: double.infinity,
              color: const Color(Brand.cream),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              child: Text(
                'Phụ trách: ${t!.assignedTo}${t.status == 'done' ? ' · đã xong' : ''}',
                style: const TextStyle(fontSize: 12, color: Color(Brand.muted)),
              ),
            ),
          if (_orders != null && _orders!.activeCount > 0) _ordersBanner(_orders!),
          Expanded(child: _buildMessages(multi, t)),
          _buildComposer(t, multi),
        ],
      ),
    );
  }

  Widget _ordersBanner(ThreadOrdersData d) {
    final first = d.orders.firstWhere((o) => o.isActive);
    final more = d.activeCount - 1;
    final kitchen = first.kitchenText;
    return Material(
      color: const Color(Brand.warnBgLight),
      child: InkWell(
        onTap: _openOrders,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.fromLTRB(12, 6, 8, 6),
          decoration: const BoxDecoration(
            border: Border(bottom: BorderSide(color: Color(Brand.line))),
          ),
          child: Row(
            children: [
              const Icon(Icons.receipt_long_outlined, size: 18, color: Color(Brand.warn)),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  '${first.canInvoice ? '${first.paid ? 'Đã thanh toán' : 'Còn ${fmtMoney(first.remain)}'} · ' : ''}'
                  '${first.code} · ${orderStatusLabels[first.status] ?? first.status}'
                  '${kitchen != null ? ' · $kitchen' : ''}'
                  '${more > 0 ? ' · +$more đơn khác' : ''}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 12, color: Color(Brand.warn), fontWeight: FontWeight.w600),
                ),
              ),
              if (first.canInvoice)
                TextButton(
                  style: TextButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 8)),
                  onPressed: () => _sendInvoice(first),
                  child: Text(first.invoiceSentAt != null ? 'Gửi lại hóa đơn' : 'Gửi hóa đơn'),
                )
              else
                const Text(
                  'Xem',
                  style: TextStyle(fontSize: 12, color: Color(Brand.link), fontWeight: FontWeight.w700),
                ),
              const Icon(Icons.chevron_right, size: 18, color: Color(Brand.orange)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildMessages(bool multi, ChatThread? t) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(_error!, style: TextStyle(color: Color(Brand.danger))),
        ),
      );
    }
    // Dòng hiển thị theo thứ tự mới nhất trước (ListView reverse) + chèn mốc ngày
    final rows = <Widget>[];
    for (var i = _messages.length - 1; i >= 0; i--) {
      final m = _messages[i];
      rows.add(
        _Bubble(message: m, accountName: multi ? t?.accountName : null, api: _api, isGroup: t?.isGroup ?? false),
      );
      final prev = i > 0 ? _messages[i - 1] : null;
      if (prev == null || !_sameDay(prev.sentAt, m.sentAt)) rows.add(_DayChip(fmtDay(m.sentAt)));
    }
    if (_loadingOlder) {
      rows.add(
        const Padding(
          padding: EdgeInsets.all(12),
          child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
        ),
      );
    }
    return ListView(
      controller: _scroll,
      reverse: true,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      children: rows,
    );
  }

  bool _sameDay(DateTime a, DateTime b) => a.year == b.year && a.month == b.month && a.day == b.day;

  Widget _buildComposer(ChatThread? t, bool multi) {
    if (t != null && !t.accountActive) {
      return SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Text(
            'Tài khoản kênh này đã ngắt kết nối, không thể gửi tin.',
            style: TextStyle(color: Color(Brand.danger), fontSize: 13),
          ),
        ),
      );
    }
    return Material(
      color: Colors.white,
      elevation: 4,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(6, 6, 6, 6),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (multi && t != null)
                Padding(
                  padding: const EdgeInsets.fromLTRB(8, 0, 8, 4),
                  child: Row(
                    children: [
                      const Text('Gửi từ: ', style: TextStyle(fontSize: 12, color: Color(Brand.muted))),
                      Flexible(
                        child: AccountTag(
                          name: t.accountName,
                          avatar: t.accountAvatar,
                          channel: t.channel,
                          fontSize: 12,
                          bold: true,
                        ),
                      ),
                    ],
                  ),
                ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  IconButton(
                    tooltip: 'Chụp ảnh',
                    icon: const Icon(Icons.photo_camera_outlined),
                    onPressed: _sending ? null : () => _sendImages(camera: true),
                  ),
                  IconButton(
                    tooltip: 'Gửi ảnh',
                    icon: const Icon(Icons.image_outlined),
                    onPressed: _sending ? null : () => _sendImages(camera: false),
                  ),
                  if (_aiEnabled)
                    IconButton(
                      tooltip: 'AI gợi ý trả lời (gõ sẵn ý ngắn để AI viết lại)',
                      color: const Color(Brand.orange),
                      icon: _aiBusy
                          ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                          : const Icon(Icons.auto_awesome),
                      onPressed: _aiBusy || _sending ? null : _aiSuggest,
                    ),
                  Expanded(
                    child: TextField(
                      controller: _text,
                      minLines: 1,
                      maxLines: 5,
                      maxLength: 2000,
                      textCapitalization: TextCapitalization.sentences,
                      decoration: const InputDecoration(
                        hintText: 'Nhập tin nhắn…',
                        counterText: '',
                        isDense: true,
                        border: OutlineInputBorder(borderRadius: BorderRadius.all(Radius.circular(20))),
                        contentPadding: EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Gửi',
                    color: const Color(Brand.orange),
                    icon: _sending
                        ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                        : const Icon(Icons.send),
                    onPressed: _sending ? null : _sendText,
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _DayChip extends StatelessWidget {
  const _DayChip(this.label);
  final String label;

  @override
  Widget build(BuildContext context) => Center(
    child: Container(
      margin: const EdgeInsets.symmetric(vertical: 10),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(color: const Color(0x0F000000), borderRadius: BorderRadius.circular(12)),
      child: Text(label, style: const TextStyle(fontSize: 12, color: Color(Brand.muted))),
    ),
  );
}

/// Nhật ký cuộc gọi: dòng nhỏ ở giữa, không phải bong bóng tin nhắn
class _CallLine extends StatelessWidget {
  const _CallLine({required this.message});
  final ChatMessage message;

  @override
  Widget build(BuildContext context) {
    final m = message;
    final text = m.content ?? 'Cuộc gọi';
    final missed = text.toLowerCase().contains('nhỡ');
    final color = missed ? Color(Brand.danger) : Color(Brand.muted);
    return Center(
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 6),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(
          color: missed ? Color(Brand.dangerBgLight) : Colors.white,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: missed ? Color(Brand.dangerSoft) : Color(Brand.line)),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              missed ? Icons.phone_missed : (m.isOut ? Icons.call_made : Icons.call_received),
              size: 16,
              color: color,
            ),
            const SizedBox(width: 6),
            Flexible(
              child: Text(
                '${m.isOut ? 'Gọi đi' : 'Khách gọi'} · $text · ${fmtHm(m.sentAt)}',
                style: TextStyle(fontSize: 12.5, color: color),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble({required this.message, required this.accountName, required this.api, this.isGroup = false});
  final ChatMessage message;

  /// Hội thoại nhóm → hiện tên người gửi trên tin đến.
  final bool isGroup;

  /// Có giá trị khi cửa hàng có nhiều tài khoản → ghi tên tài khoản dưới tin gửi đi.
  final String? accountName;
  final ApiClient api;

  @override
  Widget build(BuildContext context) {
    final m = message;
    final out = m.isOut;
    if (m.msgType == 'call') return _CallLine(message: m);
    final bg = out ? const Color(Brand.orange) : Colors.white;
    final fg = out ? Colors.white : Color(Brand.brown);
    final children = <Widget>[];
    for (final a in m.attachments) {
      final url = api.absoluteUrl(a.thumb ?? a.url);
      if (a.isImage) {
        children.add(
          GestureDetector(
            onTap: () =>
                Navigator.of(context)
                    .push(MaterialPageRoute<void>(builder: (_) => _ImageViewer(url: api.absoluteUrl(a.url)))),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 240, maxHeight: 260),
                child: CachedNetworkImage(
                  imageUrl: url,
                  fit: BoxFit.cover,
                  placeholder: (_, _) => const SizedBox(
                    width: 160,
                    height: 120,
                    child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
                  ),
                  errorWidget: (_, _, _) =>
                      const SizedBox(width: 160, height: 60, child: Center(child: Icon(Icons.broken_image_outlined))),
                ),
              ),
            ),
          ),
        );
      } else {
        children.add(
          InkWell(
            onTap: () => launchUrl(Uri.parse(api.absoluteUrl(a.url)), mode: LaunchMode.externalApplication),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.attach_file, size: 16, color: fg),
                Flexible(
                  child: Text(
                    a.name ?? 'Tệp đính kèm',
                    style: TextStyle(color: fg, decoration: TextDecoration.underline, decorationColor: fg),
                  ),
                ),
              ],
            ),
          ),
        );
      }
      children.add(const SizedBox(height: 4));
    }
    final text =
        m.content ??
        (m.attachments.isEmpty ? (m.msgType == 'sticker' ? '[Sticker]' : '[Tin nhắn không hỗ trợ hiển thị]') : null);
    if (text != null) children.add(SelectableText(text, style: TextStyle(color: fg, fontSize: 15, height: 1.3)));

    final meta = [
      if (out) m.sentBy ?? 'Gửi từ app gốc',
      if (out && accountName != null) accountName!,
      fmtHm(m.sentAt),
    ].join(' · ');

    return Align(
      alignment: out ? Alignment.centerRight : Alignment.centerLeft,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.8),
        child: Column(
          crossAxisAlignment: out ? CrossAxisAlignment.end : CrossAxisAlignment.start,
          children: [
            if (isGroup && !out && (m.senderName ?? '').isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(left: 4, top: 6),
                child: Text(
                  m.senderName!,
                  style: const TextStyle(fontSize: 12, color: Color(Brand.muted), fontWeight: FontWeight.w600),
                ),
              ),
            Container(
              margin: const EdgeInsets.only(top: 4),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: bg,
                border: out ? null : Border.all(color: Color(Brand.line)),
                borderRadius: BorderRadius.only(
                  topLeft: const Radius.circular(16),
                  topRight: const Radius.circular(16),
                  bottomLeft: Radius.circular(out ? 16 : 4),
                  bottomRight: Radius.circular(out ? 4 : 16),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: children,
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
              child: Text(meta, style: const TextStyle(fontSize: 12, color: Color(Brand.faint))),
            ),
          ],
        ),
      ),
    );
  }
}

class _ImageViewer extends StatelessWidget {
  const _ImageViewer({required this.url});
  final String url;

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Colors.black,
    appBar: AppBar(backgroundColor: Colors.black, foregroundColor: Colors.white),
    body: Center(
      child: InteractiveViewer(
        maxScale: 5,
        child: CachedNetworkImage(imageUrl: url, fit: BoxFit.contain),
      ),
    ),
  );
}
