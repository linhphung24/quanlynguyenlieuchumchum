import { companyHeaderHtml, escHtml, printA4, signHtml } from '@/lib/printA4';
import { toVietnameseWords } from '@/lib/amountInWords';
import { fmtVnd } from '@/lib/utils';
import { CONTRACT_TYPE_LABELS, ContractType } from '@/lib/hr/contractRules';
import type { ContractPerson, ContractRow } from './HrContractsPage';

const dmy = (d: string | null | undefined) => (d ? d.split('-').reverse().join('/') : '......./......./.............');
const orDots = (s: string | null | undefined) => (s ? escHtml(s) : '........................................');
const longDate = (d: string | null) => {
  if (!d) return 'ngày ..... tháng ..... năm ........';
  const [y, m, x] = d.split('-');
  return `ngày ${x} tháng ${m} năm ${y}`;
};
const TITLES: Record<ContractType, string> = {
  probation: 'Hợp đồng thử việc',
  fixed: 'Hợp đồng lao động',
  indefinite: 'Hợp đồng lao động',
  training: 'Hợp đồng đào tạo nghề',
  service: 'Hợp đồng dịch vụ',
};

/** In hợp đồng / phụ lục A4 theo mẫu chung (các nội dung chính ở Điều 21 Bộ luật Lao động 2019). Mức lương chưa mở khoá → để trống. */
export function printContract(c: ContractRow, parent: ContractRow | null, p: ContractPerson | undefined, signer: { name: string; title: string }): boolean {
  const appendix = c.Kind === 'appendix';
  const title = appendix ? 'Phụ lục hợp đồng' : TITLES[c.Type];
  const labor = c.Type === 'fixed' || c.Type === 'indefinite';
  const pay = c.BaseSalary
    ? `${fmtVnd(c.BaseSalary)} đồng (${escHtml(toVietnameseWords(c.BaseSalary))})${labor || c.Type === 'probation' ? ' mỗi tháng' : ''}`
    : '........................................ đồng';
  const li = (items: (string | false)[]) => items.filter(Boolean).map((x) => `<div>- ${x}</div>`).join('');
  return printA4(`${title} ${c.ContractNo}`, (company) => {
    const partyA = `<h3>Bên A: ${appendix || labor || c.Type === 'probation' ? 'Người sử dụng lao động' : 'Công ty'}</h3>
      <div>${orDots(company?.Name)}. Mã số thuế: ${orDots(company?.TaxCode)}</div>
      <div>Địa chỉ: ${orDots(company?.Address)}. Điện thoại: ${orDots(company?.Phone)}</div>
      <div>Đại diện: ${orDots(signer.name)}. Chức vụ: ${orDots(signer.title)}</div>`;
    const partyB = `<h3>Bên B: ${appendix || labor || c.Type === 'probation' ? 'Người lao động' : 'Người thực hiện'}</h3>
      <div>Họ và tên: <b>${orDots(p?.Name || c.UserName)}</b>. Ngày sinh: ${dmy(p?.Birthday)}. Giới tính: ${p?.Gender === 'male' ? 'Nam' : p?.Gender === 'female' ? 'Nữ' : '........'}</div>
      <div>Số CCCD: ${orDots(p?.IdNumber)}. Cấp ngày: ${dmy(p?.IdIssueDate)}. Nơi cấp: ${orDots(p?.IdIssuePlace)}</div>
      <div>Địa chỉ: ${orDots(p?.Address)}. Điện thoại: ${orDots(p?.Phone)}</div>`;
    const body = appendix
      ? `<div>Hai bên thống nhất sửa đổi, bổ sung hợp đồng số ${orDots(parent?.ContractNo)} như sau:</div>
         <h3>Điều 1. Nội dung sửa đổi, bổ sung</h3>
         <div style="white-space:pre-wrap">${escHtml(c.Content)}</div>
         ${c.BaseSalary ? `<div>Mức lương: ${pay}.</div>` : ''}
         <h3>Điều 2. Hiệu lực</h3>
         <div>Phụ lục có hiệu lực từ ngày ${dmy(c.StartDate)}. Các nội dung khác của hợp đồng giữ nguyên. Phụ lục không thay đổi thời hạn của hợp đồng.</div>`
      : `<h3>Điều 1. Loại hợp đồng, công việc và địa điểm</h3>
         ${li([
           `Loại hợp đồng: ${CONTRACT_TYPE_LABELS[c.Type]}.`,
           `Thời hạn: từ ngày ${dmy(c.StartDate)}${c.EndDate ? ` đến hết ngày ${dmy(c.EndDate)}` : ', không xác định ngày kết thúc'}.`,
           `Chức danh, công việc: ${orDots(c.Position || p?.Position)}.`,
           `Địa điểm làm việc: ${orDots(c.Workplace || company?.Address)}.`,
         ])}
         <h3>Điều 2. Thời giờ làm việc, nghỉ ngơi</h3>
         ${li([`Thời giờ làm việc: ${orDots(c.WorkingTime)}.`, (labor || c.Type === 'probation') && 'Nghỉ hằng tuần, nghỉ lễ, nghỉ hằng năm theo quy định của pháp luật và nội quy công ty.'])}
         <h3>Điều 3. ${labor || c.Type === 'probation' ? 'Tiền lương và bảo hiểm' : 'Thù lao'}</h3>
         ${li([
           `Mức ${labor || c.Type === 'probation' ? 'lương' : 'thù lao'}: ${pay}.`,
           !!c.AllowanceText && `Phụ cấp, khoản bổ sung: ${escHtml(c.AllowanceText)}.`,
           'Hình thức trả: chuyển khoản hoặc tiền mặt, mỗi tháng một lần. Tiền thưởng, nâng lương theo quy chế công ty.',
           labor && `Hai bên đóng BHXH, BHYT, BHTN theo quy định của pháp luật${c.InsuranceSalary ? `, mức lương làm căn cứ đóng: ${fmtVnd(c.InsuranceSalary)} đồng mỗi tháng` : ''}.`,
         ])}
         <h3>Điều 4. Quyền và nghĩa vụ của Bên B</h3>
         ${li(['Được trả lương đúng hạn, được trang bị bảo hộ lao động và đào tạo cần cho công việc.', 'Hoàn thành công việc đã thoả thuận, chấp hành nội quy, quy định về an toàn thực phẩm và an toàn lao động.', 'Giữ bí mật công thức và thông tin kinh doanh của công ty.'])}
         <h3>Điều 5. Quyền và nghĩa vụ của Bên A</h3>
         ${li(['Bảo đảm việc làm và trả đủ, đúng hạn các khoản đã thoả thuận.', 'Điều hành, phân công công việc và xử lý vi phạm theo nội quy và pháp luật.'])}
         <h3>Điều 6. Điều khoản chung</h3>
         ${li([
           c.Type === 'probation' && 'Trong thời gian thử việc, mỗi bên có quyền huỷ bỏ hợp đồng mà không cần báo trước và không phải bồi thường. Khi kết thúc thử việc, Bên A thông báo kết quả cho Bên B.',
           'Những nội dung không ghi trong hợp đồng thực hiện theo quy định của pháp luật hiện hành.',
           `Hợp đồng lập thành 02 bản có giá trị như nhau, mỗi bên giữ 01 bản, có hiệu lực từ ngày ${dmy(c.StartDate)}.`,
         ])}`;
    return `${companyHeaderHtml(company)}
      <div class="c" style="margin-top:12px"><b>CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập - Tự do - Hạnh phúc</b></div>
      <h1>${escHtml(title)}</h1><div class="no">Số: ${escHtml(c.ContractNo)}</div>
      <div>Hôm nay, ${longDate(c.SignDate)}, chúng tôi gồm:</div>
      ${partyA}${partyB}
      <div style="margin-top:8px">Hai bên thoả thuận ký kết và cam kết thực hiện các điều khoản sau:</div>
      ${body}
      <div style="height:14px"></div>
      ${signHtml([{ title: 'Bên B', name: p?.Name || c.UserName }, { title: 'Bên A', name: signer.name }])}`;
  });
}
