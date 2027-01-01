/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export interface LabelPreset {
  id: string;
  name: string;
  paperType: 'sticker' | 'a4';
  /** Lebar label dalam mm */
  widthMm: number;
  /** Tinggi label dalam mm */
  heightMm: number;
  /** Jumlah label per baris (untuk layout grid) */
  columns: number;
  /** Ukuran font harga */
  priceFontSize?: number;
  /** Ukuran font nama produk */
  nameFontSize?: number;
  /** Tampilkan harga */
  showPrice: boolean;
  /** Tampilkan nama produk */
  showName: boolean;
  /** Tampilkan barcode */
  showBarcode: boolean;
}

/** Preset ukuran label standar yang umum digunakan */
export const LABEL_PRESETS: LabelPreset[] = [
  // === Label Barcode Produk (Harga + Nama + Barcode) ===
  { id: '58x30', name: 'Thermal 58×30mm', paperType: 'sticker', widthMm: 58, heightMm: 30, columns: 1, showPrice: true, showName: true, showBarcode: true, priceFontSize: 9, nameFontSize: 7 },
  { id: '58x40', name: 'Thermal 58×40mm', paperType: 'sticker', widthMm: 58, heightMm: 40, columns: 1, showPrice: true, showName: true, showBarcode: true, priceFontSize: 11, nameFontSize: 8 },
  { id: '80x30', name: 'Thermal 80×30mm', paperType: 'sticker', widthMm: 80, heightMm: 30, columns: 1, showPrice: true, showName: true, showBarcode: true, priceFontSize: 9, nameFontSize: 7 },
  { id: '80x50', name: 'Thermal 80×50mm', paperType: 'sticker', widthMm: 80, heightMm: 50, columns: 1, showPrice: true, showName: true, showBarcode: true, priceFontSize: 14, nameFontSize: 10 },
  { id: '40x25', name: 'Label Kecil 40×25mm', paperType: 'sticker', widthMm: 40, heightMm: 25, columns: 2, showPrice: true, showName: false, showBarcode: true, priceFontSize: 8, nameFontSize: 6 },
  { id: 'a4-grid', name: 'A4 Grid 3×8 (63.5×33.9mm)', paperType: 'a4', widthMm: 63.5, heightMm: 33.9, columns: 3, showPrice: true, showName: true, showBarcode: true, priceFontSize: 10, nameFontSize: 8 },

  // === Label Rak (Shelf Label) — Nama Produk besar + Harga besar, tanpa barcode ===
  { id: 'shelf-100x50', name: '🏷️ Label Rak 100×50mm', paperType: 'sticker', widthMm: 100, heightMm: 50, columns: 1, showPrice: true, showName: true, showBarcode: false, priceFontSize: 32, nameFontSize: 26 },
  { id: 'shelf-100x40', name: '🏷️ Label Rak 100×40mm', paperType: 'sticker', widthMm: 100, heightMm: 40, columns: 1, showPrice: true, showName: true, showBarcode: false, priceFontSize: 28, nameFontSize: 22 },
  { id: 'shelf-80x50', name: '🏷️ Label Rak 80×50mm', paperType: 'sticker', widthMm: 80, heightMm: 50, columns: 1, showPrice: true, showName: true, showBarcode: false, priceFontSize: 28, nameFontSize: 22 },
  { id: 'shelf-80x35', name: '🏷️ Label Rak 80×35mm', paperType: 'sticker', widthMm: 80, heightMm: 35, columns: 1, showPrice: true, showName: true, showBarcode: false, priceFontSize: 24, nameFontSize: 19 },
  { id: 'shelf-58x40', name: '🏷️ Label Rak 58×40mm', paperType: 'sticker', widthMm: 58, heightMm: 40, columns: 1, showPrice: true, showName: true, showBarcode: false, priceFontSize: 22, nameFontSize: 17 },
  { id: 'shelf-58x30', name: '🏷️ Label Rak 58×30mm', paperType: 'sticker', widthMm: 58, heightMm: 30, columns: 1, showPrice: true, showName: true, showBarcode: false, priceFontSize: 19, nameFontSize: 15 },
];

