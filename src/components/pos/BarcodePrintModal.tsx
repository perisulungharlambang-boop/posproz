/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Modal cetak barcode & label massal dengan multi-select produk,
 * pengaturan ukuran label standar, preview grid, dan cetak 1x klik.
 * 
 * 🔴 PERBAIKAN:
 * - Harga promo otomatis terbaca dari `pricePromo` produk yang sudah tersimpan.
 * - Mode promo tersedia untuk SEMUA preset (barcode & label rak).
 * - UI dirombak: tab jenis label, preview lebih baik, dukungan berbagai printer.
 */

import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Printer, CheckSquare, Square, Settings2, ChevronDown, ChevronUp, Package, Search, Barcode, Tag, Sparkles, Store, AlertCircle } from 'lucide-react';
import { cn, formatCurrency } from '@/lib/utils';
import { barcodeService } from '@/services/hardware/BarcodeService';
import { useSettingsStore, LABEL_PRESETS, LabelPreset } from '@/store/useSettingsStore';
import { Product } from '@/interfaces';

const escapeHtml = (value: unknown): string => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#039;');
import { indexdbBarang } from '@/lib/indexdbBarang';

interface Props {
  products: Product[];
  onClose: () => void;
}

const isValidPromoPrice = (price: number | undefined, retailPrice: number): price is number =>
  Number.isFinite(price) && price! > 0 && price! < retailPrice;

const clampNumber = (value: number, min: number, max: number, fallback: number): number =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;

// 🔴 Helper: ambil harga efektif — prioritas: custom promo > pricePromo tersimpan > priceRetail
const getProductDisplayPrice = (p: Product, usePromo: boolean, promoPrices: Record<string, number>): number => {
  if (usePromo) {
    // 1. Harga promo yang diinput manual di modal
    if (isValidPromoPrice(promoPrices[p.id], p.priceRetail)) {
      return promoPrices[p.id];
    }
    // 2. Harga promo yang sudah tersimpan di database
    if (isValidPromoPrice(p.pricePromo, p.priceRetail)) {
      return p.pricePromo;
    }
  }
  return p.priceRetail;
};

