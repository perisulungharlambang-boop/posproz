/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * 🏬 Branch (Cabang) — mekanisme multi-cabang BYOK, offline-first.
 * Below: branch_id aktif untuk perangkat ini, disimpan di localStorage.
 * Operasi offline (Dexie) tetap berjalan penuh tanpa membaca ini;
 * nilai hanya dipakai saat sinkronisasi cloud & query ke Supabase.
 */

const KEY = 'pos_branch_id';

/** Dapatkan branch_id aktif untuk perangkat ini ('' = belum diatur / mode tunggal). */
export function getBranchId(): string {
  try {
    return localStorage.getItem(KEY) || '';
  } catch {
    return '';
  }
}

/** Simpan branch_id aktif. Aman dipanggil kapan saja. */
export function setBranchId(id: string): void {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    // simpan gagal (mode privasi) — abaikan, aplikasi tetap jalan offline
  }
}

/**
 * 🚧 Prefix id dengan branch aktif → mencegah BENTROK data antar-cabang
 * saat multi-cabang (satu database, key sama). Jika tidak ada cabang
 * (mode tunggal), id dikembalikan tanpa prefix → perilaku identik lama.
 */
export function withBranchId(id: string): string {
  const branchId = getBranchId();
  if (!branchId) return id;
  return `${branchId}-${id}`;
}