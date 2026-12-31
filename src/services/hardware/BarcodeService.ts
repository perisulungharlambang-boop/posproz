/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { LABEL_PRESETS, useSettingsStore } from '@/store/useSettingsStore';

const escapeHtml = (value: unknown): string => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#039;');

class BarcodeService {
  generateCode(productName?: string): string {
    const randomNum = Math.floor(100000 + Math.random() * 900000);
    if (productName && productName.trim()) {
      const initials = productName.trim().split(/\s+/).map(word => word.charAt(0).toUpperCase()).filter(char => /[A-Z]/.test(char)).join('').substring(0, 3);
      if (initials.length > 0) return `GEN-${initials}-${randomNum}`;
    }
    return `GEN-${randomNum}`;
  }

  async generateBarcodeHtml(code: string, productName?: string, price?: number): Promise<string> {
    if (!code || !code.trim()) throw new Error('Kode barcode tidak boleh kosong');
    const JsBarcode = (await import('jsbarcode')).default;
    return this._generateBarcodeHtml(code, productName, price, JsBarcode);
  }

  private _generateBarcodeHtml(
    code: string,
    productName: string | undefined,
    price: number | undefined,
    JsBarcode: typeof import('jsbarcode')
  ): string {
    if (!code || !code.trim()) throw new Error('Kode barcode tidak boleh kosong');
    const settings = useSettingsStore.getState();
    const renderMode = settings.printer?.barcodeRenderMode ?? 'svg';

    // ✅ UKURAN KOMPAK UNTUK THERMAL 58MM
    const CONTAINER_WIDTH = 130;
    const BAR_WIDTH = 0.8;
    const BAR_HEIGHT = 22;
    const FONT_SIZE = 8;

    const wrapperStyle = `display:flex;flex-direction:column;align-items:center;justify-content:flex-start;background:white;padding:1px;width:100%;max-width:${CONTAINER_WIDTH}px;margin:0 auto;overflow:hidden;`;
    const nameDisplay = productName ? `<div style="font-size:6px;font-weight:bold;text-align:center;margin-top:1px;padding:0 1px;word-break:break-word;max-width:${CONTAINER_WIDTH}px;line-height:1.1;">${escapeHtml(productName.toUpperCase())}</div>` : '';
    const priceDisplay = price && price > 0 ? `<div style="font-size:7px;font-weight:900;text-align:center;margin-top:0;color:#059669;">Rp ${price.toLocaleString('id-ID')}</div>` : '';

    if (renderMode === 'png') {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas tidak didukung');
      canvas.width = CONTAINER_WIDTH;
      canvas.height = 45;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      JsBarcode(canvas, code, { format: 'CODE128', width: BAR_WIDTH, height: BAR_HEIGHT, displayValue: true, fontSize: FONT_SIZE, font: 'monospace', textMargin: 0, margin: 2, background: '#FFFFFF', lineColor: '#000000' });
      const barcodeDataUrl = canvas.toDataURL('image/png');
      return `<div style="${wrapperStyle}"><img src="${barcodeDataUrl}" alt="Barcode ${escapeHtml(code)}" style="display:block;max-width:100%;height:auto;background-color:white;" />${nameDisplay}${priceDisplay}</div>`;
    }

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, code, { format: 'CODE128', width: BAR_WIDTH, height: BAR_HEIGHT, displayValue: true, fontSize: FONT_SIZE, font: 'monospace', textMargin: 0, margin: 2, background: '#FFFFFF', lineColor: '#000000' });
    const svgEl = svg as unknown as SVGSVGElement;
    const rawViewBox = svgEl.getAttribute('viewBox');
    const viewBoxValues = rawViewBox?.trim().split(/\s+/).map(Number);
    const hasValidViewBox = viewBoxValues?.length === 4 &&
      viewBoxValues.every(Number.isFinite) && viewBoxValues[2] > 0 && viewBoxValues[3] > 0;
    const validViewBox = hasValidViewBox && rawViewBox
      ? rawViewBox
      : `0 0 ${Number(svgEl.getAttribute('width')) || CONTAINER_WIDTH} ${Number(svgEl.getAttribute('height')) || 40}`;
    svgEl.setAttribute('viewBox', validViewBox);
    svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svgEl.setAttribute('shape-rendering', 'crispEdges');
    const svgMarkup = svg.outerHTML.replace(/width="[^"]*"/, '').replace(/height="[^"]*"/, '').replace('<svg', `<svg style="width:100%;height:auto;max-width:${CONTAINER_WIDTH}px;display:block;"`);
    return `<div style="${wrapperStyle}"><div style="width:100%;overflow:hidden;text-align:center;">${svgMarkup}</div>${nameDisplay}${priceDisplay}</div>`;
  }

  async generateBarcodePrintHtml(code: string, productName?: string, price?: number): Promise<string> {
    const JsBarcode = (await import('jsbarcode')).default;
    const barcodeHtml = this._generateBarcodeHtml(code, productName, price, JsBarcode);
    return this._generatePrintHtml([barcodeHtml], 'Cetak Barcode');
  }

  async generateMultiBarcodePrintHtml(items: Array<{ code: string; productName?: string; price?: number }>): Promise<string> {
    const JsBarcode = (await import('jsbarcode')).default;
    const labelsHtml = items.map(item =>
      this._generateBarcodeHtml(item.code, item.productName, item.price, JsBarcode)
    );
    return this._generatePrintHtml(labelsHtml, 'Cetak Barcode Massal');
  }

  private _generatePrintHtml(labels: string[], title: string): string {
    const { label, printer } = useSettingsStore.getState();
    const preset = LABEL_PRESETS.find(item => item.id === label.activePreset) ?? LABEL_PRESETS[0];
    const printMode = label.printMode === 'roll' ? 'roll' : 'preset';
    const isRoll = printMode === 'roll';
    const isA4 = !isRoll && preset.paperType === 'a4';
    const paperWidth = printer.paperWidthMm === 80 ? 80 : 58;
    const gapMm = Number.isFinite(label.gapMm) ? Math.max(0, Math.min(5, label.gapMm)) : 2;
    const marginMm = Number.isFinite(label.marginMm) ? Math.max(0, Math.min(20, label.marginMm)) : 3;
    const columns = Math.max(1, Math.floor(preset.columns));
    const rowWidthMm = preset.widthMm * columns + gapMm * (columns - 1);
    const pageWidthMm = isRoll ? paperWidth : isA4 ? 210 : rowWidthMm;
    const pageRule = isRoll
      ? `size:${paperWidth}mm auto;margin:0;`
      : isA4
        ? `size:A4 portrait;margin:${marginMm}mm;`
        : `size:${rowWidthMm}mm ${preset.heightMm}mm;margin:0;`;
    const layoutCss = isRoll
      ? `.roll{width:${paperWidth}mm;}.label{width:${paperWidth}mm;height:${preset.heightMm + gapMm}mm;border-bottom:0.3mm dashed #64748b;page-break-inside:avoid;}.label:last-child{border-bottom:0;}`
      : isA4
        ? `.a4-page{width:100%;min-height:${297 - marginMm * 2}mm;page-break-after:always;}.a4-page:last-child{page-break-after:avoid;}.label-grid{display:grid;grid-template-columns:repeat(${columns},${preset.widthMm}mm);grid-auto-rows:${preset.heightMm}mm;gap:${marginMm}mm;align-content:start;}`
        : `.label-row{display:grid;grid-template-columns:repeat(${columns},${preset.widthMm}mm);gap:${gapMm}mm;width:${rowWidthMm}mm;height:${preset.heightMm}mm;page-break-after:always;}.label-row:last-child{page-break-after:avoid;}`;

    let pageContent: string;
    if (isRoll) {
      pageContent = `<div class="roll">${labels.map(item => `<div class="label">${item}</div>`).join('')}</div>`;
    } else if (isA4) {
      const labelsPerPage = columns * 8;
      const pages: string[] = [];
      for (let index = 0; index < labels.length; index += labelsPerPage) {
        const pageLabels = labels.slice(index, index + labelsPerPage)
          .map(item => `<div class="label">${item}</div>`).join('');
        pages.push(`<section class="a4-page"><div class="label-grid">${pageLabels}</div></section>`);
      }
      pageContent = pages.join('');
    } else {
      const rows: string[] = [];
      for (let index = 0; index < labels.length; index += columns) {
        rows.push(`<div class="label-row">${labels.slice(index, index + columns)
          .map(item => `<div class="label">${item}</div>`).join('')}</div>`);
      }
      pageContent = rows.join('');
    }

    const printScript = `<script>(function(){window.onload=function(){setTimeout(function(){window.focus();window.print();},80);};var mq=window.matchMedia('print');mq.addEventListener('change',function(event){if(!event.matches){setTimeout(function(){window.close();},50);}});})();<\/script>`;
    return `<!DOCTYPE html><html><head><title>${escapeHtml(title)}</title><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box;}
@page{${pageRule}}
html,body{margin:0;padding:0;width:${isA4 ? '100%' : `${pageWidthMm}mm`};background:#fff;}
body{font-family:Arial,Helvetica,sans-serif;}
.label{width:${isRoll ? paperWidth : preset.widthMm}mm;height:${preset.heightMm}mm;padding:1mm 1.5mm;overflow:hidden;display:flex;align-items:center;justify-content:center;page-break-inside:avoid;}
.label>div{width:100%;}
${layoutCss}
svg{width:100%!important;height:auto!important;shape-rendering:crispEdges;}
${isRoll ? `@media print{html,body{width:${paperWidth}mm!important;margin:0!important;padding:0!important;}.roll,.label{width:${paperWidth}mm!important;}}` : ''}
@media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact;}}
</style></head><body>${pageContent}${printScript}</body></html>`;
  }

  /**
   * Deteksi apakah berjalan di platform Android.
   */
  private _isAndroidPlatform(): boolean {
    return navigator.userAgent.toLowerCase().includes('android');
  }

  /**
   * Cetak barcode via RawBT di Android.
   * Mengirim teks barcode (bukan HTML) ke aplikasi RawBT.
   * Menggunakan overlay dengan tombol user-click untuk bypass
   * pemblokiran custom scheme oleh browser.
   */
  private _printViaRawBT(code: string, productName?: string, price?: number): void {
    const lines: string[] = [];
    lines.push('BARCODE');
    lines.push('='.repeat(32));
    lines.push(`Kode: ${code}`);
    if (productName) lines.push(`Produk: ${productName}`);
    if (price && price > 0) lines.push(`Harga: Rp ${price.toLocaleString('id-ID')}`);
    lines.push('-'.repeat(32));
    lines.push('');

    const text = lines.join('\n');
    const base64 = btoa(unescape(encodeURIComponent(text)));
    const rawbtUri = "rawbt:base64," + base64;

    console.log("Mengirim barcode ke RawBT...");

    // Coba Tier 1: window.open langsung (user gesture dari tombol cetak)
    try {
      var opened = window.open(rawbtUri, '_blank');
      if (opened) {
        setTimeout(() => { try { opened.close(); } catch(_) {} }, 3000);
        return;
      }
    } catch (_) {}

    // Coba Tier 2: redirect location
    try {
      window.location.href = rawbtUri;
      setTimeout(() => {
        this._showRawBtBarcodeOverlay(text, rawbtUri);
      }, 500);
      return;
    } catch (_) {}

    // Tier 3: Overlay manual
    this._showRawBtBarcodeOverlay(text, rawbtUri);
  }

  /**
   * Tampilkan overlay untuk cetak barcode via RawBT.
   */
  private _showRawBtBarcodeOverlay(barcodeText: string, rawbtUri: string): void {
    if (document.getElementById('rawbt-overlay')) return;

    var overlay = document.createElement('div');
    overlay.id = 'rawbt-overlay';
    overlay.innerHTML = `
      <div style="
        position:fixed;top:0;left:0;width:100%;height:100%;
        background:rgba(0,0,0,0.6);z-index:99999;
        display:flex;align-items:center;justify-content:center;
        font-family:Arial,sans-serif;
      ">
        <div style="
          background:white;border-radius:12px;padding:20px;
          max-width:380px;width:90%;max-height:90vh;overflow-y:auto;
          box-shadow:0 8px 32px rgba(0,0,0,0.3);
        ">
          <h3 style="margin:0 0 8px;font-size:16px;color:#333;text-align:center;">
            🏷️ Cetak Barcode via RawBT
          </h3>
          <p style="font-size:12px;color:#666;text-align:center;margin:0 0 12px;">
            Aplikasi RawBT akan terbuka untuk mencetak barcode.
          </p>
          
          <button id="rawbt-open-btn" style="
            width:100%;padding:12px;font-size:15px;font-weight:bold;
            background:#2563eb;color:white;border:none;border-radius:8px;
            cursor:pointer;margin-bottom:8px;
          ">📤 Buka RawBT & Cetak</button>
          
          <button id="rawbt-copy-btn" style="
            width:100%;padding:10px;font-size:13px;font-weight:bold;
            background:#059669;color:white;border:none;border-radius:8px;
            cursor:pointer;margin-bottom:12px;
          ">📋 Copy & Buka RawBT</button>
          
          <textarea id="rawbt-text" readonly style="
            width:100%;height:100px;font-family:'Courier New',monospace;
            font-size:10px;padding:8px;border:1px solid #ddd;
            border-radius:6px;resize:none;background:#f9f9f9;
            white-space:pre;overflow-y:auto;
          ">${escapeHtml(barcodeText)}</textarea>
          
          <div style="font-size:11px;color:#999;margin-top:8px;text-align:center;">
            💡 Tidak punya RawBT? 
            <a href="https://rawbt.ru/" target="_blank" style="color:#2563eb;">
              Download RawBT
            </a>
          </div>
          
          <button id="rawbt-close-btn" style="
            width:100%;padding:8px;font-size:12px;
            background:#eee;color:#666;border:none;border-radius:8px;
            cursor:pointer;margin-top:10px;
          ">✕ Tutup</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('rawbt-open-btn')?.addEventListener('click', function() {
      try { window.open(rawbtUri, '_blank'); } catch (_) {
        try { window.location.href = rawbtUri; } catch (_2) {}
      }
      if (document.body.contains(overlay)) document.body.removeChild(overlay);
    });

    document.getElementById('rawbt-copy-btn')?.addEventListener('click', function() {
      var textarea = document.getElementById('rawbt-text') as HTMLTextAreaElement;
      if (textarea) {
        textarea.select();
        try {
          navigator.clipboard.writeText(barcodeText).then(function() {
            alert('✅ Teks barcode berhasil di-copy!\n\nBuka RawBT dan paste untuk mencetak.');
          }).catch(function() { document.execCommand('copy'); });
        } catch (_) { try { document.execCommand('copy'); } catch(_2) {} }
      }
      try { window.open(rawbtUri, '_blank'); } catch (_) {
        try { window.location.href = rawbtUri; } catch (_2) {}
      }
    });

    document.getElementById('rawbt-close-btn')?.addEventListener('click', function() {
      if (document.body.contains(overlay)) document.body.removeChild(overlay);
    });
  }

  async printSingleBarcode(code: string, productName?: string, price?: number): Promise<void> {
    if (this._isAndroidPlatform()) {
      this._printViaRawBT(code, productName, price);
      return;
    }
    const htmlContent = await this.generateBarcodePrintHtml(code, productName, price);
    this._openPrintPopup(htmlContent);
  }

  async printMultipleBarcodes(items: Array<{ code: string; productName?: string; price?: number }>): Promise<void> {
    if (this._isAndroidPlatform()) {
      // Untuk multi barcode di Android, cetak satu per satu via RawBT
      for (const item of items) {
        this._printViaRawBT(item.code, item.productName, item.price);
        // Beri jeda antar cetakan
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      return;
    }
    const htmlContent = await this.generateMultiBarcodePrintHtml(items);
    this._openPrintPopup(htmlContent);
  }

  private _openPrintPopup(htmlContent: string): void {
    var popup = window.open('', '_blank', 'width=380,height=500,menubar=no,toolbar=no,location=no,status=no,scrollbars=no,resizable=no');
    if (!popup) { console.warn('Popup diblokir, fallback ke iframe...'); this._printViaIframe(htmlContent); return; }
    try { popup.document.open(); popup.document.write(htmlContent); popup.document.close(); }
    catch (e) { console.warn('Gagal nulis ke popup, fallback ke iframe...', e); popup.close(); this._printViaIframe(htmlContent); }
  }

  private _printViaIframe(htmlContent: string): void {
    const { label, printer } = useSettingsStore.getState();
    const preset = LABEL_PRESETS.find(item => item.id === label.activePreset) ?? LABEL_PRESETS[0];
    const isRoll = label.printMode === 'roll';
    const isA4 = !isRoll && preset.paperType === 'a4';
    const gapMm = Number.isFinite(label.gapMm) ? Math.max(0, Math.min(5, label.gapMm)) : 2;
    const columns = Math.max(1, Math.floor(preset.columns));
    const pageWidthMm = isRoll
      ? printer.paperWidthMm
      : isA4
        ? 210
        : preset.widthMm * columns + gapMm * (columns - 1);
    var iframe = document.createElement('iframe');
    iframe.style.position = 'absolute'; iframe.style.width = `${pageWidthMm}mm`; iframe.style.height = '1px';
    iframe.style.border = '0'; iframe.style.left = '-9999px'; iframe.style.top = '0';
    document.body.appendChild(iframe);
    var doc = iframe.contentWindow?.document || iframe.contentDocument;
    if (!doc) { document.body.removeChild(iframe); return; }
    doc.open(); doc.write(htmlContent); doc.close();
    setTimeout(() => { if (document.body.contains(iframe)) document.body.removeChild(iframe); }, 45000);
  }

  async previewBarcode(code: string, productName?: string, price?: number): Promise<string> {
    return this.generateBarcodeHtml(code, productName, price);
  }
}

export const barcodeService = new BarcodeService();