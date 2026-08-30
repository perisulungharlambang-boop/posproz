/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Kontak resmi pengembang aplikasi Posproz.
 * Sumber tunggal (single source of truth) agar nomor tidak tersebar di banyak file.
 */

/** Nomor WhatsApp pengembang (format internasional tanpa '+' dan tanpa spasi) */
export const DEVELOPER_WHATSAPP = '6285188745184';

/** Bangun URL wa.me dengan pesan awal opsional (sudah di-encode) */
export const waLink = (message?: string): string =>
  `https://wa.me/${DEVELOPER_WHATSAPP}${message ? `?text=${encodeURIComponent(message)}` : ''}`;