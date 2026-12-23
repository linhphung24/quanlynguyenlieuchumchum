'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Invoice, InvoiceDetail, Product, Recipe, RecipeIngredient, Supplier } from '@/types';
import { toVietnameseWords } from '@/lib/amountInWords';
import { safeHeaderValue, toLocalDateStr, ceilMoney } from '@/lib/utils';
import { useApp } from '@/contexts/AppContext';
import { DecimalInput } from '@/components/shared/DecimalInput';

import { inputCls, fieldCls, labelCls, btnPrimary, btnSecondary, rowIconBtn, rowIconBtnDanger, Icon, Modal, fmtMoney } from '@/components/shared/ui';
import DateInput from '@/components/shared/DateInput';
interface InvoiceVoucherModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  initialType?: 'in' | 'out';
  editingInvoice?: Invoice | null;
  products: Product[];
  recipes: Recipe[];
  onProductsUpdated?: (products: Product[]) => void;
}

export default function InvoiceVoucherModal({
  isOpen,
  onClose,
  onSaved,
  initialType = 'in',
  editingInvoice = null,
  products,
  recipes,
  onProductsUpdated,
}: InvoiceVoucherModalProps) {
  const { user, currentModule } = useApp();
  // Id = 0 là phiếu mới được điền sẵn (vd mở từ Sổ công nợ), không phải sửa phiếu có sẵn
  const isEdit = !!editingInvoice?.Id;
  const [type, setType] = useState<'in' | 'out'>(initialType);
  const [invDate, setInvDate] = useState<string>(toLocalDateStr(new Date()));
  const [code, setCode] = useState<string>('');
  const [partner, setPartner] = useState<string>('');
  const [supplierId, setSupplierId] = useState<number | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [currentDebt, setCurrentDebt] = useState<number | null>(null);
  const [note, setNote] = useState<string>('');
  const [imageUrl, setImageUrl] = useState<string>('');

  const [details, setDetails] = useState<InvoiceDetail[]>([
    { ProductName: '', Unit: 'kg', Amount: 1, Price: 0 },
  ]);

  // Product catalog state (fresh copy to allow immediate reloading without whole-page refresh)
  const [productList, setProductList] = useState<Product[]>(products);
  const [reloadingUnits, setReloadingUnits] = useState(false);
  const [unitReloadNotice, setUnitReloadNotice] = useState<string | null>(null);

  // Sync with prop when prop changes
  useEffect(() => {
    if (products && products.length > 0) {
      setProductList(products);
    }
  }, [products]);

  // Recipe load for export
  const [selectedRecipeId, setSelectedRecipeId] = useState<number>(0);
  const [recipeYield, setRecipeYield] = useState<number>(1);

  const [saving, setSaving] = useState(false);
  const [violations, setViolations] = useState<string[]>([]);

  // AI đọc ảnh hóa đơn NCC → điền phiếu nhập nháp
  const [aiRead, setAiRead] = useState(false);
  const [aiReading, setAiReading] = useState(false);
  const [aiReview, setAiReview] = useState<{ notes: string[]; lines: { index: number; rawName: string; warning: string; candidates: { id: number; name: string; unit: string }[] }[] } | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    fetch('/api/ai/settings')
      .then((r) => r.json())
      .then((d) => setAiRead(!!d.features?.invoiceRead))
      .catch(() => setAiRead(false));
  }, [isOpen]);

  const handleAiReadInvoice = async (file: File) => {
    const hasLines = details.some((d) => d.ProductName.trim());
    if (hasLines && !window.confirm('Thay các dòng hàng đang có bằng kết quả AI đọc từ ảnh?')) return;
    setAiReading(true);
    setAiReview(null);
    try {
      const fd = new FormData();
      fd.append('photo', file, file.name || 'hoa-don.jpg');
      const res = await fetch('/api/invoices/ai-read', { method: 'POST', body: fd });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'AI không đọc được ảnh');
      if (d.supplierName) setPartner(d.supplierName);
      if (d.invoiceDate) setInvDate(d.invoiceDate);
      if (d.imageUrl) setImageUrl(d.imageUrl);
      if (d.invoiceNo && !note.trim()) setNote(`Nhập hàng theo HĐ số ${d.invoiceNo}${d.supplierName ? ' - ' + d.supplierName : ''}`);
      const lines: InvoiceDetail[] = (d.lines || []).map((l: any) => {
        const prod = l.productId ? productList.find((p) => p.Id === l.productId) : null;
        return {
          ProductName: prod ? prod.Name : l.rawName,
          ProductId: prod ? prod.Id : null,
          ProductCode: prod ? prod.Code : undefined,
          Unit: prod?.Unit || l.unit || 'kg',
          Amount: Number(l.qty) || 0,
          Price: Number(l.price) || 0,
        };
      });
      if (lines.length) setDetails(lines);
      setAiReview({
        notes: d.notes || [],
        lines: (d.lines || [])
          .map((l: any, index: number) => ({ index, rawName: l.rawName, warning: l.warning, candidates: l.candidates || [] }))
          .filter((l: any) => l.warning),
      });
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setAiReading(false);
    }
  };

  const pickAiCandidate = (index: number, productId: number) => {
    const prod = productList.find((p) => p.Id === productId);
    if (!prod) return;
    setDetails((prev) => prev.map((x, i) => (i === index ? { ...x, ProductName: prod.Name, ProductId: prod.Id, ProductCode: prod.Code, Unit: prod.Unit || x.Unit } : x)));
    setAiReview((r) => (r ? { ...r, lines: r.lines.filter((l) => l.index !== index) } : r));
  };

  // Load suppliers list
  useEffect(() => {
    fetch('/api/suppliers')
      .then((r) => r.json())
      .then((d) => {
        if (d.suppliers) setSuppliers(d.suppliers);
      })
      .catch((err) => console.error(err));
  }, []);

  // Track debt for selected partner
  useEffect(() => {
    if (type !== 'in' || !partner?.trim()) {
      if (type === 'in') setSupplierId(null);
      setCurrentDebt(null);
      return;
    }
    const match = suppliers.find(
      (s) => s.Name.trim().toLowerCase() === partner.trim().toLowerCase()
    );
    if (match) {
      setSupplierId(match.Id);
      fetch(`/api/debts?supplierId=${match.Id}`)
        .then((r) => r.json())
        .then((d) => {
          if (d.detail) setCurrentDebt(d.detail.CuoiKy);
        })
        .catch(() => {});
    } else {
      setSupplierId(null);
      setCurrentDebt(null);
    }
  }, [partner, type, suppliers]);

  // Initialize modal state on open or invoice change
  useEffect(() => {
    if (!isOpen) return;

    // Load freshest product list on modal open
    fetch('/api/products')
      .then((r) => r.json())
      .then((d) => {
        if (d.products && d.products.length > 0) {
          setProductList(d.products);
          if (onProductsUpdated) onProductsUpdated(d.products);
        }
      })
      .catch((err) => console.error(err));

    if (isEdit && editingInvoice) {
      setType(editingInvoice.Type);
      setInvDate(editingInvoice.InvDate);
      setCode(editingInvoice.Code);
      setPartner(editingInvoice.Partner || '');
      setSupplierId(editingInvoice.SupplierId || null);
      setNote(editingInvoice.Note || '');
      setImageUrl(editingInvoice.ImageUrl || '');

      // Load details concurrently with freshest products
      Promise.all([
        fetch('/api/products').then((r) => r.json()).catch(() => ({ products: [] })),
        fetch(`/api/invoices/${editingInvoice.Id}/details`).then((res) => res.json()).catch(() => ({ details: [] })),
      ]).then(([prodData, invData]) => {
        const fresh: Product[] = (prodData.products && prodData.products.length > 0) ? prodData.products : productList;
        if (prodData.products && prodData.products.length > 0) {
          setProductList(fresh);
          if (onProductsUpdated) onProductsUpdated(fresh);
        }
        if (invData.details && invData.details.length > 0) {
          const mapped = invData.details.map((d: InvoiceDetail) => {
            const prod = fresh.find(
              (p) =>
                (d.ProductId && p.Id === d.ProductId) ||
                p.Name.toLowerCase() === d.ProductName?.toLowerCase()
            );
            return {
              ...d,
              Unit: prod?.Unit || d.Unit || 'kg',
            };
          });
          setDetails(mapped);
        }
      });
    } else {
      setType(initialType);
      const today = toLocalDateStr(new Date());
      setInvDate(today);
      const prefix = initialType === 'in' ? 'NK-' : 'XK-';
      const rand = Math.floor(1000 + Math.random() * 9000);
      setCode(`${prefix}${today.replace(/-/g, '').slice(2)}-${rand}`);
      // Mở từ Sổ công nợ: điền sẵn NCC (bản ghi Id = 0 là phiếu MỚI, không phải sửa)
      setPartner(editingInvoice?.Partner || '');
      setSupplierId(editingInvoice?.SupplierId || null);
      setCurrentDebt(null);
      setNote(editingInvoice?.Note || '');
      setImageUrl('');
      setDetails([{ ProductName: '', Unit: 'kg', Amount: 1, Price: 0 }]);
    }
    setViolations([]);
  }, [isOpen, editingInvoice?.Id]);

  const totalAmount = useMemo(() => {
    return details.reduce((sum, d) => sum + (Number(d.Amount || 0) * Number(d.Price || 0)), 0);
  }, [details]);

  const [fetchingFifo, setFetchingFifo] = useState(false);

  const fetchFifoPrice = async (pName: string, qty: number, fallback: number = 0) => {
    if (!pName || !pName.trim()) return null;
    try {
      const res = await fetch(
        `/api/batches/fifo-price?productName=${encodeURIComponent(pName.trim())}&qty=${qty || 0}&fallbackPrice=${fallback || 0}`
      );
      if (res.ok) {
        const data = await res.json();
        return data;
      }
    } catch (e) {
      console.error('Error fetching FIFO price:', e);
    }
    return null;
  };

  /**
   * Tải lại đơn vị tính mặc định từ Danh mục Sản phẩm cho tất cả các dòng hiện tại
   * mà không cần xóa đi nhập lại.
   */
  const handleReloadUnits = async () => {
    setReloadingUnits(true);
    setUnitReloadNotice(null);
    try {
      const res = await fetch('/api/products');
      if (!res.ok) throw new Error('Không thể tải danh mục sản phẩm từ máy chủ');
      const data = await res.json();
      const freshProducts: Product[] = data.products || [];
      setProductList(freshProducts);
      if (onProductsUpdated) {
        onProductsUpdated(freshProducts);
      }

      let updatedCount = 0;
      setDetails((prevDetails) => {
        return prevDetails.map((row) => {
          if (!row.ProductName?.trim()) return row;
          const trimmed = row.ProductName.trim().toLowerCase();
          const prod = freshProducts.find(
            (p) =>
              (row.ProductId && p.Id === row.ProductId) ||
              p.Name.trim().toLowerCase() === trimmed
          );
          if (prod) {
            const hasChanged = row.Unit !== prod.Unit || row.ProductId !== prod.Id;
            if (hasChanged) {
              updatedCount++;
            }
            return {
              ...row,
              ProductId: prod.Id,
              ProductCode: prod.Code || '',
              Unit: prod.Unit || 'kg',
            };
          }
          return row;
        });
      });

      const msg = updatedCount > 0
        ? `Đã cập nhật ĐVT cho ${updatedCount} dòng theo danh mục sản phẩm mới nhất!`
        : `Đã làm mới danh mục (${freshProducts.length} sản phẩm). ĐVT các dòng hiện tại đã khớp chuẩn!`;
      setUnitReloadNotice(msg);
      setTimeout(() => {
        setUnitReloadNotice(null);
      }, 4500);
    } catch (err: any) {
      console.error('Lỗi nạp lại ĐVT:', err);
      alert('Lỗi khi nạp lại đơn vị tính: ' + (err.message || 'Không thể kết nối'));
    } finally {
      setReloadingUnits(false);
    }
  };

  /**
   * Tải lại ĐVT riêng cho 1 dòng cụ thể
   */
  const handleReloadRowUnit = async (index: number) => {
    const row = details[index];
    if (!row || !row.ProductName?.trim()) return;

    try {
      let freshProducts = productList;
      const res = await fetch('/api/products');
      if (res.ok) {
        const data = await res.json();
        if (data.products && data.products.length > 0) {
          freshProducts = data.products;
          setProductList(freshProducts);
          if (onProductsUpdated) onProductsUpdated(freshProducts);
        }
      }

      const trimmed = row.ProductName.trim().toLowerCase();
      const prod = freshProducts.find(
        (p) =>
          (row.ProductId && p.Id === row.ProductId) ||
          p.Name.trim().toLowerCase() === trimmed
      );

      if (prod) {
        const oldUnit = row.Unit;
        const next = [...details];
        next[index] = {
          ...next[index],
          ProductId: prod.Id,
          ProductCode: prod.Code || '',
          Unit: prod.Unit || 'kg',
        };
        setDetails(next);
        const msg = oldUnit !== prod.Unit
          ? `Đã đổi ĐVT dòng #${index + 1} (${prod.Name}): ${oldUnit} ${prod.Unit}`
          : `ĐVT dòng #${index + 1} (${prod.Name}) đã là "${prod.Unit}" chuẩn`;
        setUnitReloadNotice(msg);
        setTimeout(() => setUnitReloadNotice(null), 3500);
      } else {
        alert(`Không tìm thấy sản phẩm "${row.ProductName}" trong danh mục sản phẩm.`);
      }
    } catch (e: any) {
      console.error(e);
    }
  };

  const handleProductChange = (index: number, productName: string) => {
    const trimmed = productName.trim().toLowerCase();
    const prod = productList.find((p) => p.Name.toLowerCase() === trimmed);
    const next = [...details];

    next[index] = {
      ...next[index],
      ProductName: productName,
      ProductId: prod ? prod.Id : next[index].ProductId,
      ProductCode: prod ? prod.Code : next[index].ProductCode,
      Unit: prod?.Unit || (productName ? next[index].Unit : 'kg'),
      Price: prod ? (prod.CostPrice || 0) : next[index].Price,
      BatchInfo: prod ? next[index].BatchInfo : '',
    };
    // Cập nhật state đồng bộ ngay lập tức để bộ gõ tiếng Việt (Telex/VNI) không bị nuốt ký tự đầu hay nhảy chữ
    setDetails(next);

    // Nếu khớp tên sản phẩm và là hóa đơn xuất, lấy giá FIFO ngầm mà không chặn việc gõ phím
    if (type === 'out' && prod) {
      const amount = next[index].Amount || 1;
      fetchFifoPrice(prod.Name, amount, prod.CostPrice || 0).then((fifo) => {
        if (fifo && fifo.hasBatch) {
          setDetails((prev) => {
            const updated = [...prev];
            if (updated[index] && (updated[index].ProductId === prod.Id || updated[index].ProductName.toLowerCase() === trimmed)) {
              updated[index] = {
                ...updated[index],
                Price: fifo.price,
                BatchInfo: `Lô ${fifo.batchCode || ''} (tồn ${fifo.remainingQty || 0} ${fifo.unit || 'kg'}) • Giá: ${ceilMoney(Number(fifo.price || 0)).toLocaleString('vi-VN')} ₫`,
              };
            }
            return updated;
          });
        }
      });
    }
  };

  const handleProductBlur = (index: number) => {
    const row = details[index];
    if (!row || !row.ProductName?.trim() || type !== 'out') return;
    const trimmed = row.ProductName.trim().toLowerCase();
    const prod = productList.find((p) => p.Name.toLowerCase() === trimmed);
    if (prod) {
      fetchFifoPrice(prod.Name, row.Amount || 1, prod.CostPrice || 0).then((fifo) => {
        if (fifo && fifo.hasBatch) {
          setDetails((prev) => {
            const updated = [...prev];
            if (updated[index] && (updated[index].ProductId === prod.Id || updated[index].ProductName.toLowerCase() === trimmed)) {
              updated[index] = {
                ...updated[index],
                Price: fifo.price,
                BatchInfo: `Lô ${fifo.batchCode || ''} (tồn ${fifo.remainingQty || 0} ${fifo.unit || 'kg'}) • Giá: ${ceilMoney(Number(fifo.price || 0)).toLocaleString('vi-VN')} ₫`,
              };
            }
            return updated;
          });
        }
      });
    }
  };

  const handleRefreshFifoPrices = async () => {
    if (type !== 'out') return;
    setFetchingFifo(true);
    try {
      const updated = await Promise.all(
        details.map(async (d) => {
          if (!d.ProductName.trim()) return d;
          const prod = productList.find((p) => p.Name.toLowerCase() === d.ProductName.toLowerCase());
          const fifo = await fetchFifoPrice(d.ProductName, d.Amount || 1, prod?.CostPrice || 0);
          if (fifo && fifo.hasBatch) {
            return {
              ...d,
              Price: fifo.price,
              BatchInfo: `Lô ${fifo.batchCode || ''} (tồn ${fifo.remainingQty || 0} ${fifo.unit || 'kg'}) • Giá: ${ceilMoney(Number(fifo.price || 0)).toLocaleString('vi-VN')} ₫`,
            };
          }
          return {
            ...d,
            Price: d.Price > 0 ? d.Price : (prod?.CostPrice || 0),
          };
        })
      );
      setDetails(updated);
    } finally {
      setFetchingFifo(false);
    }
  };

  const handleDetailChange = (index: number, field: keyof InvoiceDetail, val: any) => {
    if (field === 'Unit') return; // Cố định đơn vị tính theo danh mục sản phẩm
    const next = [...details];
    next[index] = { ...next[index], [field]: val };
    setDetails(next);
  };

  const addRow = () => {
    setDetails([...details, { ProductName: '', Unit: 'kg', Amount: 1, Price: 0 }]);
  };

  const removeRow = (index: number) => {
    if (details.length <= 1) return;
    setDetails(details.filter((_, i) => i !== index));
  };

  const handleApplyRecipe = async () => {
    if (!selectedRecipeId || selectedRecipeId === 0) return;
    try {
      const res = await fetch(`/api/recipes/${selectedRecipeId}/ingredients`);
      const data = await res.json();
      if (data.ingredients && data.ingredients.length > 0) {
        const recipeObj = recipes.find((r) => r.Id === selectedRecipeId);
        const baseYield = recipeObj?.BaseYield || 1;
        const multiplier = recipeYield / baseYield;

        const newLines: InvoiceDetail[] = await Promise.all(
          data.ingredients.map(async (ing: RecipeIngredient) => {
            const prod = productList.find((p) => p.Name.toLowerCase() === ing.ProductName.toLowerCase());
            const amount = Number((ing.Amount * multiplier).toFixed(4));
            let price = prod?.CostPrice || ing.Price || 0;
            let batchInfo = '';

            if (type === 'out') {
              const fifo = await fetchFifoPrice(ing.ProductName, amount, price);
              if (fifo && fifo.hasBatch) {
                price = fifo.price;
                batchInfo = `Lô ${fifo.batchCode || ''} (tồn ${fifo.remainingQty || 0} ${fifo.unit || 'kg'}) • Giá: ${ceilMoney(Number(fifo.price || 0)).toLocaleString('vi-VN')} ₫`;
              }
            }

            return {
              ProductId: prod?.Id || null,
              ProductCode: prod?.Code || '',
              ProductName: ing.ProductName,
              Unit: prod?.Unit || ing.Unit || 'kg',
              Amount: amount,
              Price: price,
              BatchInfo: batchInfo,
            };
          })
        );

        setDetails(newLines);
        setNote(`Xuất nguyên liệu làm bánh theo công thức: ${recipeObj?.Name || ''} (${recipeYield} mẻ)`);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleValidateFifo = async () => {
    try {
      const res = await fetch('/api/invoices/validate-fifo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          excludeInvoiceId: editingInvoice?.Id || 0,
          invDate,
          type,
          details: details
            .filter((d) => d.ProductName && d.Amount > 0)
            .map((d) => {
              const prod = productList.find(
                (p) =>
                  (d.ProductId && p.Id === d.ProductId) ||
                  p.Name.toLowerCase() === d.ProductName.trim().toLowerCase()
              );
              return {
                ...d,
                Unit: prod?.Unit || d.Unit || 'kg',
              };
            }),
        }),
      });
      const data = await res.json();
      if (data.violations && data.violations.length > 0) {
        setViolations(data.violations);
        return false;
      } else {
        setViolations([]);
        return true;
      }
    } catch (err) {
      return true;
    }
  };

  const handleSave = async () => {
    const validDetails = details
      .filter((d) => d.ProductName.trim() && Number(d.Amount) > 0)
      .map((d) => {
        const prod = productList.find(
          (p) =>
            (d.ProductId && p.Id === d.ProductId) ||
            p.Name.toLowerCase() === d.ProductName.trim().toLowerCase()
        );
        return {
          ...d,
          ProductId: prod?.Id || d.ProductId || null,
          ProductCode: prod?.Code || d.ProductCode || '',
          Unit: prod?.Unit || d.Unit || 'kg',
        };
      });

    if (validDetails.length === 0) {
      alert('Vui lòng thêm ít nhất 1 dòng hàng hóa hợp lệ (tên và số lượng > 0).');
      return;
    }

    // Phiếu nhập phải gắn NCC trong danh mục, nếu không sẽ không vào Sổ công nợ NCC
    if (type === 'in' && !supplierId) {
      alert(
        partner.trim()
          ? `Nhà cung cấp "${partner.trim()}" chưa có trong danh mục. Chọn đúng tên trong danh sách gợi ý (hoặc thêm ở Danh mục Nhà cung cấp) để phiếu vào được Sổ công nợ.`
          : 'Vui lòng chọn nhà cung cấp cho phiếu nhập.'
      );
      return;
    }

    if (type === 'out') {
      const isValid = await handleValidateFifo();
      if (!isValid) {
        const ok = confirm(
          'Phát hiện cảnh báo âm kho nếu xuất số lượng này. Bạn có chắc chắn muốn lưu (chứng từ sẽ chờ phê duyệt)?'
        );
        if (!ok) return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        invoice: {
          Type: type,
          InvDate: invDate,
          Code: code,
          Partner: partner,
          SupplierId: supplierId,
          Note: note,
          ImageUrl: imageUrl,
        },
        details: validDetails,
        sourceModule: currentModule,
        currentUser: user?.FullName || user?.Username || 'system',
      };

      const userName = user?.FullName || user?.Username || 'system';
      const userRole = user?.Role || 'staff';

      const requestHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-user': safeHeaderValue(userName, 'system'),
        'x-user-role': safeHeaderValue(userRole, 'staff'),
        'x-can-approve': String(
          currentModule !== 'warehouse' &&
            ['admin', 'manager', 'ketoan', 'accountant'].includes(userRole.toLowerCase())
        ),
      };

      let res;
      if (isEdit && editingInvoice) {
        res = await fetch(`/api/invoices/${editingInvoice.Id}`, {
          method: 'PUT',
          headers: requestHeaders,
          body: JSON.stringify(payload),
        });
      } else {
        res = await fetch('/api/invoices', {
          method: 'POST',
          headers: requestHeaders,
          body: JSON.stringify(payload),
        });
      }

      if (!res.ok) {
        const data = await res.json();
        alert(data.error || 'Lỗi khi lưu chứng từ kho');
        return;
      }

      onSaved();
      onClose();
    } catch (err: any) {
      alert(err.message || 'Lỗi kết nối máy chủ');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  const needApproval = currentModule === 'warehouse' || !['admin', 'manager', 'ketoan', 'accountant'].includes((user?.Role || '').toLowerCase());
  const supplierMissing = type === 'in' && partner.trim() !== '' && !supplierId;

  return (
    <Modal
      title={`${isEdit ? 'Sửa' : 'Lập'} phiếu ${type === 'in' ? 'nhập' : 'xuất'} kho`}
      subtitle={needApproval ? 'Lưu xong phiếu chờ kế toán duyệt, duyệt rồi mới vào sổ kho' : `Mẫu ${type === 'in' ? '01' : '02'}-VT`}
      onClose={onClose}
      width="max-w-5xl"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <p className="text-xl font-extrabold tabular-nums leading-tight">{fmtMoney(totalAmount)} ₫</p>
            <p className="text-xs text-slate-600">{toVietnameseWords(totalAmount)}</p>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button type="button" onClick={onClose} className={btnSecondary}>
              Huỷ
            </button>
            <button type="button" disabled={saving} onClick={handleSave} className={btnPrimary}>
              {saving ? 'Đang lưu...' : 'Lưu phiếu'}
            </button>
          </div>
        </div>
      }
    >
      <div className="p-4 md:p-5 space-y-5 text-[13px]">
        {violations.length > 0 && (
          <div role="alert" className="rounded-xl bg-[#fbd9d6] text-[#8c1d16] px-4 py-3">
            <p className="font-bold">Kho không đủ hàng tại ngày xuất</p>
            <ul className="mt-1 space-y-0.5 list-disc pl-5">
              {violations.map((v, i) => (
                <li key={i}>{v}</li>
              ))}
            </ul>
          </div>
        )}

        {type === 'in' && !isEdit && aiRead && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <label className={`${btnSecondary} cursor-pointer focus-within:ring-2 focus-within:ring-[#c8773a]/40 ${aiReading ? 'opacity-50 pointer-events-none' : ''}`}>
                <Icon name="camera" /> {aiReading ? 'Đang đọc ảnh...' : 'Điền từ ảnh hoá đơn'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleAiReadInvoice(f);
                  }}
                />
              </label>
              <span className="text-slate-600">AI đọc nhà cung cấp, ngày và các dòng hàng. Kiểm tra lại trước khi lưu.</span>
            </div>
            {aiReview && (aiReview.notes.length > 0 || aiReview.lines.length > 0) && (
              <ul className="rounded-xl bg-[#ffe7c7] text-[#6b3a10] py-3 pr-4 pl-8 space-y-1.5 list-disc">
                {aiReview.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
                {aiReview.lines.map((l) => (
                  <li key={l.index}>
                    Dòng {l.index + 1} &quot;{l.rawName}&quot;: {l.warning}
                    {l.candidates.length > 0 && (
                      <span>
                        . Chọn:
                        {l.candidates.map((c) => (
                          <button key={c.id} type="button" onClick={() => pickAiCandidate(l.index, c.id)} className="ml-2 underline font-semibold">
                            {c.name} ({c.unit})
                          </button>
                        ))}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-3">
          <div className="col-span-2">
            <label className={labelCls} htmlFor="inv-partner">
              {type === 'in' ? 'Nhà cung cấp *' : 'Người nhận / bộ phận'}
            </label>
            <input
              id="inv-partner"
              list="invoice-suppliers-datalist"
              type="text"
              value={partner}
              onChange={(e) => setPartner(e.target.value)}
              placeholder={type === 'in' ? 'Gõ để chọn trong danh mục' : 'VD: Bếp bánh'}
              aria-invalid={supplierMissing}
              className={`${fieldCls} ${supplierMissing ? '!border-[#c2362b]' : ''}`}
            />
            <datalist id="invoice-suppliers-datalist">
              {suppliers.map((s) => (
                <option key={s.Id} value={s.Name}>
                  {s.Phone ? `SĐT: ${s.Phone}` : ''}
                </option>
              ))}
            </datalist>
            {supplierMissing && <p className="mt-1 text-xs text-[#8c1d16]">Chưa có trong danh mục Nhà cung cấp. Chọn đúng tên gợi ý, nếu không phiếu không vào được Sổ công nợ.</p>}
            {type === 'in' && currentDebt !== null && (
              <p className="mt-1 text-xs text-slate-600">
                {currentDebt > 0 ? 'Đang nợ' : currentDebt < 0 ? 'Đã trả dư' : 'Không còn nợ'}
                {currentDebt !== 0 && <b className={`ml-1 tabular-nums ${currentDebt > 0 ? 'text-[#8c1d16]' : 'text-[#1f5e3a]'}`}>{fmtMoney(Math.abs(currentDebt))} ₫</b>}
              </p>
            )}
          </div>
          <div>
            <label className={labelCls}>Ngày hạch toán</label>
            <DateInput value={invDate} onChange={(e) => setInvDate(e.target.value)} className={fieldCls} />
          </div>
          <div>
            <label className={labelCls} htmlFor="inv-code">Số phiếu</label>
            <input id="inv-code" type="text" value={code} onChange={(e) => setCode(e.target.value)} className={`${fieldCls} tabular-nums`} />
          </div>
          <div className="col-span-2">
            <label className={labelCls} htmlFor="inv-note">Diễn giải</label>
            <input id="inv-note" type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Lý do nhập, xuất" className={fieldCls} />
          </div>
          <div>
            <label className={labelCls} htmlFor="inv-image">Link ảnh chứng từ</label>
            <input id="inv-image" type="text" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://..." className={fieldCls} />
          </div>
          <div>
            <label className={labelCls} htmlFor="inv-type">Loại phiếu</label>
            <select id="inv-type" disabled={isEdit} value={type} onChange={(e) => setType(e.target.value as 'in' | 'out')} className={fieldCls}>
              <option value="in">Nhập kho</option>
              <option value="out">Xuất kho</option>
            </select>
          </div>
        </div>

        {type === 'out' && recipes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#f4efe8] px-4 py-3">
            <span className="font-semibold">Lấy theo công thức</span>
            <select value={selectedRecipeId} onChange={(e) => setSelectedRecipeId(Number(e.target.value))} className={`${inputCls} max-w-[16rem]`} aria-label="Công thức bánh">
              <option value={0}>Chọn bánh</option>
              {recipes.map((r) => (
                <option key={r.Id} value={r.Id}>
                  {r.Name}
                </option>
              ))}
            </select>
            <DecimalInput min={0.1} step={0.5} value={recipeYield} onChange={(val) => setRecipeYield(val || 1)} className={`${inputCls} w-20 text-right`} />
            <span>mẻ</span>
            <button type="button" onClick={handleApplyRecipe} className={btnSecondary}>
              Điền nguyên liệu
            </button>
          </div>
        )}

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h3 className="font-bold">
              Hàng hoá
              {unitReloadNotice && <span className="ml-3 font-normal text-[#1f5e3a]">{unitReloadNotice}</span>}
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              {type === 'out' && (
                <button type="button" disabled={fetchingFifo} onClick={handleRefreshFifoPrices} className={btnSecondary} title="Lấy đơn giá của lô cũ nhất còn hàng cho mọi dòng">
                  {fetchingFifo ? 'Đang lấy giá...' : 'Lấy giá theo lô'}
                </button>
              )}
              <button type="button" disabled={reloadingUnits} onClick={handleReloadUnits} className={btnSecondary} title="Lấy lại đơn vị tính mới nhất từ danh mục cho mọi dòng">
                {reloadingUnits ? 'Đang nạp...' : 'Nạp lại đơn vị tính'}
              </button>
            </div>
          </div>

          <div className="md:overflow-x-auto">
            <table className={`block md:table w-full text-left ${type === 'in' ? 'md:min-w-[46rem]' : 'md:min-w-[40rem]'}`}>
              <thead className="hidden md:table-header-group text-xs text-[#5b4a3b]">
                <tr>
                  <th className="pb-1 pr-2 font-semibold">Tên hàng</th>
                  <th className="pb-1 pr-2 w-20 font-semibold" title="Theo danh mục kho">ĐVT</th>
                  <th className="pb-1 pr-2 w-28 text-right font-semibold">Số lượng</th>
                  <th className="pb-1 pr-2 w-32 text-right font-semibold">Đơn giá (₫)</th>
                  <th className="pb-1 pr-2 w-32 text-right font-semibold">Thành tiền</th>
                  {type === 'in' && <th className="pb-1 pr-2 w-36 font-semibold">Hạn dùng</th>}
                  <th className="w-9" />
                </tr>
              </thead>
              <tbody className="block md:table-row-group">
                {details.map((d, index) => (
                  <tr key={index} className="grid grid-cols-6 gap-x-2 md:table-row align-top py-3 border-t border-[#e6dccf] md:border-0">
                    <td className="col-span-5 md:py-1 md:pr-2">
                      <input
                        type="text"
                        list="productList"
                        autoComplete="off"
                        value={d.ProductName}
                        onChange={(e) => handleProductChange(index, e.target.value)}
                        onBlur={() => handleProductBlur(index)}
                        placeholder="Gõ hoặc chọn tên hàng"
                        aria-label={`Tên hàng dòng ${index + 1}`}
                        className={fieldCls}
                      />
                      {type === 'out' && d.BatchInfo && <p className="mt-0.5 text-xs text-slate-600">{d.BatchInfo}</p>}
                    </td>
                    <td className="order-2 md:order-none col-span-2 pt-5 md:py-1 md:pr-2">
                      <span className="h-9 flex items-center gap-0.5 font-semibold">
                        <span className="truncate" title={d.Unit || undefined}>{d.Unit}</span>
                        {d.ProductName && (
                          <button type="button" disabled={reloadingUnits} onClick={() => handleReloadRowUnit(index)} className={rowIconBtn} title="Nạp lại đơn vị tính dòng này" aria-label="Nạp lại đơn vị tính dòng này">
                            <Icon name="refresh" size={12} />
                          </button>
                        )}
                      </span>
                    </td>
                    <td className="order-2 md:order-none col-span-2 md:py-1 md:pr-2">
                      <span className="md:hidden block pt-2 text-xs text-[#5b4a3b]">Số lượng</span>
                      <DecimalInput min={0} value={d.Amount} onChange={(val) => handleDetailChange(index, 'Amount', val)} className={`${fieldCls} text-right font-semibold`} placeholder="0" />
                    </td>
                    <td className="order-2 md:order-none col-span-2 md:py-1 md:pr-2">
                      <span className="md:hidden block pt-2 text-xs text-[#5b4a3b]">Đơn giá (₫)</span>
                      <DecimalInput min={0} value={d.Price} onChange={(val) => handleDetailChange(index, 'Price', val)} className={`${fieldCls} text-right`} placeholder="0" />
                    </td>
                    <td className="order-4 md:order-none col-span-3 col-end-7 md:py-1 md:pr-2">
                      <span className="md:hidden block pt-2 text-right text-xs text-[#5b4a3b]">Thành tiền</span>
                      <span className="h-9 flex items-center justify-end tabular-nums font-semibold">{fmtMoney(Number(d.Amount || 0) * Number(d.Price || 0))}</span>
                    </td>
                    {type === 'in' && (
                      <td className="order-3 md:order-none col-span-3 md:py-1 md:pr-2">
                      <span className="md:hidden block pt-2 text-xs text-[#5b4a3b]">Hạn dùng</span>
                        <DateInput value={d.ExpDate || ''} onChange={(e) => handleDetailChange(index, 'ExpDate', e.target.value || null)} className={fieldCls} />
                      </td>
                    )}
                    <td className="order-1 md:order-none col-span-1 py-1.5 text-right">
                      <button type="button" onClick={() => removeRow(index)} title="Bỏ dòng này" aria-label="Bỏ dòng này" className={rowIconBtnDanger}>
                        <Icon name="x" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" onClick={addRow} className={`${btnSecondary} mt-2`}>
            <Icon name="plus" /> Thêm dòng
          </button>
          <datalist id="productList">
            {productList.map((p) => (
              <option key={p.Id} value={p.Name}>
                {p.Code ? `[${p.Code}] ` : ''}
                {p.Name} (ĐVT: {p.Unit || 'kg'} | Tồn: {p.StockQty} {p.Unit || 'kg'})
              </option>
            ))}
          </datalist>
        </div>
      </div>
    </Modal>
  );
}
