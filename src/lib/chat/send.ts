import { getAccount, getThreadContext, saveMessage, ChatChannel, ChatAccountRow } from './store';
import { sendFbAttachment, sendFbText } from './facebook';
import { sendZaloOAFile, sendZaloOAText } from './zaloOA';
import { sendZaloPersonalFile, sendZaloPersonalText } from './zaloPersonal';
import { saveUpload, StoredFile } from './files';

async function loadTarget(threadId: number) {
  const t = await getThreadContext(threadId);
  if (!t) throw new Error('Không tìm thấy hội thoại');
  const account = await getAccount(t.AccountId);
  if (!account || !account.IsActive) throw new Error('Tài khoản kênh đã bị ngắt kết nối');
  return { account, uid: t.PlatformThreadId as string, channel: account.Channel as ChatChannel };
}

/** Gửi tin văn bản vào 1 thread (bất kể kênh) và lưu vào lịch sử. */
export async function sendTextToThread(threadId: number, text: string, sentBy: string, opts?: { storeAs?: string }) {
  const { account, uid, channel } = await loadTarget(threadId);

  let platformMsgId: string | null = null;
  if (channel === 'facebook') platformMsgId = await sendFbText(account, uid, text);
  else if (channel === 'zalo_oa') platformMsgId = await sendZaloOAText(account, uid, text);
  else if (channel === 'zalo_personal') platformMsgId = await sendZaloPersonalText(account.Id, uid, text);
  else throw new Error('Kênh không hỗ trợ');

  return saveMessage({
    accountId: account.Id,
    channel,
    platformUserId: uid,
    platformMsgId,
    direction: 'out',
    msgType: 'text',
    // storeAs: nội dung lưu vào Hộp thư khác nội dung gửi (vd mã OTP → che mã để nhân viên không đọc được)
    content: opts?.storeAs ?? text,
    senderName: sentBy,
    sentBy,
    sentAt: new Date(),
  });
}

export interface UploadInput {
  data: Buffer;
  name: string;
  mime?: string;
}

async function sendOneFile(account: ChatAccountRow, channel: ChatChannel, uid: string, f: StoredFile, origin: string) {
  const publicUrl = origin + f.path;
  if (channel === 'facebook') return { msgId: await sendFbAttachment(account, uid, f), asLink: false };
  if (channel === 'zalo_oa') return sendZaloOAFile(account, uid, f, publicUrl);
  if (channel === 'zalo_personal') return { msgId: await sendZaloPersonalFile(account.Id, uid, f), asLink: false };
  throw new Error('Kênh không hỗ trợ');
}

/**
 * Gửi ảnh/tệp (+ lời nhắn tuỳ chọn) vào thread. Mỗi tệp là 1 tin riêng, lời nhắn gửi sau cùng.
 * Tệp được lưu trên server trước (để hiển thị lại trong app, và làm URL công khai cho Zalo OA).
 * Lỗi giữa chừng: các tin đã gửi vẫn được lưu, lỗi nêu rõ số tệp đã gửi.
 */
export async function sendFilesToThread(threadId: number, files: UploadInput[], text: string, sentBy: string, origin: string) {
  await loadTarget(threadId); // báo lỗi kênh/hội thoại trước khi ghi tệp ra đĩa
  // Kiểm tra & lưu toàn bộ trước khi gửi để không gửi dở dang vì 1 tệp sai định dạng
  const stored: StoredFile[] = [];
  for (const f of files) stored.push(await saveUpload(f.data, f.name, f.mime));
  return sendStoredFilesToThread(threadId, stored, text, sentBy, origin);
}

/** Như sendFilesToThread nhưng với tệp đã lưu sẵn (vd ảnh bánh của công việc sản xuất). */
export async function sendStoredFilesToThread(threadId: number, stored: StoredFile[], text: string, sentBy: string, origin: string) {
  const { account, uid, channel } = await loadTarget(threadId);
  const messageIds: number[] = [];
  let sent = 0;
  for (const f of stored) {
    try {
      const r = await sendOneFile(account, channel, uid, f, origin);
      const saved = await saveMessage({
        accountId: account.Id,
        channel,
        platformUserId: uid,
        platformMsgId: r.msgId,
        direction: 'out',
        msgType: f.kind === 'image' ? 'image' : 'file',
        content: r.asLink ? `📎 ${f.name} (gửi dạng link tải)` : null,
        attachments: [{ type: f.kind, url: f.path, name: f.name }],
        senderName: sentBy,
        sentBy,
        sentAt: new Date(),
      });
      messageIds.push(saved.messageId);
      sent++;
    } catch (e) {
      const msg = (e as Error).message;
      throw new Error(sent > 0 ? `Đã gửi ${sent}/${stored.length} tệp. Lỗi ở "${f.name}": ${msg}` : `Không gửi được "${f.name}": ${msg}`);
    }
  }
  if (text) {
    const r = await sendTextToThread(threadId, text, sentBy);
    messageIds.push(r.messageId);
  }
  return { messageIds };
}
