'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { PosTable, PosOrder, PosOrderDetail, Product, PosReceiptTemplate, Customer } from '@/types';
import PosQrPaymentModal from './PosQrPaymentModal';
import PosCashPaymentModal from './PosCashPaymentModal';
import PosPrintReceiptModal from './PosPrintReceiptModal';
import PosCameraScannerModal from './PosCameraScannerModal';
import { Icon, Modal, btnPrimary, btnSecondary } from '@/components/shared/ui';
import { Buyer, BuyerFields } from '@/components/einvoices/common';
import { playBarcodeBeep, playBarcodeErrorBeep } from './sound';
import { addUnitTag, parseUnitBarcode, unitBarcode, unitTagsIn } from '@/lib/production/unitCode';
import { calcLine, normalizePercent, sumLines } from '@/lib/pos/orderLines';
import { tBtnPrimary, tBtnSecondary, tChip, tIconBtn, tInput } from './posUi';

// Chiết khấu % nhanh cho từng món (chạm 1 lần)
const PCT_CHIPS = [0, 5, 10, 15, 20, 30, 50, 100];
/** Tiền dạng "50.000 đ" (fmtPrice đã tự thêm "₫" và trả "—" khi 0 → không dùng trong khung bán hàng) */
const vnd = (n: number | string | null | undefined) => `${ceilMoney(n).toLocaleString('vi-VN')} đ`;
/** Tính lại CK + thành tiền dòng theo % (lib/pos/orderLines.ts) */
const recalcLine = (it: PosOrderDetail): PosOrderDetail => {
  const c = calcLine(it);
  return { ...it, Discount: c.discount, DiscountPercent: c.percent, Subtotal: c.subtotal };
};
import {
  broadcastCustomerOrder,
  broadcastClearCustomerDisplay,
  isSecondaryDisplayEnabled,
  setSecondaryDisplayEnabled,
  openCustomerDisplayWindow,
} from '@/lib/customerDisplaySync';
import { ceilMoney } from '@/lib/utils';
import { normalizeProductName } from '@/lib/productMatch';
import { useApp } from '@/contexts/AppContext';

interface Props {
  table: PosTable | null;
  isOpen: boolean;
  onClose: () => void;
  onOrderUpdated: () => void;
  allTables: PosTable[];
  onUpdateLocalTable?: (tableId: number, order: PosOrder | null, status: 'available' | 'occupied') => void;
}