const getPreset = (id: string | undefined): LabelPreset | undefined =>
  LABEL_PRESETS.find(preset => preset.id === id);

const clampSetting = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;

const normalizePrinterSettings = (
  printer: SettingsState['printer']
): SettingsState['printer'] => ({
  ...printer,
  paperWidthMm: printer.paperWidthMm === 80 ? 80 : 58,
});

const getRollCompatiblePreset = (preset: LabelPreset, paperWidthMm: 58 | 80): LabelPreset => {
  if (preset.paperType === 'sticker' && preset.widthMm <= paperWidthMm) return preset;

  const fallbackId = preset.id.startsWith('shelf-')
    ? paperWidthMm === 58 ? 'shelf-58x40' : 'shelf-80x35'
    : paperWidthMm === 58 ? '58x30' : '80x30';
  return getPreset(fallbackId) ?? LABEL_PRESETS[0];
};

const normalizePrintSettings = (
  label: SettingsState['label'],
  printer: SettingsState['printer']
): SettingsState['label'] => {
  const paperWidthMm = printer.paperWidthMm === 80 ? 80 : 58;
  const printMode = label.printMode === 'roll' ? 'roll' : 'preset';
  const storedPreset = getPreset(label.activePreset) ?? getPreset('58x30')!;
  const savedPreset = getPreset(label.presetBeforeRoll)?.id;
  let activePreset = storedPreset;
  let presetBeforeRoll = savedPreset;
  const marginMm = clampSetting(label.marginMm, 0, 20, 3);

  if (printMode === 'roll') {
    if (!presetBeforeRoll && (storedPreset.paperType === 'a4' || storedPreset.widthMm > paperWidthMm)) {
      presetBeforeRoll = storedPreset.id;
    }
    activePreset = getRollCompatiblePreset(storedPreset, paperWidthMm);
  } else {
    if (presetBeforeRoll) activePreset = getPreset(presetBeforeRoll) ?? storedPreset;
    presetBeforeRoll = undefined;
  }

  const gapDefault = printMode === 'preset' && activePreset.paperType === 'a4' ? marginMm : 2;
  const gapMm = printMode === 'preset' && activePreset.paperType === 'a4'
    ? marginMm
    : clampSetting(label.gapMm, 0, 5, gapDefault);

  return { ...label, activePreset: activePreset.id, presetBeforeRoll, printMode, gapMm, marginMm };
};

/** Posisi navbar yang bisa dipindahkan pengguna */
export type NavbarPosition = 'bottom' | 'top' | 'left' | 'right';

