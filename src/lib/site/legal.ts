import { getCompanyInfo } from '@/lib/services/companyInfoService';
import { getShopSettings, preorderRules, type ShopSettings } from '@/lib/shop/settings';
import { listStores } from '@/lib/stores';
import { getBankAccount } from '@/lib/shop/payment';
import { getAiSettings } from '@/lib/ai/settings';

/**
 * Thông tin pháp lý công khai của website bán hàng (chân trang shop + trang giới thiệu + trang chính sách).
 * Nguồn: Thông tin công ty (tên, địa chỉ trụ sở, MST, SĐT) + Cửa hàng online → Cài đặt → Thông tin pháp lý.
 */
export interface LegalInfo {
  companyName: string;
  address: string;
  taxCode: string;
  phone: string;
  email: string;
  bizRegDate: string;
  bizRegPlace: string;
  representative: string;
  bctNoticeUrl: string;
  bctLogoUrl: string;
  stores: { name: string; address: string; phone: string }[];
}

/** Ảnh logo "Đã thông báo Bộ Công Thương" chuẩn của online.gov.vn (thay bằng ảnh hệ thống cấp nếu khác) */
export const DEFAULT_BCT_LOGO = 'https://online.gov.vn/Content/EndUser/LogoCCDVSaleNoti/logoSaleNoti.png';

export async function getLegalInfo(settings?: ShopSettings): Promise<LegalInfo> {
  const [company, s, stores] = await Promise.all([
    getCompanyInfo(),
    settings ? Promise.resolve(settings) : getShopSettings(),
    listStores().catch(() => []),
  ]);
  return {
    companyName: company.Name || 'CHUM CHUM BAKERY',
    address: company.Address || s.address,
    taxCode: company.TaxCode,
    phone: company.Phone || s.phone,
    email: s.legalEmail,
    bizRegDate: s.bizRegDate,
    bizRegPlace: s.bizRegPlace,
    representative: s.representative,
    bctNoticeUrl: s.bctNoticeUrl,
    bctLogoUrl: s.bctNoticeUrl ? s.bctLogoUrl || DEFAULT_BCT_LOGO : '',
    stores: stores.filter((x) => x.Kind === 'store' && x.IsActive).map((x) => ({ name: x.Name, address: x.Address, phone: x.Phone })),
  };
}

/** Dữ kiện vận hành để viết trang chính sách đúng với cấu hình thật của shop */
export interface PolicyFacts {
  shopName: string;
  payMode: ShopSettings['payMode'];
  hasBank: boolean;
  payTimeoutMinutes: number;
  allowDelivery: boolean;
  shippingFee: number;
  openTime: string;
  closeTime: string;
  cakeEnabled: boolean;
  /** Đang nhận đặt trước món hết hàng; null = không nhận */
  preorder: { cutoff: string; from: string; maxDays: number } | null;
  /** Trợ lý AI đang đọc hội thoại chat để soạn nháp cho nhân viên → phải nêu trong Chính sách bảo mật */
  aiChat: boolean;
}

export async function getPolicyFacts(): Promise<{ legal: LegalInfo; facts: PolicyFacts }> {
  const s = await getShopSettings();
  const [legal, bank, ai] = await Promise.all([getLegalInfo(s), getBankAccount().catch(() => null), getAiSettings().catch(() => null)]);
  const hasBank = !!bank;
  return {
    legal,
    facts: {
      shopName: s.name,
      payMode: hasBank ? s.payMode : 'cod',
      hasBank,
      payTimeoutMinutes: s.payTimeoutMinutes,
      allowDelivery: s.allowDelivery,
      shippingFee: s.shippingFee,
      openTime: s.openTime,
      closeTime: s.closeTime,
      cakeEnabled: s.cakeEnabled,
      preorder: preorderRules(s).enabled ? { cutoff: s.preorderCutoff, from: s.preorderFrom, maxDays: s.preorderMaxDays } : null,
      // Không đọc được cấu hình → vẫn nêu (thà nói thừa còn hơn thiếu)
      aiChat: !ai || (ai.enabled && (ai.chatSuggest || ai.chatOrder)),
    },
  };
}