export default function PosOrderDrawer({
  table,
  isOpen,
  onClose,
  onOrderUpdated,
  allTables,
  onUpdateLocalTable,
}: Props) {
  const { setActivePage, canAccess } = useApp();
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  // Tồn kho THÀNH PHẨM còn bán được (dùng chung với cửa hàng online): tồn − đang giữ cho đơn web − hết hạn.
  // Chỉ có món đang theo dõi tồn; món không có trong map (đồ uống...) bán tự do.
  const [fgStock, setFgStock] = useState<Record<number, { onHand: number; reserved: number; available: number }>>({});
  // Ca bán hàng: null = đang kiểm tra. Chưa mở ca → chặn thêm món + thanh toán.
  const [shiftOpen, setShiftOpen] = useState<boolean | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('Tất cả');

  // Current Order State
  const [activeOrder, setActiveOrder] = useState<PosOrder | null>(table?.CurrentOrder || null);
  const [orderItems, setOrderItems] = useState<PosOrderDetail[]>([]);
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [vatAmount, setVatAmount] = useState<number>(0);
  const [customerName, setCustomerName] = useState<string>('');
  const [orderNote, setOrderNote] = useState<string>('');
  const [savingOrder, setSavingOrder] = useState(false);

  // Customer Management & Loyalty Points
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerMatches, setCustomerMatches] = useState<Customer[]>([]);
  const [searchingCustomers, setSearchingCustomers] = useState(false);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [showQuickAddCustomerModal, setShowQuickAddCustomerModal] = useState(false);
  const [quickAddName, setQuickAddName] = useState('');
  const [quickAddPhone, setQuickAddPhone] = useState('');
  const [quickAddSaving, setQuickAddSaving] = useState(false);
  const [usePointsDiscount, setUsePointsDiscount] = useState(false);
  const [pointsToRedeem, setPointsToRedeem] = useState<number>(0);

  // Hóa đơn điện tử: thông tin công ty (MST) ghi lên đơn trước khi thanh toán → hóa đơn tự xuất mang thông tin này
  const [einvoiceBuyer, setEinvoiceBuyer] = useState<Buyer | null>(null);
  const [paidOrder, setPaidOrder] = useState<PosOrder | null>(null);
  const [buyerDraft, setBuyerDraft] = useState<Buyer | null>(null);

  const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const hasUserModifiedRef = useRef(false);

  // Modals
  const [showQrModal, setShowQrModal] = useState(false);
  const [showCashModal, setShowCashModal] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  /** Thanh toán QR xong (tiền về tự xác nhận) → tự in bill rồi đóng bàn, không chờ thu ngân bấm */
  const [autoPrintPaid, setAutoPrintPaid] = useState(false);
  const [showMoveTableModal, setShowMoveTableModal] = useState(false);
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [receiptTemplate, setReceiptTemplate] = useState<PosReceiptTemplate | null>(null);

  // Barcode Scanner State
  const [barcodeInput, setBarcodeInput] = useState('');
  const [autoFocusScanner, setAutoFocusScanner] = useState(true);
  const [scanFeedback, setScanFeedback] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  /** Chuỗi phím đang bắn vào ô quét / tìm — để tách mã máy quét khỏi chữ gõ tay còn sót trong ô */
  const scanBurstRef = useRef({ text: '', start: 0, last: 0 });
  const productGridRef = useRef<HTMLDivElement>(null);
  // "⋯" và phần nhập Khách / Ghi chú — chạm mới mở để giỏ có chỗ
  const [menuOpen, setMenuOpen] = useState(false);
  const [infoPanel, setInfoPanel] = useState<'customer' | 'note' | null>(null);
  const scanFeedbackTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Move table state
  const [targetTableId, setTargetTableId] = useState<number | ''>('');
  const [moveAction, setMoveAction] = useState<'move' | 'merge'>('move');

  // Secondary Display option (persistent per POS machine)
  const [secondaryDisplayOn, setSecondaryDisplayOn] = useState(false);

  useEffect(() => {
    setSecondaryDisplayOn(isSecondaryDisplayEnabled());
    const handleToggleEvent = (e: any) => {
      if (e.detail?.enabled !== undefined) {
        setSecondaryDisplayOn(e.detail.enabled);
      }
    };
    window.addEventListener('secondary_display_toggle', handleToggleEvent);
    return () => window.removeEventListener('secondary_display_toggle', handleToggleEvent);
  }, []);

  const handleToggleSecondaryOption = async () => {
    const next = !secondaryDisplayOn;
    setSecondaryDisplayOn(next);
    setSecondaryDisplayEnabled(next);
    if (next) {
      await openCustomerDisplayWindow();
    }
  };

  // Load products
  useEffect(() => {
    if (!isOpen) return;
    async function loadProducts() {
      setLoadingProducts(true);
      try {
        const res = await fetch('/api/pos/menu?onlyActive=true');
        if (res.ok) {
          const data = await res.json();
          const menuList = (data.items || []).map((m: any) => ({
            Id: m.Id,
            Code: m.Code,
            Barcode: m.Barcode || '',
            Name: m.Name,
            Category: m.Category,
            Unit: m.Unit,
            SellPrice: m.Price,
            CostPrice: m.CostPrice,
            StockQty: 999,
            MinStock: 0,
            IsActive: m.IsActive,
            Supplier: '',
            Description: m.Description,
            RecipeCount: m.RecipeCount,
          }));
          setProducts(menuList);
        }
      } catch (err) {
        console.error('Failed to load menu items:', err);
      } finally {
        setLoadingProducts(false);
      }
    }

    async function loadTemplate() {
      try {
        const res = await fetch('/api/pos/receipt-template');
        if (res.ok) {
          const tpl = await res.json();
          setReceiptTemplate(tpl);
        }
      } catch (err) {}
    }

    loadProducts();
    loadTemplate();
  }, [isOpen]);

  // Tồn thành phẩm: tải khi mở bàn + mỗi 60 giây (đơn web mới đặt sẽ giữ hàng → POS thấy giảm)
  useEffect(() => {
    if (!isOpen) return;
    let alive = true;
    const loadStock = async () => {
      try {
        const res = await fetch('/api/pos/fg-available');
        if (!res.ok) return;
        const d = await res.json();
        if (alive) {
          setFgStock(d.stock || {});
          if (typeof d.shiftOpen === 'boolean') setShiftOpen(d.shiftOpen);
        }
      } catch {}
    };
    loadStock();
    const t = setInterval(loadStock, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [isOpen]);

  const showNotice = useCallback((message: string) => {
    if (scanFeedbackTimerRef.current) clearTimeout(scanFeedbackTimerRef.current);
    setScanFeedback({ message, type: 'error' });
    scanFeedbackTimerRef.current = setTimeout(() => setScanFeedback(null), 3500);
  }, []);

  /**
   * Chặn bán vượt số còn bán được (kho thành phẩm, đã trừ hàng giữ cho đơn web — giống web) + chặn khi chưa mở ca.
   * Món không theo dõi tồn (đồ uống...) bán tự do.
   */
  const confirmFgStock = useCallback(
    (menuItemId: number, name: string, newQty: number) => {
      if (shiftOpen === false) {
        showNotice('Chưa mở ca bán hàng — mở ca trước khi bán');
        return false;
      }
      const s = fgStock[menuItemId];
      if (!s || newQty <= s.available) return true;
      const held = s.reserved > 0 ? `, ${s.reserved} đang giữ cho đơn đặt` : '';
      showNotice(
        s.available <= 0
          ? `"${name}" đã hết hàng (tồn ${s.onHand}${held})`
          : `"${name}" chỉ còn ${s.available} có thể bán (tồn ${s.onHand}${held})`
      );
      return false;
    },
    [fgStock, shiftOpen, showNotice]
  );

  // Debounced search for customers
  useEffect(() => {
    const q = customerSearch.trim();
    if (!q || q.length < 2) {
      setCustomerMatches([]);
      setSearchingCustomers(false);
      return;
    }
    const timer = setTimeout(async () => {
      setSearchingCustomers(true);
      try {
        const res = await fetch(`/api/pos/customers?search=${encodeURIComponent(q)}&limit=6`);
        if (res.ok) {
          const data = await res.json();
          setCustomerMatches(data.items || []);
          setShowCustomerDropdown(true);
        }
      } catch (err) {
        console.error('Error searching customers:', err);
      } finally {
        setSearchingCustomers(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [customerSearch]);

  // Sync order from table
  useEffect(() => {
    if (!isOpen) {
      hasUserModifiedRef.current = false;
      return;
    }
    if (table && table.CurrentOrder) {
      const ord = table.CurrentOrder;
      setActiveOrder(ord);
      setOrderItems(ord.Details || []);
      // DiscountAmount đã gồm giảm giá bằng điểm → chỉ giữ phần giảm giá cả đơn kiểu cũ (chiết khấu giờ theo % từng món)
      setDiscountAmount(Math.max(0, (Number(ord.DiscountAmount) || 0) - (Number(ord.PointsDiscount) || 0)));
      setVatAmount(ord.VatAmount || 0);
      setCustomerName(ord.CustomerName || '');
      setOrderNote(ord.Note || '');
      setPointsToRedeem(ord.PointsUsed || 0);
      setUsePointsDiscount(Boolean(ord.PointsUsed && ord.PointsUsed > 0));
      setEinvoiceBuyer(null);
      if (ord.Id) {
        fetch(`/api/pos/orders/${ord.Id}`)
          .then((r) => r.json())
          .then((d) => {
            try {
              setEinvoiceBuyer(d?.EInvoiceBuyer ? JSON.parse(d.EInvoiceBuyer) : null);
            } catch {}
          })
          .catch(() => {});
      }

      if (ord.CustomerId) {
        fetch(`/api/pos/customers/${ord.CustomerId}`)
          .then((r) => r.json())
          .then((d) => {
            if (d.customer) setSelectedCustomer(d.customer);
          })
          .catch(() => {});
      } else if (ord.CustomerPhone) {
        fetch(`/api/pos/customers?search=${encodeURIComponent(ord.CustomerPhone)}&limit=1`)
          .then((r) => r.json())
          .then((d) => {
            if (d.items && d.items.length > 0) setSelectedCustomer(d.items[0]);
          })
          .catch(() => {});
      } else {
        setSelectedCustomer(null);
      }
    } else {
      setActiveOrder(null);
      setOrderItems([]);
      setDiscountAmount(0);
      setVatAmount(0);
      setCustomerName('');
      setOrderNote('');
      setSelectedCustomer(null);
      setCustomerSearch('');
      setUsePointsDiscount(false);
      setPointsToRedeem(0);
      setEinvoiceBuyer(null);
    }
    hasUserModifiedRef.current = false;
  }, [table?.Id, isOpen]);

  const saveEinvoiceBuyer = async (orderId: number, buyer: Buyer | null) => {
    const res = await fetch('/api/einvoices/pos-buyer', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, buyer }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Lỗi lưu thông tin hóa đơn');
  };

  const confirmBuyerDraft = async () => {
    const b = buyerDraft || {};
    if (!b.taxCode?.trim() || !b.legalName?.trim() || !b.address?.trim()) {
      alert('Nhập đủ Mã số thuế, Tên đơn vị và Địa chỉ đơn vị');
      return;
    }
    try {
      if (activeOrder?.Id) await saveEinvoiceBuyer(activeOrder.Id, b);
      setEinvoiceBuyer(b);
      setBuyerDraft(null);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const clearEinvoiceBuyer = async () => {
    try {
      if (activeOrder?.Id) await saveEinvoiceBuyer(activeOrder.Id, null);
      setEinvoiceBuyer(null);
      setBuyerDraft(null);
    } catch (err: any) {
      alert(err.message);
    }
  };

  // Compute Categories
  const categories = useMemo(() => {
    const cats = Array.from(new Set(products.map((p) => p.Category).filter(Boolean)));
    return ['Tất cả', ...cats];
  }, [products]);

  // Lọc món: gõ không dấu cũng ra, khớp mọi từ. Đang tìm thì tìm trong MỌI danh mục
  const searchIndex = useMemo(
    () => new Map(products.map((p) => [p.Id, normalizeProductName(`${p.Name} ${p.Code || ''} ${p.Barcode || ''}`)])),
    [products]
  );
  const searchTokens = useMemo(() => normalizeProductName(barcodeInput).split(' ').filter(Boolean), [barcodeInput]);
  const filteredProducts = useMemo(() => {
    if (searchTokens.length) {
      const phrase = ` ${searchTokens.join(' ')}`;
      const found = products.filter((p) => searchTokens.every((t) => searchIndex.get(p.Id)?.includes(t)));
      // Khớp nguyên cụm lên trước ("banh bo" → Bánh Bò trước Bánh Bông Lan)
      const rank = (p: Product) => (` ${searchIndex.get(p.Id)} `.includes(`${phrase} `) ? 0 : ` ${searchIndex.get(p.Id)}`.includes(phrase) ? 1 : 2);
      return found.sort((a, b) => rank(a) - rank(b));
    }
    return products.filter((p) => selectedCategory === 'Tất cả' || p.Category === selectedCategory);
  }, [products, selectedCategory, searchTokens, searchIndex]);

  // Item handlers
  /** `unitTag` = mã tem chiếc bánh vừa quét (U0000123) → ghi vào ghi chú dòng để trừ đúng chiếc khi thanh toán */
  const handleAddItem = useCallback((prod: any, unitTag?: string) => {
    const cur = orderItems.find((i) => (i.MenuItemId && i.MenuItemId === prod.Id) || i.ProductId === prod.Id)?.Quantity || 0;
    if (!confirmFgStock(prod.Id, prod.Name, cur + 1)) return false;
    hasUserModifiedRef.current = true;
    setOrderItems((prev) => {
      const existingIdx = prev.findIndex(
        (i) => (i.MenuItemId && i.MenuItemId === prod.Id) || i.ProductId === prod.Id
      );
      if (existingIdx > -1) {
        const next = [...prev];
        next[existingIdx] = recalcLine({
          ...next[existingIdx],
          Quantity: next[existingIdx].Quantity + 1,
          ...(unitTag ? { Note: addUnitTag(next[existingIdx].Note, unitTag) } : {}),
        });
        return next;
      }
      return [
        ...prev,
        {
          OrderId: table?.CurrentOrderId || 0,
          MenuItemId: prod.Id,
          ProductId: prod.Id,
          ProductCode: prod.Code,
          Barcode: prod.Barcode || '',
          ProductName: prod.Name,
          Unit: prod.Unit || 'cái',
          Quantity: 1,
          Price: prod.SellPrice || prod.CostPrice || 0,
          Discount: 0,
          DiscountPercent: null,
          Subtotal: prod.SellPrice || prod.CostPrice || 0,
          Note: unitTag ? addUnitTag('', unitTag) : '',
          Status: 'served',
        },
      ];
    });
    return true;
  }, [table?.CurrentOrderId, orderItems, confirmFgStock]);

  // Trigger brief visual feedback for barcode scans
  const triggerScanFeedback = useCallback((message: string, type: 'success' | 'error') => {
    if (scanFeedbackTimerRef.current) clearTimeout(scanFeedbackTimerRef.current);
    setScanFeedback({ message, type });
    scanFeedbackTimerRef.current = setTimeout(() => {
      setScanFeedback(null);
    }, 2800);
  }, []);

  // Process barcode string from scanner or input
  /** Quét tem TỪNG CHIẾC bánh (U0000123): chiếc đã có khách đặt trên web → chặn, phải huỷ đơn web trước */
  const handleUnitBarcode = useCallback(
    async (unitId: number) => {
      const code = unitBarcode(unitId);
      if (orderItems.some((i) => unitTagsIn(i.Note).includes(code))) {
        playBarcodeErrorBeep();
        triggerScanFeedback(`Tem ${code} đã quét vào đơn này rồi`, 'error');
        return;
      }
      try {
        const r = await fetch(`/api/pos/fg-units?code=${encodeURIComponent(code)}`);
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || 'Không đọc được tem bánh');
        const u = d.unit as {
          menuItemId: number;
          itemName: string;
          status: string;
          orderCode: string | null;
          customerName: string | null;
          deliveryAt: string | null;
        };
        if (u.status === 'reserved') {
          playBarcodeErrorBeep();
          const at = u.deliveryAt ? new Date(u.deliveryAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '';
          triggerScanFeedback(`Bánh ${code} ĐÃ ĐƯỢC ĐẶT TRÊN WEB (${u.orderCode || ''}) — không bán được`, 'error');
          window.alert(
            `BÁNH NÀY ĐÃ ĐƯỢC KHÁCH ĐẶT TRÊN WEB\n\n${u.itemName} · tem ${code}\nĐơn ${u.orderCode || '?'}${u.customerName ? ` · ${u.customerName}` : ''}${at ? ` · nhận ${at}` : ''}\n\n` +
              'Hãy để lại chiếc bánh này cho khách đặt và lấy chiếc khác.\nNếu khách tại quầy vẫn muốn lấy chiếc này, phải HUỶ đơn web trước (POS → Đơn đặt hàng) rồi quét lại.'
          );
          return;
        }
        if (d.otherStore && u.status === 'available') {
          playBarcodeErrorBeep();
          triggerScanFeedback(`Bánh ${code} đang ở ${d.otherStore} — chưa chuyển đến cửa hàng này, không bán được`, 'error');
          return;
        }
        if (u.status !== 'available') {
          playBarcodeErrorBeep();
          triggerScanFeedback(`Tem ${code} ${u.status === 'sold' ? 'đã bán rồi' : 'đã gỡ khỏi quầy'} — kiểm tra lại bánh`, 'error');
          return;
        }
        const prod = products.find((p) => p.Id === u.menuItemId);
        if (!prod) {
          playBarcodeErrorBeep();
          triggerScanFeedback(`Món "${u.itemName}" của tem ${code} không có trong Menu bán`, 'error');
          return;
        }
        if (!handleAddItem(prod, code)) {
          playBarcodeErrorBeep();
          return;
        }
        playBarcodeBeep();
        triggerScanFeedback(`Đã quét: ${prod.Name} · tem ${code} (+1)`, 'success');
      } catch (e) {
        playBarcodeErrorBeep();
        triggerScanFeedback((e as Error).message, 'error');
      }
    },
    [orderItems, products, handleAddItem, triggerScanFeedback]
  );

  // Process barcode string from scanner or input
  const handleProcessBarcode = useCallback((scannedCode: string) => {
    const raw = (scannedCode || '').trim();
    if (!raw) return;
    const clean = raw.toLowerCase();

    // Match product by Barcode first, then by Code
    const matched = products.find(
      (p) =>
        (p.Barcode && p.Barcode.toLowerCase() === clean) ||
        (p.Code && p.Code.toLowerCase() === clean)
    );
    const unitId = matched ? null : parseUnitBarcode(raw);

    if (unitId) {
      void handleUnitBarcode(unitId);
    } else if (matched) {
      if (!handleAddItem(matched)) {
        playBarcodeErrorBeep();
        setBarcodeInput('');
        return;
      }
      playBarcodeBeep();
      triggerScanFeedback(`Đã quét: ${matched.Name} (+1)`, 'success');
    } else {
      playBarcodeErrorBeep();
      triggerScanFeedback(`Không tìm thấy sản phẩm có mã: "${raw}"`, 'error');
    }

    setBarcodeInput('');
    if (autoFocusScanner) {
      setTimeout(() => {
        barcodeInputRef.current?.focus();
      }, 50);
    }
  }, [products, handleAddItem, handleUnitBarcode, autoFocusScanner, triggerScanFeedback]);

  /**
   * Enter trong ô "Quét mã hoặc gõ tên món":
   *  - cả ô là mã món / mã vạch / tem bánh → xử lý như quét;
   *  - máy quét vừa bắn vào (phím sát nhau) → chỉ lấy chuỗi vừa bắn, bỏ chữ cũ còn trong ô;
   *  - chữ gõ tay → giữ kết quả lọc, không báo lỗi.
   */
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const burst = scanBurstRef.current;
    const now = e.timeStamp;
    if (e.key !== 'Enter') {
      if (e.key.length !== 1 || e.ctrlKey || e.altKey || e.metaKey) return;
      if (now - burst.last > 100) {
        burst.text = '';
        burst.start = now;
      }
      burst.text += e.key;
      burst.last = now;
      return;
    }
    e.preventDefault();
    const value = barcodeInput.trim();
    const scanned = burst.text.trim();
    const isScan = scanned.length >= 4 && now - burst.last <= 100 && (now - burst.start) / scanned.length <= 50;
    scanBurstRef.current = { text: '', start: 0, last: 0 };
    if (!value) return;
    const v = value.toLowerCase();
    const isKnownCode = products.some((p) => p.Barcode?.toLowerCase() === v || p.Code?.toLowerCase() === v);
    if (isKnownCode) handleProcessBarcode(value);
    else if (isScan) handleProcessBarcode(scanned);
    else if (parseUnitBarcode(value) || /^\d{6,}$/.test(value)) handleProcessBarcode(value);
  };

  // Global Keydown Listener for Hardware Barcode Scanners (USB/Bluetooth HID) & F2 hotkey
  useEffect(() => {
    if (!isOpen) return;

    let buffer = '';
    let lastKeyTime = 0;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // F2 hotkey: focus barcode scanner input
      if (e.key === 'F2') {
        e.preventDefault();
        barcodeInputRef.current?.focus();
        barcodeInputRef.current?.select();
        return;
      }

      // Check current active element
      const activeEl = document.activeElement as HTMLElement | null;
      const isBarcodeFocused = activeEl === barcodeInputRef.current;
      const isOtherInputFocused =
        activeEl &&
        activeEl !== barcodeInputRef.current &&
        (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable);

      // If user is editing customer name or other form inputs, don't capture background keystrokes
      if (isOtherInputFocused) {
        return;
      }

      // If barcode input is focused, let its own onKeyDown handler take care of Enter
      if (isBarcodeFocused) {
        return;
      }

      const now = Date.now();
      const timeDiff = now - lastKeyTime;
      lastKeyTime = now;

      if (e.key === 'Enter') {
        if (buffer.length >= 2) {
          e.preventDefault();
          const code = buffer.trim();
          buffer = '';
          handleProcessBarcode(code);
        } else {
          buffer = '';
        }
        return;
      }

      // Only capture printable single characters
      if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (timeDiff > 150) {
          buffer = e.key;
        } else {
          buffer += e.key;
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isOpen, handleProcessBarcode]);

  // Auto focus barcode scanner when drawer opens or when enabled
  useEffect(() => {
    if (isOpen && autoFocusScanner) {
      const timer = setTimeout(() => {
        barcodeInputRef.current?.focus();
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [isOpen, autoFocusScanner]);

  const handleUpdateQty = (index: number, delta: number) => {
    const line = orderItems[index];
    if (delta > 0 && line && !confirmFgStock(Number(line.MenuItemId || line.ProductId), line.ProductName, line.Quantity + delta)) return;
    hasUserModifiedRef.current = true;
    setOrderItems((prev) => {
      const next = [...prev];
      const newQty = next[index].Quantity + delta;
      if (newQty <= 0) {
        return next.filter((_, i) => i !== index);
      }
      next[index] = recalcLine({ ...next[index], Quantity: newQty });
      return next;
    });
  };

  // Chiết khấu % từng món ('' = bỏ chiết khấu)
  const handleUpdatePct = (index: number, raw: string | number) => {
    hasUserModifiedRef.current = true;
    setOrderItems((prev) => {
      const next = [...prev];
      const pct = raw === '' ? null : normalizePercent(raw) || null;
      next[index] = recalcLine({ ...next[index], DiscountPercent: pct, Discount: 0 });
      return next;
    });
  };
  const [pctOpenIdx, setPctOpenIdx] = useState<number | null>(null);
  // Ô ghi chú món chỉ mở khi bấm (hoặc món đã có ghi chú) — tiết kiệm chiều cao trên màn quầy nhỏ
  const [noteOpenIdx, setNoteOpenIdx] = useState<number | null>(null);

  const handleUpdateNote = (index: number, note: string) => {
    hasUserModifiedRef.current = true;
    setOrderItems((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], Note: note };
      return next;
    });
  };

  const handleRemoveItem = (index: number) => {
    hasUserModifiedRef.current = true;
    setOrderItems((prev) => prev.filter((_, i) => i !== index));
    setNoteOpenIdx(null);
    setPctOpenIdx(null);
  };

  const handleClearAllItems = () => {
    if (orderItems.length === 0) return;
    if (window.confirm('Bạn có chắc chắn muốn xóa toàn bộ món trên bàn này?')) {
      hasUserModifiedRef.current = true;
      setOrderItems([]);
    }
  };

  const handleCancelTableOrder = async () => {
    if (!table?.Id) {
      setOrderItems([]);
      return;
    }
    if (!window.confirm(`Bạn có chắc chắn muốn hủy đơn và trả bàn "${table.Name}" về trạng thái trống?`)) {
      return;
    }

    try {
      const orderId = activeOrder?.Id || table.CurrentOrderId || 0;
      await fetch(`/api/pos/orders/${orderId}?tableId=${table.Id}`, {
        method: 'DELETE',
      });
      hasUserModifiedRef.current = false;
      setActiveOrder(null);
      setOrderItems([]);
      setDiscountAmount(0);
      setVatAmount(0);
      setCustomerName('');
      broadcastClearCustomerDisplay();
      onUpdateLocalTable?.(table.Id, null, 'available');
      onOrderUpdated();
      onClose();
    } catch (err) {
      console.error('Error cancelling table order:', err);
      alert('Lỗi khi hủy đơn bàn');
    }
  };

  // Basket calculations
  // Basket calculations & Loyalty Points
  // subtotal = tiền món SAU chiết khấu % từng món (khớp server: PosOrders.Subtotal = Σ thành tiền dòng)
  const { gross: grossAmount, lineDiscount, subtotal } = useMemo(() => sumLines(orderItems), [orderItems]);

  const pointsDiscount = usePointsDiscount ? pointsToRedeem * 1000 : 0;
  const totalDiscount = discountAmount + pointsDiscount;
  const finalAmount = Math.max(0, subtotal - totalDiscount + vatAmount);
  const pointsEarned = selectedCustomer ? Math.max(0, Math.floor(finalAmount / 10000)) : 0;

  const currentOrderObject: PosOrder = useMemo(() => ({
    Id: activeOrder?.Id || table?.CurrentOrderId || 0,
    OrderCode: activeOrder?.OrderCode || table?.CurrentOrder?.OrderCode || `ORD-TMP-${Date.now().toString().slice(-4)}`,
    TableId: table?.Id,
    TableName: table?.Name,
    OrderType: table ? 'dine_in' : 'takeaway',
    CustomerId: selectedCustomer?.Id || null,
    CustomerCode: selectedCustomer?.CustomerCode || null,
    CustomerName: selectedCustomer ? selectedCustomer.Name : customerName,
    CustomerPhone: selectedCustomer ? selectedCustomer.Phone : '',
    CustomerRank: selectedCustomer?.Rank || null,
    CustomerCurrentPoints: selectedCustomer?.Points || null,
    PointsEarned: pointsEarned,
    PointsUsed: usePointsDiscount ? pointsToRedeem : 0,
    PointsDiscount: pointsDiscount,
    Note: orderNote,
    Subtotal: subtotal,
    DiscountAmount: totalDiscount,
    VatAmount: vatAmount,
    FinalAmount: finalAmount,
    CashReceived: 0,
    CashChange: 0,
    PaymentStatus: 'unpaid',
    OrderStatus: 'serving',
    CreatedBy: 'Thu ngân',
    CreatedAt: activeOrder?.CreatedAt || new Date().toISOString(),
    Details: orderItems,
  }), [
    activeOrder,
    table,
    selectedCustomer,
    customerName,
    orderNote,
    pointsEarned,
    usePointsDiscount,
    pointsToRedeem,
    pointsDiscount,
    subtotal,
    totalDiscount,
    vatAmount,
    finalAmount,
    orderItems,
  ]);

  // Màn hình phụ: bàn đang mở → hiện hóa đơn (kể cả chưa có món). Đang mở popup tiền mặt / QR thì để popup đó
  // tự gửi (tiền khách đưa, mã QR) — không ghi đè. Đóng ngăn kéo → về hình nền.
  useEffect(() => {
    if (!isOpen) return;
    if (!showCashModal && !showQrModal) broadcastCustomerOrder(currentOrderObject, false);
    if (orderItems.length > 0) {
      if (table?.Id && hasUserModifiedRef.current) {
        onUpdateLocalTable?.(table.Id, currentOrderObject, 'occupied');
      }
    } else {
      if (table?.Id && hasUserModifiedRef.current) {
        onUpdateLocalTable?.(table.Id, null, 'available');
      }
    }
  }, [orderItems, currentOrderObject, isOpen, table?.Id, onUpdateLocalTable, showCashModal, showQrModal]);

  useEffect(() => {
    if (!isOpen) return;
    return () => broadcastClearCustomerDisplay();
  }, [isOpen]);

  // Debounced auto-save to database when picking items or deleting items on dine-in table
  useEffect(() => {
    if (!isOpen || !table?.Id || !hasUserModifiedRef.current) return;

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    if (orderItems.length > 0) {
      autoSaveTimerRef.current = setTimeout(async () => {
        try {
          const res = await fetch('/api/pos/orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              tableId: table.Id,
              orderType: 'dine_in',
              customerId: selectedCustomer?.Id || null,
              customerCode: selectedCustomer?.CustomerCode || null,
              customerName: selectedCustomer ? selectedCustomer.Name : customerName,
              customerPhone: selectedCustomer ? selectedCustomer.Phone : '',
              note: orderNote,
              pointsEarned,
              pointsUsed: usePointsDiscount ? pointsToRedeem : 0,
              pointsDiscount,
              items: orderItems,
              discountAmount: totalDiscount,
              vatAmount,
              createdBy: 'Thu ngân',
            }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.order) {
              setActiveOrder(data.order);
              onUpdateLocalTable?.(table.Id, data.order, 'occupied');
              onOrderUpdated();
            }
          }
        } catch (err) {
          console.error('Auto-save error:', err);
        }
      }, 600);
    } else {
      // orderItems.length === 0 and user modified (cleared items)
      const existingOrderId = activeOrder?.Id || table.CurrentOrderId;
      const wasOccupied = table.Status === 'occupied' || table.Status === 'billing' || Boolean(table.CurrentOrder);
      if (existingOrderId || wasOccupied) {
        autoSaveTimerRef.current = setTimeout(async () => {
          try {
            await fetch(`/api/pos/orders/${existingOrderId || 0}?tableId=${table.Id}`, {
              method: 'DELETE',
            });
            setActiveOrder(null);
            onUpdateLocalTable?.(table.Id, null, 'available');
            broadcastClearCustomerDisplay();
            onOrderUpdated();
          } catch (err) {
            console.error('Auto-clear table error:', err);
          }
        }, 600);
      }
    }

    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [
    orderItems,
    discountAmount,
    pointsDiscount,
    totalDiscount,
    vatAmount,
    customerName,
    selectedCustomer,
    orderNote,
    pointsEarned,
    pointsToRedeem,
    usePointsDiscount,
    table?.Id,
    table?.CurrentOrderId,
    table?.Status,
    table?.CurrentOrder,
    activeOrder?.Id,
    isOpen,
    onUpdateLocalTable,
    onOrderUpdated,
  ]);

  // Close drawer and guarantee table is saved & marked occupied if items present,
  // OR freed & returned to 'available' if all items were deleted
  const handleCloseDrawer = useCallback(async () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    if (table?.Id && hasUserModifiedRef.current) {
      if (orderItems.length > 0) {
        try {
          const res = await fetch('/api/pos/orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              tableId: table.Id,
              orderType: 'dine_in',
              customerId: selectedCustomer?.Id || null,
              customerCode: selectedCustomer?.CustomerCode || null,
              customerName: selectedCustomer ? selectedCustomer.Name : customerName,
              customerPhone: selectedCustomer ? selectedCustomer.Phone : '',
              note: orderNote,
              pointsEarned,
              pointsUsed: usePointsDiscount ? pointsToRedeem : 0,
              pointsDiscount,
              items: orderItems,
              discountAmount: totalDiscount,
              vatAmount,
              createdBy: 'Thu ngân',
            }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.order) {
              onUpdateLocalTable?.(table.Id, data.order, 'occupied');
              onOrderUpdated();
            }
          }
        } catch (err) {
          console.error('Error auto-saving on close:', err);
        }
      } else {
        // orderItems.length === 0 and user modified (deleted all items)
        const existingOrderId = activeOrder?.Id || table.CurrentOrderId;
        const wasOccupied = table.Status === 'occupied' || table.Status === 'billing' || Boolean(table.CurrentOrder);
        if (existingOrderId || wasOccupied) {
          try {
            await fetch(`/api/pos/orders/${existingOrderId || 0}?tableId=${table.Id}`, {
              method: 'DELETE',
            });
          } catch (err) {
            console.error('Error clearing table order on close:', err);
          }
          setActiveOrder(null);
          onUpdateLocalTable?.(table.Id, null, 'available');
          broadcastClearCustomerDisplay();
          onOrderUpdated();
        }
      }
    }

    onClose();
  }, [
    table,
    orderItems,
    activeOrder,
    customerName,
    selectedCustomer,
    orderNote,
    pointsEarned,
    pointsToRedeem,
    usePointsDiscount,
    pointsDiscount,
    discountAmount,
    totalDiscount,
    vatAmount,
    onUpdateLocalTable,
    onOrderUpdated,
    onClose,
  ]);

  // Escape key handler
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (menuOpen) {
          setMenuOpen(false);
          return;
        }
        if (!showQrModal && !showCashModal && !showPrintModal && !showMoveTableModal && !showQuickAddCustomerModal) {
          handleCloseDrawer();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, menuOpen, showQrModal, showCashModal, showPrintModal, showMoveTableModal, showQuickAddCustomerModal, handleCloseDrawer]);

  // Save / Sync Order with API
  const handleSaveOrder = async (): Promise<PosOrder | null> => {
    if (orderItems.length === 0) {
      if (table?.Id && (activeOrder?.Id || table.CurrentOrderId)) {
        if (window.confirm('Đơn hàng không có món nào. Bạn có muốn trả bàn về trạng thái trống không?')) {
          await handleCancelTableOrder();
          return null;
        }
      }
      alert('Vui lòng chọn ít nhất 1 món!');
      return null;
    }
    setSavingOrder(true);
    try {
      const res = await fetch('/api/pos/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tableId: table?.Id,
          orderType: table ? 'dine_in' : 'takeaway',
          customerId: selectedCustomer?.Id || null,
          customerCode: selectedCustomer?.CustomerCode || null,
          customerName: selectedCustomer ? selectedCustomer.Name : customerName,
          customerPhone: selectedCustomer ? selectedCustomer.Phone : '',
          note: orderNote,
          pointsEarned,
          pointsUsed: usePointsDiscount ? pointsToRedeem : 0,
          pointsDiscount,
          items: orderItems,
          discountAmount: totalDiscount,
          vatAmount,
          createdBy: 'Thu ngân',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Lỗi lưu đơn hàng');
        return null;
      }
      setActiveOrder(data.order);
      if (table?.Id) {
        onUpdateLocalTable?.(table.Id, data.order, 'occupied');
      }
      onOrderUpdated();
      return data.order;
    } catch (err: any) {
      alert('Lỗi kết nối khi lưu đơn');
      return null;
    } finally {
      setSavingOrder(false);
    }
  };

  // Quick Add Customer Handler
  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickAddName.trim() || !quickAddPhone.trim()) {
      alert('Vui lòng nhập tên và số điện thoại khách hàng');
      return;
    }
    setQuickAddSaving(true);
    try {
      const res = await fetch('/api/pos/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: quickAddName.trim(),
          phone: quickAddPhone.trim(),
          createdBy: 'Thu ngân',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Lỗi thêm khách hàng');
        return;
      }
      const newCust = data.customer;
      setSelectedCustomer(newCust);
      setCustomerName(newCust.Name);
      setShowQuickAddCustomerModal(false);
      setShowCustomerDropdown(false);
      setInfoPanel(null);
      setCustomerSearch('');
      setQuickAddName('');
      setQuickAddPhone('');
      hasUserModifiedRef.current = true;
    } catch (err: any) {
      alert(err.message || 'Lỗi kết nối');
    } finally {
      setQuickAddSaving(false);
    }
  };

  const handleOpenPayment = async (type: 'cash' | 'qr') => {
    if (shiftOpen === false) {
      alert('Chưa mở ca bán hàng. Vào POS → Ca bán hàng để mở ca trước khi thanh toán.');
      return;
    }
    const saved = await handleSaveOrder();
    if (!saved) return;
    setActiveOrder(saved);
    // Kiểm tra lại phía server: có ca mở + đủ hàng kho thành phẩm (số mới nhất, dùng chung với web)
    try {
      const r = await fetch(`/api/pos/orders/${saved.Id}/pay`);
      if (r.ok) {
        const chk = await r.json();
        if (chk.shiftOpen === false) {
          setShiftOpen(false);
          alert('Chưa mở ca bán hàng. Vào POS → Ca bán hàng để mở ca trước khi thanh toán.');
          return;
        }
        if (chk.shortages?.length) {
          alert(
            'Không đủ hàng trong kho thành phẩm:\n' +
              chk.shortages.map((x: any) => `• ${x.name}: đặt ${x.qty}, còn ${x.available}`).join('\n') +
              '\n\nGiảm số lượng hoặc bỏ món rồi thanh toán lại.'
          );
          fetch('/api/pos/fg-available')
            .then((x) => x.json())
            .then((d) => d.stock && setFgStock(d.stock))
            .catch(() => {});
          return;
        }
        if (chk.unitConflicts?.length) {
          alert(
            'Có chiếc bánh không bán được:\n' +
              chk.unitConflicts
                .map((x: any) =>
                  x.status === 'reserved'
                    ? `• ${x.itemName} (tem ${x.code}): ĐÃ ĐƯỢC ĐẶT TRÊN WEB — đơn ${x.orderCode || '?'}${x.customerName ? ` (${x.customerName})` : ''}`
                    : `• ${x.itemName} (tem ${x.code}): ${x.status === 'sold' ? 'đã bán' : 'đã gỡ khỏi quầy'}`
                )
                .join('\n') +
              '\n\nBỏ chiếc đó khỏi đơn và lấy chiếc khác. Khách muốn lấy đúng chiếc đã đặt web thì phải huỷ đơn web trước.'
          );
          return;
        }
      }
    } catch {}
    if (einvoiceBuyer) {
      try {
        await saveEinvoiceBuyer(saved.Id, einvoiceBuyer);
      } catch (err: any) {
        if (!window.confirm(`Không lưu được thông tin hóa đơn công ty (${err.message}). Vẫn thanh toán?`)) return;
      }
    }

    // If secondary display is enabled, automatically open/focus customer display on secondary monitor in full screen
    if (isSecondaryDisplayEnabled()) {
      openCustomerDisplayWindow(saved.Id);
    }

    if (type === 'cash') {
      broadcastCustomerOrder(saved, true, undefined, 'cash');
      setShowCashModal(true);
    } else {
      setShowQrModal(true);
    }
  };

  const handlePaymentSuccess = (updatedOrder: PosOrder, opts?: { autoFinish?: boolean }) => {
    setAutoPrintPaid(!!opts?.autoFinish);
    // Đơn đã thanh toán + bàn đã trả: đóng ngăn kéo không được lưu / huỷ đơn lần nữa
    hasUserModifiedRef.current = false;
    setShowCashModal(false);
    setShowQrModal(false);
    // Giữ đơn vừa thanh toán cho phiếu in (giỏ bên dưới bị xoá) — phiếu có QR xuất hóa đơn công ty
    setPaidOrder(updatedOrder);
    setShowPrintModal(true);
    setActiveOrder(null);
    setOrderItems([]);
    setEinvoiceBuyer(null);
    if (table?.Id) {
      onUpdateLocalTable?.(table.Id, null, 'available');
    }
    onOrderUpdated();
  };

  /** In xong bill QR → kết thúc bàn: đóng phiếu in + ngăn kéo (bàn đã trống từ lúc tiền về) */
  const finishAfterAutoPrint = useCallback(() => {
    setShowPrintModal(false);
    setPaidOrder(null);
    setAutoPrintPaid(false);
    hasUserModifiedRef.current = false;
    onClose();
  }, [onClose]);

  const handleMoveOrMerge = async () => {
    if (!targetTableId) {
      alert('Vui lòng chọn bàn đích!');
      return;
    }
    try {
      const res = await fetch('/api/pos/tables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: moveAction,
          sourceTableId: table?.Id,
          targetTableId,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        alert(data.message || 'Thành công!');
        setShowMoveTableModal(false);
        onClose();
        onOrderUpdated();
      } else {
        alert(data.error || 'Thao tác không thành công');
      }
    } catch (err) {
      alert('Lỗi kết nối máy chủ');
    }
  };

  if (!isOpen) return null;

  const totalQty = orderItems.reduce((a, i) => a + (Number(i.Quantity) || 0), 0);
  const tableLabel = table ? (/^bàn/i.test(table.Name) ? table.Name : `Bàn ${table.Name}`) : 'Mang về';
  const activeCategory = searchTokens.length ? 'Tất cả' : selectedCategory;
  const pickCategory = (cat: string) => {
    setSelectedCategory(cat);
    setBarcodeInput('');
    productGridRef.current?.scrollTo({ top: 0 });
  };
  const menuItemCls =
    'w-full min-h-12 px-4 flex items-center gap-3 text-left text-sm font-semibold hover:bg-slate-50 active:bg-slate-100 touch-manipulation disabled:opacity-40 disabled:pointer-events-none';
  const runMenu = (fn: () => void) => () => {
    setMenuOpen(false);
    fn();
  };
  /** Nút Khách / Ghi chú / Hóa đơn: có dữ liệu thì đổi nền và hiện tóm tắt */
  const infoBtnCls = (filled: boolean, open: boolean) =>
    `min-h-11 min-w-0 px-2 rounded-xl border text-sm font-semibold flex items-center justify-center gap-1.5 touch-manipulation transition-colors ${
      filled ? 'bg-[#ffe7c7] border-[#e9c795] text-[#6b3a10]' : 'bg-white border-slate-300 text-slate-900 hover:bg-slate-50'
    } ${open ? 'ring-2 ring-[#1a0f07]' : ''}`;

  return (
    <div
      className="fixed inset-0 z-40 bg-slate-900/40 flex justify-end"
      // Chỉ đóng khi bấm đúng vào lớp nền mờ — click trong các popup con (khách mới, thanh toán, in bill...)
      // nổi bọt lên đây và trước đây làm đóng luôn cả ngăn kéo bàn
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCloseDrawer();
      }}
    >
      <div
        className="bg-white w-full max-w-7xl h-full shadow-xl flex flex-col md:flex-row overflow-hidden animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ================= MENU: ô quét / tìm + cột danh mục + món ================= */}
        <div className="relative h-[42%] md:h-auto md:flex-1 min-w-0 flex flex-col bg-slate-50 border-r border-slate-200 overflow-hidden">
          <div className="p-3 short:p-2.5 bg-white border-b border-slate-200 flex items-stretch gap-2">
            <div className="relative flex-1 min-w-0">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none">
                <Icon name="scan" size={18} />
              </span>
              <input
                ref={barcodeInputRef}
                type="text"
                aria-label="Quét mã hoặc gõ tên món"
                placeholder="Quét mã hoặc gõ tên món"
                title="Phím tắt: F2"
                autoComplete="off"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                className={`${tInput} w-full pl-10 pr-12`}
              />
              {barcodeInput && (
                <button
                  type="button"
                  onClick={() => {
                    setBarcodeInput('');
                    barcodeInputRef.current?.focus();
                  }}
                  title="Xoá chữ đang tìm"
                  aria-label="Xoá chữ đang tìm"
                  className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-slate-500 hover:text-slate-900"
                >
                  <Icon name="x" size={16} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowCameraScanner(true)}
              className={`${tIconBtn} border border-slate-300 bg-white hover:bg-slate-50 text-slate-700`}
              title="Quét mã vạch bằng camera"
              aria-label="Quét mã vạch bằng camera"
            >
              <Icon name="camera" size={20} />
            </button>
          </div>

          {/* Báo kết quả quét / hết hàng — nổi lên trên để danh sách món không bị xô lệch */}
          {scanFeedback && (
            <div
              role="status"
              className={`absolute z-20 left-3 right-3 top-[4.25rem] pl-4 pr-1 min-h-11 rounded-xl text-sm font-semibold flex items-center justify-between gap-2 shadow-lg ${
                scanFeedback.type === 'success' ? 'bg-emerald-800 text-white' : 'bg-rose-800 text-white'
              }`}
            >
              <span className="py-2">{scanFeedback.message}</span>
              <button
                type="button"
                onClick={() => setScanFeedback(null)}
                title="Ẩn"
                aria-label="Ẩn thông báo"
                className="h-11 w-11 shrink-0 flex items-center justify-center"
              >
                <Icon name="x" size={16} />
              </button>
            </div>
          )}

          <div className="flex-1 min-h-0 flex flex-col md:flex-row">
            {/* Danh mục: cột dọc (màn ≥ 768px), hàng vuốt ngang trên điện thoại */}
            <nav
              aria-label="Danh mục món"
              className="shrink-0 md:w-[7.5rem] xl:w-40 flex md:flex-col gap-1.5 p-2 overflow-x-auto md:overflow-x-hidden md:overflow-y-auto no-scrollbar border-b md:border-b-0 md:border-r border-slate-200"
            >
              {categories.map((cat) => {
                const on = activeCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => pickCategory(cat)}
                    aria-pressed={on}
                    title={cat}
                    className={`shrink-0 min-h-12 px-3 md:px-2.5 py-1.5 rounded-xl text-sm leading-tight font-semibold text-left whitespace-nowrap md:whitespace-normal touch-manipulation transition-colors ${
                      on ? 'bg-[#1a0f07] text-white' : 'text-slate-800 bg-white md:bg-transparent hover:bg-white active:bg-slate-200'
                    }`}
                  >
                    <span className="md:line-clamp-2 break-words">{cat}</span>
                  </button>
                );
              })}
            </nav>

            {/* Món */}
            <div ref={productGridRef} className="flex-1 min-w-0 overflow-y-auto p-3 short:p-2.5 custom-scrollbar">
              {loadingProducts ? (
                <div className="h-40 flex items-center justify-center text-slate-500 text-sm">Đang tải thực đơn...</div>
              ) : filteredProducts.length === 0 ? (
                <div className="h-40 flex flex-col items-center justify-center gap-3 text-slate-600 text-sm text-center">
                  <span>{barcodeInput ? `Không có món nào khớp "${barcodeInput}"` : 'Danh mục này chưa có món'}</span>
                  {barcodeInput && (
                    <button type="button" className={tBtnSecondary} onClick={() => setBarcodeInput('')}>
                      Xem lại tất cả món
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                  {filteredProducts.map((p) => {
                    const inBasketCount = orderItems.find((i) => i.ProductId === p.Id)?.Quantity || 0;
                    const fg = fgStock[p.Id];
                    const fgLeft = fg ? fg.available - inBasketCount : null;
                    const soldOut = fgLeft !== null && fgLeft <= 0;
                    const blocked = soldOut || shiftOpen === false;
                    return (
                      <button
                        key={p.Id}
                        type="button"
                        // Không dùng `disabled`: chạm vào món hết hàng vẫn phải báo lý do
                        onClick={() => handleAddItem(p)}
                        aria-disabled={blocked}
                        className={`relative min-h-[5.75rem] short:min-h-[5.25rem] rounded-xl p-3 short:p-2.5 text-left flex flex-col justify-between gap-2 select-none touch-manipulation transition-colors ${
                          inBasketCount > 0 ? 'ring-2 ring-[#1a0f07]' : 'ring-1 ring-slate-200'
                        } ${blocked ? 'bg-slate-100 text-slate-600 cursor-not-allowed' : 'bg-white text-slate-900 hover:ring-slate-400 active:bg-[#ffe7c7]'}`}
                      >
                        <span className={`font-semibold text-sm leading-snug line-clamp-2 ${inBasketCount > 0 ? 'pr-8' : ''}`}>{p.Name}</span>
                        {inBasketCount > 0 && (
                          <span className="absolute top-1.5 right-1.5 min-w-7 h-7 px-1.5 rounded-lg bg-[#1a0f07] text-white text-sm font-bold tabular-nums flex items-center justify-center">
                            {inBasketCount}
                          </span>
                        )}
                        <span className="flex items-baseline justify-between gap-1.5">
                          <span className="text-base font-bold tabular-nums whitespace-nowrap">{vnd(p.SellPrice || p.CostPrice || 0)}</span>
                          {fg ? (
                            <span
                              title={`Tồn ${fg.onHand}${fg.reserved ? ` · giữ cho đơn đặt ${fg.reserved}` : ''} — dùng chung với web`}
                              className={`text-xs font-bold whitespace-nowrap ${
                                fgLeft! <= 0 ? 'text-rose-800' : fgLeft! <= 2 ? 'text-amber-800' : 'text-slate-600'
                              }`}
                            >
                              {fgLeft! <= 0 ? 'Hết' : `Còn ${fgLeft}`}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-600 truncate">{p.Unit}</span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ================= GIỎ HÀNG ================= */}
        <div className="w-full flex-1 md:flex-none min-h-0 md:h-full md:w-[21rem] lg:w-[22.5rem] xl:w-[26rem] shrink-0 bg-white flex flex-col border-t md:border-t-0 z-10">
          {/* Tên bàn · ⋯ · đóng */}
          <div className="px-3 py-2.5 short:py-2 flex items-center justify-between gap-2">
            <div className="min-w-0 pl-1">
              <h2 className="font-bold text-lg leading-tight text-slate-900 truncate">{tableLabel}</h2>
              <p className="text-xs text-slate-600 tabular-nums">
                {savingOrder ? 'Đang lưu đơn...' : orderItems.length ? `${orderItems.length} món, số lượng ${totalQty}` : 'Chưa chọn món'}
              </p>
            </div>
            <div className="relative flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Thao tác khác"
                title="Lưu đơn, in tạm tính, đổi bàn, huỷ bàn..."
                className={`${tIconBtn} border border-slate-300 bg-white hover:bg-slate-50 text-slate-900`}
              >
                <Icon name="dots" size={22} />
              </button>
              <button
                type="button"
                onClick={handleCloseDrawer}
                title="Đóng"
                aria-label="Đóng"
                className={`${tIconBtn} bg-slate-100 hover:bg-slate-200 text-slate-900`}
              >
                <Icon name="x" size={20} />
              </button>

              {menuOpen && (
                <>
                  <button type="button" aria-label="Đóng danh sách thao tác" className="fixed inset-0 z-40 cursor-default" onClick={() => setMenuOpen(false)} />
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-1.5 z-50 w-72 max-h-[75vh] overflow-y-auto bg-white border border-slate-300 rounded-xl shadow-xl py-1 text-slate-900"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className={menuItemCls}
                      disabled={savingOrder || orderItems.length === 0}
                      onClick={runMenu(async () => {
                        if (await handleSaveOrder()) triggerScanFeedback('Đã lưu đơn', 'success');
                      })}
                    >
                      <Icon name="save" size={18} /> Lưu đơn
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={menuItemCls}
                      disabled={orderItems.length === 0}
                      onClick={runMenu(() => setShowPrintModal(true))}
                    >
                      <Icon name="print" size={18} /> In tạm tính
                    </button>
                    {table && table.CurrentOrderId && (
                      <button type="button" role="menuitem" className={menuItemCls} onClick={runMenu(() => setShowMoveTableModal(true))}>
                        <Icon name="move" size={18} /> Đổi bàn, gộp bàn
                      </button>
                    )}
                    <div className="my-1 border-t border-slate-200" />
                    <button type="button" role="menuitemcheckbox" aria-checked={secondaryDisplayOn} className={menuItemCls} onClick={handleToggleSecondaryOption}>
                      <Icon name="monitor" size={18} />
                      <span className="flex-1">Màn hình khách</span>
                      <span className="text-xs text-slate-600">{secondaryDisplayOn ? 'Đang bật' : 'Đang tắt'}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={autoFocusScanner}
                      className={menuItemCls}
                      onClick={() => setAutoFocusScanner((v) => !v)}
                    >
                      <Icon name="scan" size={18} />
                      <span className="flex-1">Tự chọn lại ô quét</span>
                      <span className="text-xs text-slate-600">{autoFocusScanner ? 'Đang bật' : 'Đang tắt'}</span>
                    </button>
                    {(orderItems.length > 0 || (table && (table.CurrentOrderId || activeOrder?.Id))) && (
                      <div className="my-1 border-t border-slate-200" />
                    )}
                    {orderItems.length > 0 && (
                      <button type="button" role="menuitem" className={`${menuItemCls} text-rose-700`} onClick={runMenu(handleClearAllItems)}>
                        <Icon name="x" size={18} /> Xoá hết món
                      </button>
                    )}
                    {table && (table.CurrentOrderId || activeOrder?.Id || orderItems.length > 0) && (
                      <button type="button" role="menuitem" className={`${menuItemCls} text-rose-700`} onClick={runMenu(handleCancelTableOrder)}>
                        <Icon name="trash" size={18} /> Huỷ đơn, trả bàn trống
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Khách · Ghi chú · Hóa đơn — chạm mới mở */}
          <div className="px-3 pb-2.5 short:pb-2 border-b border-slate-200 space-y-2">
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                aria-expanded={infoPanel === 'customer'}
                onClick={() => setInfoPanel((v) => (v === 'customer' ? null : 'customer'))}
                className={infoBtnCls(!!(selectedCustomer || customerName), infoPanel === 'customer')}
                title={selectedCustomer?.Name || customerName || 'Chọn khách để tích điểm'}
              >
                <Icon name="user" size={16} />
                <span className="truncate">{selectedCustomer?.Name || customerName || 'Khách'}</span>
              </button>
              <button
                type="button"
                aria-expanded={infoPanel === 'note'}
                onClick={() => setInfoPanel((v) => (v === 'note' ? null : 'note'))}
                className={infoBtnCls(!!orderNote.trim(), infoPanel === 'note')}
                title={orderNote || 'Ghi chú đơn hàng'}
              >
                <Icon name="note" size={16} />
                <span className="truncate">{orderNote.trim() || 'Ghi chú'}</span>
              </button>
              <button
                type="button"
                onClick={() => setBuyerDraft(einvoiceBuyer || { fullName: customerName || '' })}
                className={infoBtnCls(!!einvoiceBuyer, false)}
                title={einvoiceBuyer ? `${einvoiceBuyer.legalName} — MST ${einvoiceBuyer.taxCode}` : 'Hóa đơn công ty (nhập MST)'}
              >
                <Icon name="receipt" size={16} />
                <span className="truncate">{einvoiceBuyer?.taxCode || 'Hóa đơn'}</span>
              </button>
            </div>

            {infoPanel === 'customer' && (
              <div className="relative flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <input
                    type="text"
                    autoFocus
                    aria-label="Tìm khách theo tên hoặc số điện thoại"
                    placeholder="Tên hoặc SĐT khách"
                    value={customerSearch}
                    onChange={(e) => {
                      setCustomerSearch(e.target.value);
                      if (!selectedCustomer) setCustomerName(e.target.value);
                      hasUserModifiedRef.current = true;
                    }}
                    onFocus={() => {
                      if (customerMatches.length > 0) setShowCustomerDropdown(true);
                    }}
                    className={`${tInput} w-full`}
                  />
                  {searchingCustomers && (
                    <span className="absolute right-3 top-1/2 -mt-2 w-4 h-4 border-2 border-slate-300 border-t-[#c8773a] rounded-full animate-spin" />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setQuickAddName(customerSearch.trim());
                    setQuickAddPhone('');
                    setShowQuickAddCustomerModal(true);
                  }}
                  title="Thêm khách hàng mới"
                  className={`${tBtnSecondary} !px-3 whitespace-nowrap`}
                >
                  <Icon name="plus" size={16} /> Khách mới
                </button>

                {showCustomerDropdown && customerMatches.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white rounded-xl shadow-xl border border-slate-300 z-50 divide-y divide-slate-200 max-h-60 overflow-y-auto custom-scrollbar">
                    {customerMatches.map((c) => (
                      <button
                        key={c.Id}
                        type="button"
                        onClick={() => {
                          setSelectedCustomer(c);
                          setCustomerName(c.Name);
                          setUsePointsDiscount(false);
                          setPointsToRedeem(0);
                          setShowCustomerDropdown(false);
                          setCustomerSearch('');
                          setInfoPanel(null);
                          hasUserModifiedRef.current = true;
                        }}
                        className="w-full min-h-14 px-3 py-2 text-left hover:bg-slate-50 active:bg-[#ffe7c7] flex items-center justify-between gap-3 text-sm"
                      >
                        <span className="min-w-0">
                          <span className="block font-semibold text-slate-900 truncate">{c.Name}</span>
                          <span className="block text-xs text-slate-600 tabular-nums">{c.Phone}</span>
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums">{c.Points} điểm</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {infoPanel === 'note' && (
              <textarea
                rows={2}
                autoFocus
                aria-label="Ghi chú đơn hàng"
                placeholder="Ví dụ: ít đường, lấy lúc 17h"
                value={orderNote}
                onChange={(e) => {
                  hasUserModifiedRef.current = true;
                  setOrderNote(e.target.value);
                }}
                className="block w-full px-3 py-2 rounded-xl border border-slate-300 text-base text-slate-900 bg-white placeholder:text-slate-500 resize-none focus:outline-none focus:border-[#c8773a] focus:ring-2 focus:ring-[#c8773a]/20"
              />
            )}

            {/* Khách đã chọn: điểm + dùng điểm */}
            {selectedCustomer && (
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 pl-1 leading-tight tabular-nums whitespace-nowrap">
                  <span className="block truncate font-semibold text-slate-900">
                    {selectedCustomer.Points} điểm
                    <span className="font-normal text-slate-600">
                      , {selectedCustomer.Rank === 'diamond' ? 'Kim cương' : selectedCustomer.Rank === 'vip' ? 'VIP' : 'Thành viên'}
                    </span>
                  </span>
                  <span className="block truncate text-xs text-emerald-800">Cộng {pointsEarned} điểm</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {usePointsDiscount && (
                    <input
                      type="number"
                      inputMode="numeric"
                      min="1"
                      max={selectedCustomer.Points}
                      aria-label="Số điểm muốn dùng"
                      value={pointsToRedeem}
                      onChange={(e) => {
                        setPointsToRedeem(Math.min(selectedCustomer.Points, Math.max(0, parseInt(e.target.value, 10) || 0)));
                        hasUserModifiedRef.current = true;
                      }}
                      className={`${tInput} w-16 !px-1 text-center font-bold tabular-nums`}
                    />
                  )}
                  {selectedCustomer.Points >= 10 && (
                    <button
                      type="button"
                      aria-pressed={usePointsDiscount}
                      title="1 điểm giảm 1.000 đ"
                      onClick={() => {
                        const next = !usePointsDiscount;
                        setUsePointsDiscount(next);
                        setPointsToRedeem(next ? Math.min(selectedCustomer.Points, Math.floor(subtotal / 1000)) : 0);
                        hasUserModifiedRef.current = true;
                      }}
                      className={`${tChip(usePointsDiscount)} !px-3`}
                    >
                      Dùng điểm
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomer(null);
                      setCustomerName('');
                      setUsePointsDiscount(false);
                      setPointsToRedeem(0);
                      hasUserModifiedRef.current = true;
                    }}
                    title="Bỏ chọn khách"
                    aria-label="Bỏ chọn khách"
                    className={`${tIconBtn} text-slate-600 hover:bg-slate-100`}
                  >
                    <Icon name="x" size={16} />
                  </button>
                </span>
              </div>
            )}
          </div>

          {/* Món trong đơn */}
          <div className="flex-1 min-h-[7rem] overflow-y-auto px-3 custom-scrollbar divide-y divide-slate-200">
            {orderItems.length === 0 ? (
              <div className="h-full min-h-[7rem] flex items-center justify-center text-slate-600 text-sm text-center px-6">
                Quét mã hoặc chạm vào món để thêm vào đơn
              </div>
            ) : (
              orderItems.map((it, idx) => {
                const pct = it.DiscountPercent ?? null;
                const hasLegacy = !pct && (Number(it.Discount) || 0) > 0;
                return (
                  <div key={idx} className="py-3 short:py-2.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-slate-900 leading-snug line-clamp-2">{it.ProductName}</p>
                        <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                          {vnd(it.Price)}/{it.Unit}
                        </p>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <p className="font-bold text-base leading-snug text-slate-900">{vnd(it.Subtotal)}</p>
                        {(Number(it.Discount) || 0) > 0 && <p className="text-xs text-slate-600 line-through">{vnd(it.Quantity * it.Price)}</p>}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleUpdateQty(idx, -1)}
                        aria-label={`Bớt 1 ${it.ProductName}`}
                        className={`${tIconBtn} bg-slate-100 hover:bg-slate-200 text-slate-900`}
                      >
                        <Icon name="minus" size={18} />
                      </button>
                      <span className="font-bold tabular-nums text-lg text-slate-900 min-w-8 text-center">{it.Quantity}</span>
                      <button
                        type="button"
                        onClick={() => handleUpdateQty(idx, 1)}
                        aria-label={`Thêm 1 ${it.ProductName}`}
                        className={`${tIconBtn} bg-slate-100 hover:bg-slate-200 text-slate-900`}
                      >
                        <Icon name="plus" size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPctOpenIdx((v) => (v === idx ? null : idx))}
                        title="Giảm giá % cho món này"
                        aria-expanded={pctOpenIdx === idx}
                        className={`h-11 min-w-[3.5rem] px-2 ml-auto rounded-xl text-sm font-semibold tabular-nums touch-manipulation ${
                          pct || hasLegacy ? 'bg-[#ffe7c7] text-[#6b3a10]' : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {pct ? `−${pct}%` : hasLegacy ? `−${vnd(it.Discount)}` : 'Giảm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setNoteOpenIdx((v) => (v === idx ? null : idx))}
                        title="Ghi chú món"
                        aria-label="Ghi chú món"
                        aria-expanded={!!it.Note || noteOpenIdx === idx}
                        className={`${tIconBtn} ${it.Note ? 'bg-[#ffe7c7] text-[#6b3a10]' : 'text-slate-700 hover:bg-slate-100'}`}
                      >
                        <Icon name="note" size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(idx)}
                        title="Bỏ món"
                        aria-label={`Bỏ ${it.ProductName}`}
                        className={`${tIconBtn} text-slate-700 hover:text-rose-700 hover:bg-rose-50`}
                      >
                        <Icon name="trash" size={18} />
                      </button>
                    </div>

                    {pctOpenIdx === idx && (
                      <div className="space-y-2 bg-slate-50 rounded-xl p-2">
                        <div className="grid grid-cols-4 gap-1.5">
                          {PCT_CHIPS.map((p) => (
                            <button
                              key={p}
                              type="button"
                              className={`${tChip((pct || 0) === p && !hasLegacy)} !px-1`}
                              onClick={() => {
                                handleUpdatePct(idx, p ? p : '');
                                setPctOpenIdx(null);
                              }}
                            >
                              {p ? `${p}%` : 'Không'}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2 text-sm text-slate-700">
                          <label className="flex items-center gap-2">
                            Mức khác
                            <input
                              type="number"
                              inputMode="decimal"
                              min={0}
                              max={100}
                              value={pct ?? ''}
                              onChange={(e) => handleUpdatePct(idx, e.target.value)}
                              className={`${tInput} w-20 text-center tabular-nums`}
                            />
                            %
                          </label>
                          <button type="button" className={`${tBtnSecondary} ml-auto`} onClick={() => setPctOpenIdx(null)}>
                            Xong
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Hiện khi đã có ghi chú hoặc bấm nút ghi chú */}
                    {(it.Note || noteOpenIdx === idx) && (
                      <input
                        type="text"
                        autoFocus={noteOpenIdx === idx && !it.Note}
                        aria-label={`Ghi chú ${it.ProductName}`}
                        placeholder="Ví dụ: ít đường, hâm nóng"
                        value={it.Note || ''}
                        onChange={(e) => handleUpdateNote(idx, e.target.value)}
                        className={`${tInput} w-full text-sm`}
                      />
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Tổng tiền + thanh toán */}
          <div className="p-3 short:p-2.5 border-t-2 border-[#1a0f07] space-y-1.5 text-sm tabular-nums">
            {(lineDiscount > 0 || discountAmount > 0 || pointsDiscount > 0) && (
              <div className="flex justify-between text-slate-700">
                <span>Tiền món</span>
                <span className="font-semibold">{vnd(grossAmount)}</span>
              </div>
            )}
            {lineDiscount > 0 && (
              <div className="flex justify-between text-rose-700">
                <span>Giảm giá món</span>
                <span className="font-semibold">−{vnd(lineDiscount)}</span>
              </div>
            )}
            {/* Giảm giá cả đơn kiểu cũ (đơn tạo trước khi đổi sang chiết khấu % từng món) — chỉ hiện để bỏ */}
            {discountAmount > 0 && (
              <div className="flex items-center justify-between text-rose-700">
                <span>Giảm giá đơn (cũ)</span>
                <span className="flex items-center gap-2">
                  <span className="font-semibold">−{vnd(discountAmount)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      hasUserModifiedRef.current = true;
                      setDiscountAmount(0);
                    }}
                    className="h-10 px-3 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
                  >
                    Bỏ
                  </button>
                </span>
              </div>
            )}
            {pointsDiscount > 0 && (
              <div className="flex justify-between text-rose-700">
                <span>Dùng {pointsToRedeem} điểm</span>
                <span className="font-semibold">−{vnd(pointsDiscount)}</span>
              </div>
            )}

            <div className="flex justify-between items-baseline gap-3 px-1">
              <span className="font-semibold text-slate-800 text-base">Tổng cộng</span>
              <span className="font-extrabold text-[28px] leading-tight tracking-tight text-slate-900">{vnd(finalAmount)}</span>
            </div>

            {shiftOpen === false ? (
              <div className="rounded-xl bg-rose-50 p-2 pl-3 flex items-center justify-between gap-3 text-rose-800 font-semibold">
                <span>Chưa mở ca nên chưa bán được</span>
                {canAccess('pos-shifts') && (
                  <button
                    type="button"
                    className={tBtnPrimary}
                    onClick={async () => {
                      await handleCloseDrawer();
                      setActivePage('pos-shifts');
                    }}
                  >
                    Mở ca
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenPayment('cash')}
                  disabled={orderItems.length === 0 || savingOrder}
                  className={`${tBtnPrimary} !px-2 min-h-14 short:min-h-12 text-base`}
                >
                  <Icon name="cash" size={20} /> Tiền mặt
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenPayment('qr')}
                  disabled={orderItems.length === 0 || savingOrder}
                  className={`${tBtnPrimary} !px-2 min-h-14 short:min-h-12 text-base`}
                >
                  <Icon name="qr" size={20} /> Chuyển khoản
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* QR Payment Modal */}
      <PosQrPaymentModal
        order={activeOrder || currentOrderObject}
        isOpen={showQrModal}
        onClose={() => setShowQrModal(false)}
        onPaymentSuccess={(o) => handlePaymentSuccess(o, { autoFinish: true })}
        receiptTemplate={receiptTemplate}
      />

      {/* Cash Payment Modal */}
      <PosCashPaymentModal
        order={activeOrder || currentOrderObject}
        isOpen={showCashModal}
        onClose={() => setShowCashModal(false)}
        onPaymentSuccess={handlePaymentSuccess}
      />

      {/* Thông tin hóa đơn công ty (hóa đơn điện tử tự xuất khi thanh toán) */}
      {buyerDraft && (
        // chặn click nổi lên lớp nền của ngăn kéo (lớp nền bấm = đóng ngăn kéo)
        <div onClick={(e) => e.stopPropagation()}>
        <Modal
          title="Hóa đơn công ty"
          subtitle="Hóa đơn điện tử tự xuất khi thanh toán sẽ ghi thông tin này"
          onClose={() => setBuyerDraft(null)}
          width="max-w-xl"
          footer={
            <>
              {einvoiceBuyer && (
                <button type="button" className={btnSecondary} onClick={clearEinvoiceBuyer}>
                  Bỏ hóa đơn công ty
                </button>
              )}
              <button type="button" className={btnSecondary} onClick={() => setBuyerDraft(null)}>
                Đóng
              </button>
              <button type="button" className={btnPrimary} onClick={confirmBuyerDraft}>
                Lưu
              </button>
            </>
          }
        >
          <div className="p-5">
            <BuyerFields value={buyerDraft} onChange={setBuyerDraft} companyRequired />
          </div>
        </Modal>
        </div>
      )}

      {/* Print Bill Modal */}
      <PosPrintReceiptModal
        order={paidOrder || activeOrder || currentOrderObject}
        template={receiptTemplate}
        isOpen={showPrintModal}
        onClose={() => {
          setShowPrintModal(false);
          setPaidOrder(null);
          setAutoPrintPaid(false);
        }}
        autoPrint={autoPrintPaid}
        onAutoPrinted={finishAfterAutoPrint}
      />

      {/* Move / Merge Table Modal */}
      {showMoveTableModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-xl border border-slate-200 space-y-4">
            <h3 className="font-semibold text-base text-slate-900">
              Đổi bàn, gộp bàn ({table?.Name})
            </h3>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMoveAction('move')}
                className={`${tChip(moveAction === 'move')} flex-1 min-h-12`}
              >
                Chuyển sang bàn trống
              </button>
              <button
                type="button"
                onClick={() => setMoveAction('merge')}
                className={`${tChip(moveAction === 'merge')} flex-1 min-h-12`}
              >
                Gộp vào bàn khác
              </button>
            </div>

            <div>
              <label className="block text-sm text-slate-700 mb-1">Chọn bàn đích</label>
              <select
                value={targetTableId}
                onChange={(e) => setTargetTableId(Number(e.target.value) || '')}
                className={`${tInput} w-full h-12`}
              >
                <option value="">-- Chọn bàn --</option>
                {allTables
                  .filter((t) => t.Id !== table?.Id)
                  .filter((t) =>
                    moveAction === 'move' ? t.Status === 'available' : t.Status !== 'available'
                  )
                  .map((t) => (
                    <option key={t.Id} value={t.Id}>
                      {t.Name} ({t.Status === 'available' ? 'Bàn trống' : 'Đang có khách'})
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowMoveTableModal(false)}
                className={tBtnSecondary}
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleMoveOrMerge}
                className={tBtnPrimary}
              >
                Xác nhận
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUICK ADD CUSTOMER MODAL */}
      {showQuickAddCustomerModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-xl space-y-4 border border-slate-200">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-[#c8773a]">
                  <Icon name="user" size={18} />
                </span>
                <h3 className="font-semibold text-base text-slate-900">Thêm khách hàng</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowQuickAddCustomerModal(false)}
                title="Đóng"
                className={`${tIconBtn} bg-slate-100 hover:bg-slate-200 text-slate-500`}
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            <form onSubmit={handleQuickAddCustomer} className="space-y-3">
              <div>
                <label className="block text-sm text-slate-700 mb-1">
                  Họ và tên khách hàng <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: Chị Lan"
                  value={quickAddName}
                  onChange={(e) => setQuickAddName(e.target.value)}
                  className={`${tInput} w-full h-12 font-semibold`}
                />
              </div>

              <div>
                <label className="block text-sm text-slate-700 mb-1">
                  Số điện thoại <span className="text-rose-500">*</span>
                </label>
                <input
                  type="tel"
                  required
                  placeholder="0912xxxxxx"
                  value={quickAddPhone}
                  onChange={(e) => setQuickAddPhone(e.target.value)}
                  className={`${tInput} w-full h-12 tabular-nums`}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowQuickAddCustomerModal(false)}
                  className={tBtnSecondary}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={quickAddSaving}
                  className={tBtnPrimary}
                >
                  {quickAddSaving ? 'Đang lưu...' : 'Lưu và chọn khách'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CAMERA SCANNER MODAL */}
      <PosCameraScannerModal
        isOpen={showCameraScanner}
        onClose={() => setShowCameraScanner(false)}
        onScan={handleProcessBarcode}
      />
    </div>
  );
}