export default function BarcodePrintModal({ products, onClose }: Props) {
  const { label: labelSettings, printer, updateLabelSettings, updatePrinterSettings } = useSettingsStore();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [isPrinting, setIsPrinting] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [copies, setCopies] = useState(1);
  const [showPreview, setShowPreview] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');

  // 🔴 State untuk harga promo — otomatis terbaca dari pricePromo produk
  const [usePromo, setUsePromo] = useState(false);
  const [promoPrices, setPromoPrices] = useState<Record<string, number>>({});
  const [promoLabel, setPromoLabel] = useState('PROMO');
  const [promoValidUntil, setPromoValidUntil] = useState('');
  const [isSavingPromo, setIsSavingPromo] = useState(false);
  const [promoSaved, setPromoSaved] = useState(false);

  // 🔴 Tab jenis label: 'barcode' | 'shelf'
  const [labelType, setLabelType] = useState<'barcode' | 'shelf'>(() => {
    const storedPreset = LABEL_PRESETS.find(p => p.id === labelSettings.activePreset);
    return storedPreset?.id.startsWith('shelf-') ? 'shelf' : 'barcode';
  });

  // 🔴 Pilih preset pertama untuk tipe label yang aktif
  const getPresetForType = (type: 'barcode' | 'shelf'): LabelPreset => {
    const current = LABEL_PRESETS.find(p => p.id === labelSettings.activePreset);
    if (current && current.id.startsWith('shelf-') === (type === 'shelf')) {
      return current;
    }
    // Jika preset aktif tidak cocok tipe, pilih preset default untuk tipe tersebut
    if (type === 'shelf') {
      return LABEL_PRESETS.find(p => p.id === 'shelf-100x50') || LABEL_PRESETS[0];
    }
    return LABEL_PRESETS.find(p => p.id === '58x30') || LABEL_PRESETS[0];
  };

  const activePreset = getPresetForType(labelType);
  const isShelfLabel = labelType === 'shelf';
  const isRoll = labelSettings.printMode === 'roll';
  const isA4 = !isRoll && activePreset.paperType === 'a4';
  const paperWidthMm = printer.paperWidthMm === 80 ? 80 : 58;
  const marginMm = clampNumber(labelSettings.marginMm, 0, 20, 3);
  const gapMm = isA4 ? marginMm : clampNumber(labelSettings.gapMm, 0, 5, 2);
  const columns = Math.max(1, Math.floor(activePreset.columns));
  const finalPageWidthMm = isRoll
    ? paperWidthMm
    : isA4
      ? 210
      : activePreset.widthMm * columns + gapMm * (columns - 1);
  const previewLabelCount = selectedIds.size * clampNumber(copies, 1, 99, 1);
  const previewLabelWidthMm = isRoll ? paperWidthMm : activePreset.widthMm;

  // 🔴 Auto-fill promoPrices dari pricePromo yang sudah tersimpan
  useEffect(() => {
    const initial: Record<string, number> = {};
    products.forEach(p => {
      if (isValidPromoPrice(p.pricePromo, p.priceRetail)) {
        initial[p.id] = p.pricePromo;
      }
    });
    setPromoPrices(initial);
  }, [products]);

  // Filter produk berdasarkan pencarian
  const filteredProducts = useMemo(() => {
    if (!search.trim()) return products;
    const q = search.toLowerCase().trim();
    return products.filter(p => 
      p.name?.toLowerCase().includes(q) || 
      p.sku?.toLowerCase().includes(q) ||
      p.category?.toLowerCase().includes(q) ||
      ('barcode' in p && typeof p.barcode === 'string' && p.barcode.toLowerCase().includes(q))
    );
  }, [products, search]);

  const allFilteredSelected = filteredProducts.length > 0 &&
    filteredProducts.every(product => selectedIds.has(product.id));

  // Select / Deselect semua
  const toggleSelectAll = () => {
    setSelectedIds(previous => {
      const next = new Set(previous);
      if (allFilteredSelected) filteredProducts.forEach(product => next.delete(product.id));
      else filteredProducts.forEach(product => next.add(product.id));
      return next;
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedProducts = products.filter(p => selectedIds.has(p.id));

  // Mengatur harga promo untuk produk tertentu
  const setPromoPrice = (productId: string, price: number) => {
    setPromoPrices(prev => ({ ...prev, [productId]: Number.isFinite(price) ? price : 0 }));
  };

  const getEffectivePrice = (p: Product): number => {
    return getProductDisplayPrice(p, usePromo, promoPrices);
  };

  const getOriginalPrice = (p: Product): number => {
    return p.priceRetail;
  };

  // Generate preview HTML
  const generatePreview = async () => {
    if (selectedProducts.length === 0) return;
    setIsPrinting(true);
    try {
      const html = await generatePrintHtml(false, true);
      setPreviewHtml(html);
      setShowPreview(true);
    } catch (e) {
      console.error('Preview error:', e);
      alert('Gagal generate preview. Silakan coba lagi.');
    } finally {
      setIsPrinting(false);
    }
  };

  // Generate print HTML dan langsung cetak
  const handlePrint = async (htmlOverride?: string) => {
    if (selectedProducts.length === 0) return;
    setIsPrinting(true);
    try {
      const html = htmlOverride ?? await generatePrintHtml();
      const popup = window.open('', '_blank', 'width=500,height=600,menubar=no,toolbar=no,location=no,status=no,scrollbars=yes,resizable=yes');
      if (!popup) {
        const iframe = document.createElement('iframe');
        iframe.style.position = 'absolute';
        iframe.style.width = `${finalPageWidthMm}mm`;
        iframe.style.height = '1px';
        iframe.style.border = 'none';
        iframe.style.left = '-10000px';
        iframe.style.top = '0';
        document.body.appendChild(iframe);
        const doc = iframe.contentWindow?.document || iframe.contentDocument;
        if (doc) {
          doc.open();
          doc.write(html);
          doc.close();
          if (htmlOverride) {
            setTimeout(() => iframe.contentWindow?.print(), 100);
          }
          setTimeout(() => { if (document.body.contains(iframe)) document.body.removeChild(iframe); }, 60000);
        } else {
          document.body.removeChild(iframe);
          throw new Error('Dokumen iframe cetak tidak tersedia');
        }
        return;
      }
      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      if (htmlOverride) {
        setTimeout(() => {
          popup.focus();
          popup.print();
        }, 100);
      }
    } catch (e) {
      console.error('Print error:', e);
      alert('Gagal mencetak. Periksa izin popup browser.');
    } finally {
      setIsPrinting(false);
    }
  };

  // Generate HTML cetak lengkap dengan layout label
  const generatePrintHtml = async (includeAutoPrint = true, previewOnly = false): Promise<string> => {
    const preset = activePreset;
    const copiesToPrint = clampNumber(copies, 1, 99, 1);
    const renderPreset = isRoll ? { ...preset, widthMm: paperWidthMm } : preset;
    const items: Array<{ 
      code: string; 
      productName: string; 
      price: number; 
      originalPrice?: number;
      promoLabel?: string;
      promoValidUntil?: string;
    }> = [];
    
    for (const p of selectedProducts) {
      const code = p.sku?.trim() || barcodeService.generateCode(p.name);
      for (let c = 0; c < copiesToPrint; c++) {
        items.push({ 
          code, 
          productName: p.name, 
          price: getEffectivePrice(p),
          originalPrice: usePromo ? getOriginalPrice(p) : undefined,
          promoLabel: usePromo ? promoLabel : undefined,
          promoValidUntil: usePromo ? promoValidUntil : undefined,
        });
      }
    }
    if (previewOnly) items.splice(1);

    const JsBarcode = preset.showBarcode ? (await import('jsbarcode')).default : undefined;
    const labelsHtml: string[] = [];
    for (const item of items) {
      const labelHtml = generateSingleLabel(item, renderPreset, JsBarcode, printer.barcodeRenderMode);
      labelsHtml.push(labelHtml);
    }

    const cols = columns;
    const labelWidthMm = isRoll ? paperWidthMm : preset.widthMm;
    const rowWidthMm = labelWidthMm * cols + gapMm * (cols - 1);
    let pageContent: string;

    if (isA4) {
      const labelsPerPage = cols * 8;
      const pages: string[] = [];
      for (let i = 0; i < labelsHtml.length; i += labelsPerPage) {
        pages.push(`<section class="a4-page"><div class="label-grid">${labelsHtml.slice(i, i + labelsPerPage).join('')}</div></section>`);
      }
      pageContent = pages.join('');
    } else if (isRoll) {
      pageContent = `<div class="roll">${labelsHtml.join('')}</div>`;
    } else {
      const rows: string[] = [];
      for (let i = 0; i < labelsHtml.length; i += cols) {
        rows.push(`<div class="label-row">${labelsHtml.slice(i, i + cols).join('')}</div>`);
      }
      pageContent = rows.join('');
    }

    const pageRule = isA4
      ? `size:A4 portrait;margin:${marginMm}mm;`
      : isRoll
        ? `size:${paperWidthMm}mm auto;margin:0;`
        : `size:${rowWidthMm}mm ${preset.heightMm}mm;margin:0;`;
    const layoutCss = isA4
      ? `.a4-page{width:100%;min-height:${297 - marginMm * 2}mm;page-break-after:always;}.a4-page:last-child{page-break-after:avoid;}.label-grid{display:grid;grid-template-columns:repeat(${cols},${preset.widthMm}mm);grid-auto-rows:${preset.heightMm}mm;gap:${marginMm}mm;align-content:start;}`
      : isRoll
        ? `.roll{width:${paperWidthMm}mm;}.label{width:${paperWidthMm}mm;height:${preset.heightMm + gapMm}mm;border-bottom:0.3mm dashed #64748b;page-break-inside:avoid;}.label:last-child{border-bottom:0;}`
        : `.label-row{display:grid;grid-template-columns:repeat(${cols},${preset.widthMm}mm);gap:${gapMm}mm;width:${rowWidthMm}mm;height:${preset.heightMm}mm;page-break-after:always;}.label-row:last-child{page-break-after:avoid;}`;
    const printRollCss = isRoll
      ? `@media print{html,body{display:block!important;width:${paperWidthMm}mm!important;min-width:${paperWidthMm}mm!important;max-width:${paperWidthMm}mm!important;height:auto!important;min-height:0!important;margin:0!important;padding:0!important;transform:none!important;zoom:1!important;}body *{transform:none!important;zoom:1!important;}.roll,.roll>.label{display:block!important;width:${paperWidthMm}mm!important;min-width:${paperWidthMm}mm!important;max-width:${paperWidthMm}mm!important;margin:0!important;}.roll>.label{height:${preset.heightMm + gapMm}mm!important;box-sizing:border-box!important;page-break-inside:avoid;}.roll .label-content,.roll .barcode-frame{width:${paperWidthMm - 3}mm!important;max-width:${paperWidthMm - 3}mm!important;}.roll svg,.roll img{max-width:${paperWidthMm - 3}mm!important;}}`
      : '';
    const previewCss = previewOnly
      ? `html,body{width:100%;height:100%;min-height:0;margin:0;padding:0;overflow:hidden;box-sizing:border-box;}body{height:100%;}.roll,.label-row,.a4-page,.label-grid{display:block;width:100%;height:100%;min-height:0;max-height:100%;page-break-after:auto;overflow:hidden;}.label{display:flex;width:100%;height:100%;min-width:0;max-width:100%;box-sizing:border-box;overflow:hidden;}.label-content{display:flex;width:100%;height:100%;min-width:0;max-width:100%;box-sizing:border-box;overflow:hidden;}.label-content svg,.label-content img{display:block;width:100%;max-width:100%;height:auto!important;max-height:100%;object-fit:contain;}`
      : `html,body{width:100%;min-height:0;}.roll{width:100%;}.label{width:100%;height:auto;aspect-ratio:${labelWidthMm}/${isRoll ? preset.heightMm + gapMm : preset.heightMm};}.label-row{width:100%;height:auto;grid-template-columns:repeat(${cols},minmax(0,1fr));}.a4-page{width:100%;min-height:0;page-break-after:auto;}.label-grid{grid-template-columns:repeat(${cols},minmax(0,1fr));grid-auto-rows:auto;}`;
    const autoPrintScript = includeAutoPrint
      ? `<script>(function(){window.onload=function(){setTimeout(function(){window.focus();window.print();},100);};var mq=window.matchMedia('print');mq.addEventListener('change',function(event){if(!event.matches){setTimeout(function(){window.close();},100);}});})();<\/script>`
      : '';

    return `<!DOCTYPE html><html><head><title>Cetak Label Barcode</title><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box;}
@page{${pageRule}}
html,body{margin:0;padding:0;background:#fff;${isA4 ? 'width:100%;min-height:100%;' : `width:${isRoll ? paperWidthMm : rowWidthMm}mm;`}}
body{font-family:Arial,Helvetica,sans-serif;}
.label{width:${labelWidthMm}mm;height:${preset.heightMm}mm;overflow:hidden;padding:1mm 1.5mm;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;page-break-inside:avoid;}
.label-content{width:100%;height:100%;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;}
${layoutCss}
svg{width:100%!important;max-width:100%;shape-rendering:crispEdges;}
.barcode-image{display:block;width:100%;height:auto;object-fit:contain;image-rendering:pixelated;}
.barcode-frame{width:100%;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden;}
.label-price{font-weight:900;color:#059669;margin-top:0.5mm;}
.label-price-original{font-weight:700;color:#94a3b8;text-decoration:line-through;font-size:80%;margin-top:0.3mm;}
.label-promo-badge{background:#ef4444;color:white;font-family:Arial,Helvetica,sans-serif;font-weight:900;padding:0.5mm 1.5mm;border-radius:0.5mm;font-size:60%;display:inline-block;}
.label-name{font-weight:700;color:#1e293b;word-break:break-word;line-height:1.2;text-transform:uppercase;margin-top:0.5mm;}
.label-valid{font-size:50%;color:#94a3b8;margin-top:0.3mm;}
.shelf-label{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:minmax(0,1fr) auto;align-items:stretch;gap:1mm 2mm;text-align:left;font-family:Arial,Helvetica,sans-serif;}
.shelf-name{grid-column:1;grid-row:1;align-self:start;font-size:${preset.nameFontSize || 22}px;font-weight:900;line-height:1.05;overflow:hidden;overflow-wrap:anywhere;text-align:left;}
.shelf-promo{grid-column:2;grid-row:1;align-self:start;white-space:nowrap;font-size:10px;}
.shelf-sku{grid-column:1;grid-row:2;align-self:end;font-family:monospace;font-size:10px;color:#475569;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
.shelf-price{grid-column:2;grid-row:2;align-self:end;text-align:right;font-size:${preset.priceFontSize || 28}px;font-weight:900;line-height:1;color:#0f172a;white-space:nowrap;}
@media screen{
  ${previewCss}
}
@media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact;}}
${printRollCss}
</style></head><body>${pageContent}${autoPrintScript}</body></html>`;
  };

  // Generate single label HTML (barcode + nama + harga + promo)
  const generateSingleLabel = (item: {
    code: string; 
    productName: string; 
    price: number;
    originalPrice?: number;
    promoLabel?: string;
    promoValidUntil?: string;
  }, preset: LabelPreset, JsBarcode: typeof import('jsbarcode') | undefined, renderMode: 'svg' | 'png'): string => {
    const parts: string[] = [];

    if (!preset.showBarcode) {
      const promoIsValid = isValidPromoPrice(item.price, item.originalPrice ?? 0);
      const promoBadge = item.promoLabel && promoIsValid
        ? `<div class="shelf-promo label-promo-badge">${escapeHtml(item.promoLabel)}</div>`
        : '';
      const shelfPrice = item.price > 0
        ? `<div class="shelf-price">${item.originalPrice && promoIsValid ? `<small class="label-price-original">Rp ${item.originalPrice.toLocaleString('id-ID')}</small><br>` : ''}Rp ${item.price.toLocaleString('id-ID')}</div>`
        : '';
      return `<div class="label"><div class="label-content shelf-label">${preset.showName ? `<div class="shelf-name">${escapeHtml(item.productName.toUpperCase())}</div>` : ''}${promoBadge}<div class="shelf-sku">${escapeHtml(item.code)}</div>${preset.showPrice ? shelfPrice : ''}</div></div>`;
    }

    // Badge promo jika ada
    if (item.promoLabel && item.originalPrice && isValidPromoPrice(item.price, item.originalPrice)) {
      parts.push(`<div class="label-promo-badge">${escapeHtml(item.promoLabel)}</div>`);
    }

    if (preset.showBarcode) {
      if (!JsBarcode) throw new Error('jsbarcode belum dimuat');
      const reservedMm = 4 +
        (preset.showName ? Math.max(4, (preset.nameFontSize || 8) * 0.4) : 0) +
        (preset.showPrice ? Math.max(4, (preset.priceFontSize || 9) * 0.4) : 0) +
        (item.promoLabel && item.originalPrice && item.originalPrice > item.price ? 5 : 0) +
        (item.promoValidUntil ? 3 : 0);
      const remainingHeightMm = Math.max(4, preset.heightMm - reservedMm);
      const barHeight = Math.max(10, Math.min(remainingHeightMm, preset.heightMm * 0.55) * 3.78);
      const barWidth = Math.max(0.4, preset.widthMm / 80);
      const barcodeOptions = {
          format: 'CODE128',
          width: barWidth,
          height: barHeight,
          displayValue: true,
          fontSize: Math.max(6, (preset.nameFontSize || 8) - 2),
          font: 'Arial',
          textMargin: 0.5,
          margin: 1,
          background: '#FFFFFF',
          lineColor: '#000000'
        };
      if (renderMode === 'png') {
        const canvas = document.createElement('canvas');
        JsBarcode(canvas, item.code, barcodeOptions);
        parts.push(`<div class="barcode-frame"><img class="barcode-image" src="${canvas.toDataURL('image/png')}" alt="Barcode ${escapeHtml(item.code)}"></div>`);
      } else {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        JsBarcode(svg, item.code, barcodeOptions);
        const svgElement = svg as SVGSVGElement;
        const rawViewBox = svgElement.getAttribute('viewBox');
        const viewBoxValues = rawViewBox?.trim().split(/\s+/).map(Number);
        const hasValidViewBox = viewBoxValues?.length === 4 &&
          viewBoxValues.every(Number.isFinite) && viewBoxValues[2] > 0 && viewBoxValues[3] > 0;
        const validViewBox = hasValidViewBox && rawViewBox
          ? rawViewBox
          : `0 0 ${Number(svgElement.getAttribute('width')) || preset.widthMm * 3.78} ${Number(svgElement.getAttribute('height')) || barHeight}`;
        svgElement.setAttribute('viewBox', validViewBox);
        svgElement.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        svgElement.setAttribute('shape-rendering', 'crispEdges');
        svgElement.setAttribute('style', `width:100%;height:${barHeight}px;`);
        svgElement.removeAttribute('width');
        svgElement.removeAttribute('height');
        parts.push(`<div class="barcode-frame" style="height:${barHeight}px;">${svgElement.outerHTML}</div>`);
      }
    }

    if (preset.showName && item.productName) {
      parts.push(`<div class="label-name" style="font-size:${preset.nameFontSize || 7}px;">${escapeHtml(String(item.productName).toUpperCase())}</div>`);
    }

    if (preset.showPrice && item.price > 0) {
      // Jika ada promo, tampilkan harga asli yang dicoret + harga promo
      if (item.originalPrice && isValidPromoPrice(item.price, item.originalPrice)) {
        parts.push(`<div class="label-price-original" style="font-size:${(preset.priceFontSize || 9) * 0.8}px;">Rp ${item.originalPrice.toLocaleString('id-ID')}</div>`);
        parts.push(`<div class="label-price" style="font-size:${preset.priceFontSize || 9}px;color:#ef4444;">Rp ${item.price.toLocaleString('id-ID')}</div>`);
      } else {
        parts.push(`<div class="label-price" style="font-size:${preset.priceFontSize || 9}px;">Rp ${item.price.toLocaleString('id-ID')}</div>`);
      }
    }

    // Tampilkan masa berlaku promo
    if (item.promoValidUntil) {
      parts.push(`<div class="label-valid">Berlaku s/d ${escapeHtml(item.promoValidUntil)}</div>`);
    }

    return `<div class="label"><div class="label-content">${parts.join('')}</div></div>`;
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-3 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200">
      <motion.div 
        initial={{ opacity: 0, scale: 0.92, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.92, y: 20 }}
        className="bg-white w-full max-w-2xl rounded-[32px] shadow-2xl flex flex-col max-h-[92vh] text-[#0f172a]"
      >
        {/* Header */}
        <div className="p-6 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 bg-blue-500 rounded-2xl flex items-center justify-center text-white shadow-md">
              <Printer size={22} strokeWidth={2.5} />
            </div>
            <div>
              <h3 className="text-xl font-black text-[#0f172a] tracking-tight">Cetak Label</h3>
              <p className="text-[10px] font-bold text-[#475569] uppercase tracking-widest mt-0.5">
                {products.length} produk tersedia · {selectedProducts.length} terpilih
              </p>
            </div>
          </div>
          <button onClick={onClose} className="w-10 h-10 bg-slate-50 rounded-2xl flex items-center justify-center text-slate-400 hover:text-slate-900 transition-all hover:bg-slate-100">
            <X size={18} />
          </button>
        </div>

        {/* 🔴 TAB JENIS LABEL */}
        <div className="px-6 pt-4 shrink-0">
          <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1.5 rounded-2xl">
            <button
              onClick={() => { setLabelType('barcode'); updateLabelSettings({ activePreset: '58x30' }); }}
              className={cn(
                "py-2.5 rounded-xl flex items-center justify-center gap-2 font-black text-xs transition-all uppercase tracking-wider",
                labelType === 'barcode' ? "bg-white text-blue-600 shadow-sm" : "text-slate-500 hover:text-slate-700"
              )}
            >
              <Barcode size={14} /> Label Barcode
            </button>
            <button
              onClick={() => { setLabelType('shelf'); updateLabelSettings({ activePreset: 'shelf-100x50' }); }}
              className={cn(
                "py-2.5 rounded-xl flex items-center justify-center gap-2 font-black text-xs transition-all uppercase tracking-wider",
                labelType === 'shelf' ? "bg-white text-orange-600 shadow-sm" : "text-slate-500 hover:text-slate-700"
              )}
            >
              <Store size={14} /> Label Rak
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Pengaturan Cetak */}
          <div className="bg-slate-50/80 rounded-2xl p-4 space-y-4">
            <button
              onClick={() => setShowSettings(!showSettings)}
              className="flex items-center justify-between w-full text-left"
            >
              <div className="flex items-center gap-2">
                <Settings2 size={16} className="text-slate-400" />
                <span className="text-xs font-black text-[#0f172a] uppercase tracking-widest">Pengaturan Label</span>
              </div>
              {showSettings ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
            </button>

            {showSettings && (
              <div className="space-y-4 pt-2 animate-in slide-in-from-top-2 duration-200">
                <div className="space-y-1.5">
                  <label className="text-[9px] font-black text-[#475569] uppercase tracking-widest px-1">Mode Cetak</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['preset', 'roll'] as const).map(mode => (
                      <button
                        key={mode}
                        onClick={() => updateLabelSettings({ printMode: mode })}
                        className={cn(
                          "p-2.5 rounded-xl border-2 text-xs font-black transition-all",
                          labelSettings.printMode === mode
                            ? "border-blue-500 bg-blue-50 text-blue-700"
                            : "border-slate-100 bg-white text-slate-600 hover:border-slate-200"
                        )}
                      >
                        {mode === 'preset' ? 'Preset Label' : 'Roll'}
                      </button>
                    ))}
                  </div>
                </div>

                {isRoll && (
                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black text-[#475569] uppercase tracking-widest px-1">Lebar Roll</label>
                    <div className="grid grid-cols-2 gap-2">
                      {([58, 80] as const).map(width => (
                        <button
                          key={width}
                          onClick={() => updatePrinterSettings({ paperWidthMm: width })}
                          className={cn(
                            "p-2.5 rounded-xl border-2 text-xs font-black transition-all",
                            paperWidthMm === width
                              ? "border-blue-500 bg-blue-50 text-blue-700"
                              : "border-slate-100 bg-white text-slate-600 hover:border-slate-200"
                          )}
                        >
                          Roll {width}mm
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Preset ukuran hanya mengendalikan layout pada mode preset. */}
                {!isRoll && <div className="space-y-1.5">
                  <label className="text-[9px] font-black text-[#475569] uppercase tracking-widest px-1">Ukuran Label</label>
                  <div className="grid grid-cols-2 gap-2">
                    {LABEL_PRESETS
                      .filter(p => p.id.startsWith('shelf-') === isShelfLabel)
                      .map(preset => (
                        <button
                          key={preset.id}
                          onClick={() => updateLabelSettings({ activePreset: preset.id })}
                          className={cn(
                            "p-2.5 rounded-xl border-2 text-left transition-all",
                            labelSettings.activePreset === preset.id
                              ? "border-blue-500 bg-blue-50 text-blue-700"
                              : "border-slate-100 bg-white text-slate-600 hover:border-slate-200"
                          )}
                        >
                          <div className="font-black text-[10px] leading-tight">{preset.name}</div>
                          <div className="text-[8px] font-bold opacity-60 mt-0.5">
                            {preset.columns > 1 ? `${preset.columns} kolom` : 'Single'} · {preset.showPrice ? '+harga ' : ''}{preset.showName ? '+nama ' : ''}{preset.showBarcode ? '+barcode' : ''}
                          </div>
                        </button>
                      ))}
                  </div>
                </div>}

                {/* Gap & Margin */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[9px] font-black text-[#475569] uppercase tracking-widest px-1">Gap (mm)</label>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      value={gapMm}
                      disabled={isA4}
                      onChange={e => updateLabelSettings({ gapMm: clampNumber(e.target.valueAsNumber, 0, 5, gapMm) })}
                      className="w-full bg-white border-2 border-slate-100 p-2.5 rounded-xl font-bold text-sm text-slate-700 focus:border-blue-500 outline-none transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[9px] font-black text-[#475569] uppercase tracking-widest px-1">Margin Halaman (mm)</label>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={marginMm}
                      disabled={!isA4}
                      onChange={e => updateLabelSettings({ marginMm: clampNumber(e.target.valueAsNumber, 0, 20, labelSettings.marginMm) })}
                      className="w-full bg-white border-2 border-slate-100 p-2.5 rounded-xl font-bold text-sm text-slate-700 focus:border-blue-500 outline-none transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                {/* Jumlah copy */}
                <div className="space-y-1">
                  <label className="text-[9px] font-black text-[#475569] uppercase tracking-widest px-1">Jumlah Copy per Produk</label>
                  <div className="flex items-center gap-2">
                    <button onClick={() => setCopies(Math.max(1, copies - 1))} className="w-10 h-10 bg-white border border-slate-100 rounded-xl font-black text-slate-500 hover:bg-slate-50 transition-all">−</button>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={copies}
                      onChange={e => setCopies(clampNumber(e.target.valueAsNumber, 1, 99, 1))}
                      className="w-16 text-center bg-white border-2 border-slate-100 p-2.5 rounded-xl font-black text-sm text-slate-700 focus:border-blue-500 outline-none transition-all"
                    />
                    <button onClick={() => setCopies(Math.min(99, copies + 1))} className="w-10 h-10 bg-white border border-slate-100 rounded-xl font-black text-slate-500 hover:bg-slate-50 transition-all">+</button>
                  </div>
                </div>

                {/* 🔴 Mode Promo — tersedia untuk SEMUA tipe label */}
                <div className="border-t border-slate-200 pt-4 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Sparkles size={16} className="text-rose-500" />
                      <span className="text-xs font-black text-[#0f172a] uppercase tracking-widest">Mode Promo</span>
                    </div>
                    <button
                      onClick={() => setUsePromo(!usePromo)}
                      className={cn(
                        "relative w-12 h-6 rounded-full transition-all border-2",
                        usePromo ? "bg-rose-500 border-rose-500" : "bg-slate-100 border-slate-200"
                      )}
                    >
                      <div className={cn(
                        "absolute top-0.5 w-4 h-4 bg-white rounded-full shadow-sm transition-all",
                        usePromo ? "left-[26px]" : "left-0.5"
                      )} />
                    </button>
                  </div>

                  {usePromo && (
                    <div className="space-y-3 animate-in slide-in-from-top-2 duration-200">
                      <div className="space-y-1">
                        <label className="text-[9px] font-black text-[#475569] uppercase tracking-widest px-1">Label Promo</label>
                        <input
                          type="text"
                          value={promoLabel}
                          onChange={e => setPromoLabel(e.target.value)}
                          placeholder="PROMO"
                          className="w-full bg-white border-2 border-slate-100 p-2.5 rounded-xl font-black text-sm text-rose-600 focus:border-rose-500 outline-none transition-all"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[9px] font-black text-[#475569] uppercase tracking-widest px-1">Masa Berlaku (opsional)</label>
                        <input
                          type="text"
                          value={promoValidUntil}
                          onChange={e => setPromoValidUntil(e.target.value)}
                          placeholder="31 Des 2026"
                          className="w-full bg-white border-2 border-slate-100 p-2.5 rounded-xl font-bold text-sm text-slate-700 focus:border-blue-500 outline-none transition-all"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Pencarian produk */}
          <div className="relative">
            <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Cari produk untuk dipilih..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-white border border-slate-100 rounded-2xl font-bold text-sm text-slate-700 focus:border-blue-500 outline-none transition-all focus:shadow-sm"
            />
          </div>

          {/* Tombol Select All */}
          <div className="flex items-center justify-between">
            <button
              onClick={toggleSelectAll}
              className="flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-blue-600 transition-all"
            >
              {allFilteredSelected ? (
                <CheckSquare size={16} className="text-blue-500" />
              ) : (
                <Square size={16} />
              )}
              {allFilteredSelected ? 'Unselect Semua' : 'Select Semua'}
            </button>
            <span className="text-[10px] font-bold text-slate-400">{filteredProducts.length} produk</span>
          </div>

          {/* Daftar produk */}
          <div className="space-y-1 max-h-60 overflow-y-auto border border-slate-100 rounded-2xl p-1">
            {filteredProducts.map(p => (
              <div
                key={p.id}
                className={cn(
                  "p-3 rounded-xl transition-all",
                  selectedIds.has(p.id) ? "bg-blue-50 border border-blue-100" : "border border-transparent"
                )}
              >
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => toggleSelect(p.id)}
                    className={cn(
                      "w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all",
                      selectedIds.has(p.id) ? "bg-blue-500 border-blue-500 text-white" : "border-slate-200"
                    )}
                  >
                    {selectedIds.has(p.id) && <CheckSquare size={12} strokeWidth={3} />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-xs text-slate-700 truncate uppercase">{p.name}</div>
                    <div className="text-[9px] text-slate-400 font-bold font-mono">#{p.sku || '-'}</div>
                  </div>
                  <div className="text-right shrink-0">
                    {usePromo && selectedIds.has(p.id) ? (
                      <div className="space-y-0.5">
                        <input
                          type="number"
                          value={promoPrices[p.id] || ''}
                          onChange={e => setPromoPrice(p.id, e.target.valueAsNumber)}
                          placeholder="Harga promo"
                          className="w-20 text-right bg-rose-50 border border-rose-200 p-1 rounded-lg font-black text-xs text-rose-600 focus:border-rose-500 outline-none transition-all"
                        />
                        <div className="text-[8px] text-slate-400 font-bold line-through">{formatCurrency(p.priceRetail)}</div>
                      </div>
                    ) : (
                      <>
                        <div className="font-black text-xs text-emerald-600">{formatCurrency(getEffectivePrice(p))}</div>
                        <div className="text-[8px] text-slate-400 font-bold">Stok: {p.stock}</div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {filteredProducts.length === 0 && (
              <div className="p-10 text-center">
                <Package size={32} className="mx-auto text-slate-200 mb-2" />
                <p className="text-xs font-bold text-slate-400">Tidak ada produk ditemukan</p>
              </div>
            )}
          </div>
        </div>

        {/* 🔴 Tombol Simpan Harga Promo ke Database — muncul jika mode promo aktif */}
        {usePromo && selectedProducts.length > 0 && (
          <div className="px-6 pb-2">
            <button
              onClick={async () => {
                if (isSavingPromo) return;
                setIsSavingPromo(true);
                setPromoSaved(false);
                try {
                  let savedCount = 0;
                  for (const p of selectedProducts) {
                    const promoPrice = promoPrices[p.id];
                    if (isValidPromoPrice(promoPrice, p.priceRetail)) {
                      await indexdbBarang.updateBarang({
                        ...p,
                        pricePromo: promoPrice,
                        updated_at: Date.now()
                      });
                      savedCount++;
                    }
                  }
                  setPromoSaved(true);
                  console.log(`✅ Harga promo tersimpan untuk ${savedCount} produk`);
                } catch (e) {
                  console.error('Gagal menyimpan harga promo:', e);
                  alert('Gagal menyimpan harga promo ke database.');
                } finally {
                  setIsSavingPromo(false);
                }
              }}
              disabled={isSavingPromo}
              className={`w-full py-3 rounded-2xl font-black text-sm transition-all active:scale-95 flex items-center justify-center gap-2 ${
                promoSaved
                  ? 'bg-emerald-50 text-emerald-600 border-2 border-emerald-200'
                  : 'bg-rose-50 text-rose-600 border-2 border-rose-200 hover:bg-rose-100 hover:border-rose-300'
              }`}
            >
              {isSavingPromo ? (
                <span className="w-4 h-4 border-2 border-rose-500 border-t-transparent rounded-full animate-spin" />
              ) : promoSaved ? (
                <CheckSquare size={16} />
              ) : (
                <Sparkles size={16} />
              )}
              {isSavingPromo
                ? 'Menyimpan...'
                : promoSaved
                  ? '✅ Harga Promo Tersimpan ke Database!'
                  : '💾 Simpan Harga Promo ke Database'}
            </button>
            {promoSaved && (
              <p className="text-[9px] text-emerald-500 font-bold text-center mt-1">
                Harga promo akan muncul otomatis di POS kasir dengan badge Promo
              </p>
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div className="p-6 border-t border-slate-100 flex gap-3 shrink-0">
          <button
            onClick={onClose}
            className="flex-1 py-4 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-2xl font-black text-sm transition-all active:scale-95"
          >
            Tutup
          </button>
          <button
            onClick={generatePreview}
            disabled={selectedProducts.length === 0 || isPrinting}
            className="flex-1 py-4 bg-white border-2 border-blue-200 text-blue-600 rounded-2xl font-black text-sm transition-all hover:bg-blue-50 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Barcode size={16} className="inline mr-1.5" />
            Preview
          </button>
          <button
            onClick={() => handlePrint()}
            disabled={selectedProducts.length === 0 || isPrinting}
            className="flex-[2] py-4 bg-blue-500 hover:bg-blue-600 text-white rounded-2xl font-black text-sm transition-all shadow-lg shadow-blue-100 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {isPrinting ? (
              <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Printer size={18} />
            )}
            {isPrinting ? 'Menyiapkan...' : `Cetak ${selectedProducts.length * copies} Label`}
          </button>
        </div>
      </motion.div>

      {/* Preview Modal — tampilan estetik */}
      <AnimatePresence>
        {showPreview && previewHtml && (
          <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-in fade-in duration-200">
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 20 }}
              className="bg-white w-full max-w-2xl rounded-[32px] shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-[#0f172a]"
            >
              {/* Header */}
              <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between shrink-0 bg-gradient-to-r from-blue-50 to-indigo-50/50">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-500 rounded-xl flex items-center justify-center text-white shadow-md">
                    <Barcode size={18} />
                  </div>
                  <div>
                    <h4 className="font-black text-[#0f172a]">Preview Label</h4>
                    <p className="text-[9px] font-bold text-[#475569] uppercase tracking-widest mt-0.5">
                      {activePreset.name} · {selectedProducts.length * copies} label
                      {usePromo && <span className="text-rose-500"> · Promo</span>}
                    </p>
                  </div>
                </div>
                <button onClick={() => setShowPreview(false)} className="w-9 h-9 bg-white border border-slate-100 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-600 hover:border-slate-200 transition-all">
                  <X size={16} />
                </button>
              </div>

              {/* Konten preview — kertas putih di atas meja abu-abu */}
              <div className="flex-1 overflow-y-auto p-6 bg-slate-200/60">
                <div className="flex flex-col items-center gap-4">
                  {/* Info ukuran */}
                  <div className="flex items-center gap-2 text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                    <span className="px-2.5 py-1 bg-white rounded-lg border border-slate-200 shadow-sm">
                      {isRoll ? paperWidthMm : activePreset.widthMm} × {activePreset.heightMm} mm
                    </span>
                    <span className="px-2.5 py-1 bg-white rounded-lg border border-slate-200 shadow-sm">
                      {activePreset.columns > 1 ? `${activePreset.columns} kolom` : 'Single'}
                    </span>
                    {usePromo && (
                      <span className="px-2.5 py-1 bg-rose-50 text-rose-600 rounded-lg border border-rose-200 shadow-sm">
                        Promo
                      </span>
                    )}
                  </div>

                  {/* Kertas preview */}
                  <div className="bg-white rounded-2xl shadow-xl p-4 mx-auto border border-slate-200 w-full">
                    <div
                      className="relative w-full overflow-hidden"
                      style={{ aspectRatio: `${previewLabelWidthMm} / ${isRoll ? activePreset.heightMm + gapMm : activePreset.heightMm}` }}
                    >
                      <iframe
                        title="Preview label cetak"
                        srcDoc={previewHtml}
                        sandbox=""
                        className="absolute inset-0 block h-full w-full rounded-lg border-0 bg-white"
                      />
                    </div>
                  </div>

                  {/* Catatan */}
                  <p className="text-[9px] text-[#475569] font-bold text-center max-w-xs">
                    💡 Pastikan ukuran kertas sesuai preset. Pada dialog cetak, atur Margins: None dan Scale: 100%.
                  </p>
                </div>
              </div>

              {/* Footer */}
              <div className="p-5 border-t border-slate-100 flex gap-3 shrink-0 bg-slate-50/50">
                <button onClick={() => setShowPreview(false)} className="flex-1 py-3.5 bg-white border border-slate-200 text-slate-600 rounded-2xl font-black text-sm hover:bg-slate-50 transition-all">
                  Tutup
                </button>
                <button
                  onClick={() => { setShowPreview(false); setTimeout(() => handlePrint(), 200); }}
                  disabled={isPrinting}
                  className="flex-[2] py-3.5 bg-blue-500 hover:bg-blue-600 text-white rounded-2xl font-black text-sm shadow-lg shadow-blue-100 flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Printer size={16} />
                  Cetak Sekarang
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}