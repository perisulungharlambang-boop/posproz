/**
 * Helper merge untuk pola offline-first.
 *
 * 🔴 BUG FIX (lintas tabel): saat cloud (Postgres/Firebase) terkonfigurasi tapi
 * tabelnya masih kosong atau row lokal lebih baru, `if (!error && data) return`
 * membuat array kosong dari cloud MENUTUPI data lokal (Dexie) yang belum
 * tersinkronisasi — data tampak "hilang" dari UI padahal masih ada.
 *
 * Aturan merge:
 * - Baris lokal yang masih pending (sync_status !== 'synced') MENANG atas remote.
 * - Baris remote ditulis senyap ke Dexie (persistSynced) agar cache lokal terisi.
 * - Baris lokal yang belum ada di remote tetap ditampilkan (kecuali sudah dihapus).
 */
export async function mergeRemoteWithLocal<T extends { id: string; sync_status?: string }>(
  remoteRows: T[],
  localRows: T[],
  persistSynced?: (row: T) => Promise<unknown>
): Promise<T[]> {
  const localById = new Map(localRows.map(r => [r.id, r]));
  const merged: T[] = [];
  const seen = new Set<string>();

  for (const remote of remoteRows) {
    const local = localById.get(remote.id);
    if (local && local.sync_status && local.sync_status !== 'synced') {
      // Prioritaskan versi lokal yang masih menunggu sinkronisasi
      merged.push(local);
    } else {
      merged.push(remote);
      if (persistSynced && (!local || local.sync_status === 'synced')) {
        await persistSynced(remote);
      }
    }
    seen.add(remote.id);
  }

  for (const r of localRows) {
    if (!seen.has(r.id) && r.sync_status !== 'deleted') merged.push(r);
  }

  return merged;
}