interface SettingsState {
  isWholesaleMode: boolean;
  darkMode: boolean;
  storeInfo: {
    name: string;
    address: string;
    phone: string;
    footer: string;
  };
  printer: {
    /** Lebar kertas thermal (umum: 58mm / 80mm) */
    paperWidthMm: 58 | 80;
    /** Tambahan tinggi halaman (mm) untuk kompensasi printer/driver yang suka memotong bawah */
    extraPageHeightMm: number;
    /** Mode render barcode untuk print (beberapa driver lebih cocok PNG dibanding SVG, atau sebaliknya) */
    barcodeRenderMode: 'svg' | 'png';
  };
  label: {
    /** Preset ukuran label aktif */
    activePreset: string;
    /** Preset yang dipilih sebelum beralih ke roll */
    presetBeforeRoll?: string;
    /** Gunakan ukuran preset atau gulungan printer thermal */
    printMode: 'preset' | 'roll';
    /** Margin antar label (mm) */
    gapMm: number;
    /** Margin halaman (mm) */
    marginMm: number;
  };
  /** 🔴 Posisi navbar yang bisa digeser pengguna */
  navbar: {
    position: NavbarPosition;
    /** Koordinat custom (px) saat navbar di-drag bebas */
    x: number;
    y: number;
    /** Apakah navbar sedang di posisi custom (bukan snap) */
    isCustom: boolean;
  };
  toggleWholesaleMode: () => void;
  toggleDarkMode: () => void;
  updateStoreInfo: (info: Partial<SettingsState['storeInfo']>) => void;
  updatePrinterSettings: (printer: Partial<SettingsState['printer']>) => void;
  updateLabelSettings: (label: Partial<SettingsState['label']>) => void;
  /** 🔴 Set posisi navbar (snap ke preset) */
  setNavbarPosition: (position: NavbarPosition) => void;
  /** 🔴 Set koordinat custom navbar (drag bebas) */
  setNavbarCustom: (x: number, y: number) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      isWholesaleMode: false,
      darkMode: false,
      storeInfo: {
        name: 'Toko Ceria',
        address: 'Jl. Merdeka No. 123, Jakarta',
        phone: '0812-3456-7890',
        footer: 'Terima Kasih Atas Kunjungan Anda!'
      },
      printer: {
        paperWidthMm: 58,
        extraPageHeightMm: 0,
        barcodeRenderMode: 'svg',
      },
      label: {
        activePreset: '58x30',
        printMode: 'preset',
        gapMm: 2,
        marginMm: 3,
      },
      navbar: {
        position: 'bottom',
        x: 0,
        y: 0,
        isCustom: false,
      },
      toggleWholesaleMode: () => set((state) => ({ isWholesaleMode: !state.isWholesaleMode })),
      toggleDarkMode: () => set((state) => ({ darkMode: !state.darkMode })),
      updateStoreInfo: (info) => set((state) => ({ 
        storeInfo: { ...state.storeInfo, ...info } 
      })),
      updatePrinterSettings: (printer) => set((state) => {
        const nextPrinter = normalizePrinterSettings({
          ...state.printer,
          ...printer,
        });
        return {
          printer: nextPrinter,
          label: normalizePrintSettings(state.label, nextPrinter),
        };
      }),
      updateLabelSettings: (label) => set((state) => {
        const nextLabel = { ...state.label, ...label };
        if (label.printMode === 'roll' && state.label.printMode !== 'roll') {
          nextLabel.presetBeforeRoll = state.label.activePreset;
        } else if (label.activePreset && state.label.printMode === 'roll') {
          nextLabel.presetBeforeRoll = label.activePreset;
        } else if (label.printMode === 'preset') {
          nextLabel.activePreset = state.label.presetBeforeRoll ?? nextLabel.activePreset;
          nextLabel.presetBeforeRoll = undefined;
          if (label.activePreset) {
            const selectedPreset = getPreset(label.activePreset);
            nextLabel.gapMm = selectedPreset?.paperType === 'a4' ? state.label.marginMm : 2;
          }
        }
        return { label: normalizePrintSettings(nextLabel, state.printer) };
      }),
      setNavbarPosition: (position) => set((state) => ({
        navbar: { ...state.navbar, position, isCustom: false },
      })),
      setNavbarCustom: (x, y) => set((state) => ({
        navbar: { ...state.navbar, x, y, isCustom: true },
      })),
    }),
    {
      name: 'pos-app-settings',
      storage: createJSONStorage(() => localStorage),
      version: 5,
      migrate: (persistedState) => persistedState as Partial<SettingsState>,
      // 🔴 Pastikan state baru selalu punya field navbar (untuk upgrade dari versi lama)
      // Hanya gabungkan field data (bukan fungsi) agar fungsi store tidak tertimpa undefined
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<SettingsState>;
        const printer = normalizePrinterSettings({ ...currentState.printer, ...(persisted.printer ?? {}) });
        const label = normalizePrintSettings({
          ...currentState.label,
          ...(persisted.label ?? {}),
        }, printer);
        return {
          ...currentState,
          isWholesaleMode: persisted.isWholesaleMode ?? currentState.isWholesaleMode,
          darkMode: persisted.darkMode ?? currentState.darkMode,
          storeInfo: { ...currentState.storeInfo, ...(persisted.storeInfo ?? {}) },
          printer,
          label,
          navbar: persisted.navbar ?? currentState.navbar,
        };
      },
    }
  )
);
