/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Sync Service - Sinkronisasi IndexedDB dengan Supabase
 */

import { supabase, isPostgresConfigured } from '@/lib/supabaseClient';
import { offlineDB, SyncStatus } from '@/lib/dexieDb';
import { offlineDetector } from './OfflineDetector';
import { getBranchId } from '@/lib/branch';

export type TableName = (typeof offlineDB.SYNC_TABLES)[number];

export interface SyncResult {
  table: TableName;
  total: number;
  successful: number;
  failed: number;
  errors: Array<{ id: string; error: string }>;
}

export interface SyncStats {
  isOnline: boolean;
  isSyncing: boolean;
  pendingItems: number;
  lastSyncTime?: number;
  lastError?: string;
  retryCount?: number;
  results?: SyncResult[];
}

/**
 * Sync Service untuk manage sinkronisasi data
 */
class SyncService {
  private isSyncing = false;
  private lastSyncTime: number | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicSyncRunning = false;
  private syncIntervalMs = 30000; // Sync setiap 30 detik
  private retryBaseMs = 30000;
  private maxRetries = 5;
  private retryCount = 0;
  private lastError: string | undefined;
  private syncListeners: Set<(stats: SyncStats) => void> = new Set();
  private currentSyncPromise: Promise<SyncResult[]> | null = null;
  private tableSyncPromises = new Map<TableName, Promise<SyncResult>>();
  private realtimeChannel: any = null;

  constructor() {
    // 🔴 GUARD: Jika Supabase tidak dikonfigurasi, jangan mulai sync sama sekali
    // Mencegah error backend dari placeholder URL & request yang tidak perlu
    if (!isPostgresConfigured) {
      console.log('ℹ️ [SyncService]: Supabase tidak dikonfigurasi — sinkronisasi cloud dinonaktifkan.');
      return;
    }

    // Subscribe ke offline detector
    offlineDetector.subscribe((isOnline) => {
      if (isOnline) {
        console.log('🔄 Device online, starting sync...');
        this.startRealtimeSync();
        this.startPeriodicSync();
      } else {
        console.log('⏸️ Device offline, pausing sync...');
        this.stopRealtimeSync();
        this.stopPeriodicSync();
      }
    });

    // 🔴 NON-BLOCKING: Tunda sync pertama agar tidak memblokir render awal aplikasi
    // SyncService.sync() memproses 12 tabel secara berurutan ke Supabase — sangat berat
    // saat startup. Delay 3 detik memberi waktu UI untuk render terlebih dahulu.
    if (offlineDetector.getStatus()) {
      this.startRealtimeSync();
      setTimeout(() => {
        this.startPeriodicSync();
      }, 3000);
    }
  }

  private startRealtimeSync() {
    if (this.realtimeChannel) return;

    const channel = supabase.channel('posproz-all-tables');
    for (const table of offlineDB.SYNC_TABLES as readonly TableName[]) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        (payload: any) => {
          void this.handleRealtimeEvent(table, payload);
        },
      );
    }

    this.realtimeChannel = channel;
    channel.subscribe((status: string) => {
      if (status === 'SUBSCRIBED') {
        console.log('🟢 [Realtime]: Sinkronisasi realtime Supabase aktif.');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        console.error(`🔴 [Realtime]: Status kanal ${status}. Pull berkala tetap menjadi fallback.`);
      }
    });
  }

  private stopRealtimeSync() {
    if (!this.realtimeChannel) return;
    void supabase.removeChannel(this.realtimeChannel);
    this.realtimeChannel = null;
  }

  private async handleRealtimeEvent(table: TableName, payload: any) {
    try {
      if (payload.eventType === 'DELETE') {
        const id = payload.old?.id ?? payload.old_record?.id;
        if (!id) return;
        const localItem = await (offlineDB as any)[table].get(id);
        if (
          localItem?.sync_status === 'created'
          || localItem?.sync_status === 'updated'
          || localItem?.sync_status === 'deleted'
        ) {
          return;
        }
        await (offlineDB as any)[table].delete(id);
        return;
      }

      const item = payload.new;
      if (!item?.id) return;
      const localItem = await (offlineDB as any)[table].get(item.id);
      if (
        localItem?.sync_status === 'created'
        || localItem?.sync_status === 'updated'
        || localItem?.sync_status === 'deleted'
      ) {
        return;
      }

      const localData = this.mapFromPostgres(table, item);
      this.normalizePulledTimestamps(localData);
      localData.sync_status = 'synced';
      await (offlineDB as any)[table].put(localData as any);
      this.notifySyncListeners();
    } catch (error) {
      console.error(`[Realtime] Gagal menerapkan ${table}:`, error);
    }
  }

  private normalizePulledTimestamps(localData: any) {
    if (localData.updated_at) localData.updated_at = new Date(localData.updated_at).getTime();
    if (localData.created_at) localData.created_at = new Date(localData.created_at).getTime();
    if (localData.synced_at) localData.synced_at = new Date(localData.synced_at).getTime();
  }

  /**
   * Subscribe ke sync status updates
   */
  subscribe(callback: (stats: SyncStats) => void): () => void {
    this.syncListeners.add(callback);
    return () => this.syncListeners.delete(callback);
  }

  /**
   * Notify sync listeners
   */
  private notifySyncListeners() {
    this.broadcastStats();
  }

  /**
   * Broadcast current sync stats
   */
  private async broadcastStats() {
    const stats = await this.getSyncStats();
    this.syncListeners.forEach((callback) => {
      try {
        callback(stats);
      } catch (error) {
        console.error('Error in sync listener:', error);
      }
    });
  }

  /**
   * Get current sync statistics
   */
  async getSyncStats(): Promise<SyncStats> {
    const stats = await offlineDB.getSyncStats();
    return {
      isOnline: offlineDetector.getStatus(),
      isSyncing: this.isSyncing,
      pendingItems: stats.total,
      lastSyncTime: this.lastSyncTime || undefined,
      lastError: this.lastError,
      retryCount: this.retryCount,
    };
  }

  /**
   * Start periodic sync
   */
  private startPeriodicSync() {
    if (this.syncTimer || this.periodicSyncRunning) return;
    this.periodicSyncRunning = true;
    void this.runPeriodicSync();
  }

  private schedulePeriodicSync(delay = this.syncIntervalMs) {
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      if (this.periodicSyncRunning) return;
      this.periodicSyncRunning = true;
      void this.runPeriodicSync();
    }, delay);
  }

  private async runPeriodicSync() {
    try {
      const results = await this.sync();
      const failed = results.some((result) => result.failed > 0 || result.errors.length > 0);
      if (failed) {
        const error = results
          .flatMap((result) => result.errors)
          .map((item) => item.error)
          .filter(Boolean)
          .join('; ');
        this.handleSyncFailure(error || 'Sinkronisasi memiliki item gagal');
        return;
      }
      this.retryCount = 0;
      this.lastError = undefined;
      this.notifySyncListeners();
      this.schedulePeriodicSync();
    } catch (error) {
      this.handleSyncFailure(error);
    } finally {
      this.periodicSyncRunning = false;
    }
  }

  private handleSyncFailure(error: unknown) {
    this.retryCount++;
    this.lastError = error instanceof Error ? error.message : String(error);
    console.error('Sinkronisasi gagal:', this.lastError);
    this.notifySyncListeners();

    if (this.retryCount >= this.maxRetries) {
      this.lastError = `Sinkronisasi gagal setelah ${this.maxRetries} percobaan: ${this.lastError}`;
      this.retryCount = 0;
      this.notifySyncListeners();
      this.schedulePeriodicSync();
      return;
    }

    const retryDelay = Math.min(
      this.retryBaseMs * (2 ** (this.retryCount - 1)),
      15 * 60 * 1000,
    );
    this.schedulePeriodicSync(retryDelay);
  }

  /**
   * Reset siklus retry secara manual dan jalankan sinkronisasi dari awal.
   */
  public resetPeriodicSyncRetry() {
    this.retryCount = 0;
    this.lastError = undefined;
    this.stopPeriodicSync();
    this.notifySyncListeners();
    this.startPeriodicSync();
  }

  /**
   * Stop periodic sync
   */
  private stopPeriodicSync() {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
  }

  /**
   * Main sync function - sync semua tables
   */
  async sync(): Promise<SyncResult[]> {
    // 🔴 GUARD: Jangan sync jika Supabase tidak dikonfigurasi
    if (!isPostgresConfigured) {
      return [];
    }

    if (!offlineDetector.getStatus()) {
      console.warn('⚠️ Device offline, cannot sync');
      return [];
    }

    if (this.currentSyncPromise) return this.currentSyncPromise;

    this.currentSyncPromise = this.runSync();
    try {
      return await this.currentSyncPromise;
    } finally {
      this.currentSyncPromise = null;
    }
  }

  private async runSync(): Promise<SyncResult[]> {
    if (this.isSyncing) return [];

    this.isSyncing = true;
    this.notifySyncListeners();

    try {
      const tables: TableName[] = [...offlineDB.SYNC_TABLES];
      const results: SyncResult[] = [];

      for (const table of tables) {
        try {
          const result = await this.syncTable(table);
          await this.pullFromSupabase(table);
          results.push(result);
          console.log(`✅ ${table}: ${result.successful}/${result.total} synced`);
        } catch (error) {
          console.error(`❌ Error syncing ${table}:`, error);
          results.push({
            table,
            total: 0,
            successful: 0,
            failed: 0,
            errors: [{ id: '', error: String(error) }],
          });
        }
      }

      this.lastSyncTime = Date.now();
      this.notifySyncListeners();

      return results;
    } finally {
      this.isSyncing = false;
      this.notifySyncListeners();
    }
  }

  /**
   * Sync single table
   */
  private async syncTable(table: TableName): Promise<SyncResult> {
    const pendingData = await offlineDB.getPendingSyncData(table);

    if (pendingData.length === 0) {
      return { table, total: 0, successful: 0, failed: 0, errors: [] };
    }

    const errors: Array<{ id: string; error: string }> = [];
    let successful = 0;

    // Process each item
    for (const item of pendingData) {
      try {
        const syncStatus = item.sync_status as SyncStatus;

        if (syncStatus === 'deleted') {
          // Handle delete
          await this.deleteFromSupabase(table, item.id);
          // 🔴 BUG FIX: hapus fisik tombstone dari Dexie setelah sukses dihapus di
          // server — sebelumnya record hanya berubah status jadi 'synced' sehingga
          // data terhapus tetap muncul selamanya di query getAll() lokal.
          try {
            await (offlineDB as any)[table].delete(item.id);
          } catch (deleteError) {
            console.error(`⚠️ Gagal menghapus tombstone ${table}/${item.id} dari lokal DB:`, deleteError);
            // Server deletion succeeded. Keep the sync out of the pending retry queue,
            // while the stale local row can be reconciled/filtered by local consumers.
            try {
              await offlineDB.markAsSynced(table, item.id);
            } catch (markSyncedError) {
              console.error(`Gagal menandai tombstone ${table}/${item.id} sebagai synced:`, markSyncedError);
              throw markSyncedError;
            }
          }
        } else {
          // Handle create/update via upsert
          await this.upsertToSupabase(table, item);

          // Mark as synced
          await offlineDB.markAsSynced(table, item.id);
        }
        successful++;
      } catch (error) {
        console.error(`Error syncing ${table} item ${item.id}:`, error);
        errors.push({
          id: item.id,
          error: String(error),
        });
      }
    }

    return {
      table,
      total: pendingData.length,
      successful,
      failed: errors.length,
      errors,
    };
  }

  /**
   * Upsert data ke Supabase menggunakan .upsert()
   * Upsert akan INSERT jika id tidak ada, atau UPDATE jika id sudah ada
   */
  private async upsertToSupabase(table: TableName, item: any) {
    // Siapkan data untuk upsert
    let dataToUpsert = { ...item };
    delete dataToUpsert.sync_status; // Jangan kirim sync_status ke server

    // Map camelCase local fields -> snake_case Supabase columns
    dataToUpsert = table === 'products'
      ? this.mapProductToPostgres(dataToUpsert)
      : this.mapEntityToPostgres(table, dataToUpsert);

    // 🔴 FIX SYNC TRANSAKSI: buang flag lokal-only yang TIDAK punya kolom di
    // tabel PostgreSQL mana pun. Sebelumnya `is_synced` lolos ke payload upsert
    // sehingga Supabase menolak ("column is_synced ... does not exist") dan semua
    // transaksi macet selamanya di antrean sync — tampak seperti "tidak tersinkron".
    delete dataToUpsert.is_synced;

    // 🏬 Multi-cabang BYOK: karena beberapa FASADE tulis lokal (mis. sales/products)
    // kerap menimpa record Dexie hasil enqueueUpsert sehingga `branch_id` hilang,
    // pastikan selalu diisi ulang di sini agar baris cloud tetap diberi tag cabang.
    if (!dataToUpsert.branch_id) dataToUpsert.branch_id = getBranchId() || '';

    // 🔴 Normalisasi server metadata — dilakukan SEBELUM sanitize agar
    // sanitizeForServer tetap menjadi gerbang final. Dengan begini, kolom yang
    // tidak ada di whitelist tabel (mis. `updated_at`/`synced_at` pada `restocks`
    // / `returs` yang memang tak punya kolomnya) akan otomatis terbuang, sehingga
    // tidak pernah menimbulkan error "column ... does not exist".
    if (dataToUpsert.updated_at) {
      dataToUpsert.updated_at = new Date(dataToUpsert.updated_at).toISOString();
    } else {
      dataToUpsert.updated_at = new Date().toISOString();
    }
    if (dataToUpsert.created_at) {
      dataToUpsert.created_at = new Date(dataToUpsert.created_at).toISOString();
    }
    dataToUpsert.synced_at = new Date().toISOString();

    // 🏪 Katalog bersama multi-cabang: sebelum upsert produk, baca branch_data
    // yang sudah ada di cloud lalu merge entri cabang aktif — sehingga push
    // cabang A memperbarui HANYA bagian miliknya, data cabang B tetap utuh.
    if (table === 'products' && dataToUpsert.branch_data && typeof dataToUpsert.branch_data === 'object') {
      const bid = dataToUpsert.branch_id || getBranchId();
      const validBid = typeof bid === 'string' && bid.trim().length > 0 ? bid.trim() : 'default';
      dataToUpsert.branch_id = validBid;
      try {
        const { data: existing } = await supabase
          .from('products')
          .select('branch_data')
          .eq('id', dataToUpsert.id)
          .maybeSingle();
        const prev = existing?.branch_data && typeof existing.branch_data === 'object' ? existing.branch_data : {};
        dataToUpsert.branch_data = { ...prev, [validBid]: { ...dataToUpsert.branch_data } };
      } catch (e) {
        console.error('Gagal merge branch_data produk (kirim apa adanya):', e);
      }
    }

    // 🔴 GERBANG FINAL: hanya kirim kolom ada di daftar whitelist TABLE_COLUMNS
    // & ubah nilai timestamp milidetik (ms epoch) → ISO8601. Ini menjamin tidak
    // ada satupun kolom "phantom" pernah dikirim ke Supabase — penyebab utama
    // item sync macet selamanya (kasus semula: sales.is_synced).
    dataToUpsert = this.sanitizeForServer(table, dataToUpsert);

    const { error } = await supabase
      .from(table)
      .upsert(dataToUpsert, {
        onConflict: 'id', // Gununakan id sebagai unique constraint
      });

    if (error) {
      throw new Error(`Supabase upsert error: ${error.message}`);
    }
  }

  /**
   * Map camelCase product fields from local Dexie to snake_case Supabase columns.
   * Hanya kirim field yang valid untuk menghindari 400 Bad Request.
   */
  private mapProductToPostgres(product: any): any {
    const data: any = {
      id: product.id,
      name: product.name,
      updated_at: new Date()
    };
    // Identitas bersama antar-cabang: id, nama, SKU/barcode.
    if (product.sku) data.sku = product.sku;
    if (product.barcode) data.barcode = product.barcode;
    if (product.created_at) data.created_at = new Date(product.created_at).toISOString();
    // Field operasional (harga, stok, supplier, dll.) dikemas per-cabang di
    // branch_data — merge dengan cabang lain dilakukan di upsertToSupabase
    // agar push cabang A tidak menghapus data cabang B.
    const branchData: any = {};
    const branchFields = [
      'category', 'priceRetail', 'priceWholesale', 'priceCost', 'stock',
      'stockDamaged', 'min_stock', 'supplierId', 'supplierName', 'description', 'image_url'
    ];
    for (const f of branchFields) {
      if (product[f] !== undefined && product[f] !== null) branchData[f] = product[f];
    }
    data.branch_data = branchData;
    return data;
  }

  private mapProductFromPostgres(product: any): any {
    // Ambil data operasional milik cabang aktif dari branch_data;
    // jika belum ada (produk belum pernah di-push cabang ini), jatuh
    // ke nilai kolom bersama sebagai fallback.
    const bid = getBranchId() || 'default';
    const bdRoot = product.branch_data && typeof product.branch_data === 'object' ? product.branch_data : {};
    const overlay = bdRoot[bid] && typeof bdRoot[bid] === 'object' ? bdRoot[bid] : {};
    const pick = (k: string, fallback: any) => (overlay[k] !== undefined && overlay[k] !== null ? overlay[k] : fallback);
    const mapped: any = {
      ...product,
      category: pick('category', product.category ?? 'Umum'),
      priceRetail: Number(pick('priceRetail', product.price_retail ?? product.priceRetail ?? 0)),
      priceWholesale: Number(pick('priceWholesale', product.price_wholesale ?? product.priceWholesale ?? 0)),
      priceCost: Number(pick('priceCost', product.price_cost ?? product.priceCost ?? 0)),
      stock: Number(pick('stock', product.stock ?? 0)),
      stockDamaged: Number(pick('stockDamaged', product.stock_damaged ?? product.stockDamaged ?? 0)),
      min_stock: Number(pick('min_stock', product.min_stock ?? 0)),
      supplierId: pick('supplierId', product.supplier_id ?? product.supplierId ?? ''),
      supplierName: pick('supplierName', product.supplier_name ?? product.supplierName ?? ''),
      description: pick('description', product.description ?? ''),
      image_url: pick('image_url', product.image_url ?? ''),
    };
    // branch_data (berisi data cabang lain) tidak di-cache ke Dexie lokal — lean.
    delete mapped.branch_data;
    return mapped;
  }

  private mapEntityToPostgres(table: TableName, item: any): any {
    const data = { ...item };
    const fieldMaps: Partial<Record<TableName, Record<string, string>>> = {
      customers: { totalSpent: 'total_spent', totalTransactions: 'total_transactions', lastTransaction: 'last_transaction' },
      suppliers: { contactPerson: 'contact_person', productCount: 'product_count', totalPurchases: 'total_purchases' },
      transactions: { transactionType: 'transaction_type', transactionDate: 'transaction_date', customerId: 'customer_id', supplierId: 'supplier_id', totalAmount: 'total_amount', paidAmount: 'paid_amount', paymentMethod: 'payment_method', isDraft: 'is_draft', isDeleted: 'is_deleted' },
      restocks: { productId: 'product_id', productName: 'product_name', productSku: 'product_sku', priceBuy: 'price_buy', totalCost: 'total_cost', stockBefore: 'stock_before', stockAfter: 'stock_after', supplierId: 'supplier_id', supplierName: 'supplier_name', invoiceNumber: 'invoice_number', restockDate: 'restock_date' },
      returs: { productId: 'product_id', productName: 'product_name', productSku: 'product_sku', totalRefund: 'total_refund', customerName: 'customer_name', transactionId: 'transaction_id', supplierName: 'supplier_name', supplierId: 'supplier_id', invoiceNumber: 'invoice_number', returDate: 'retur_date' },
      debts: { customerId: 'customer_id', customerName: 'customer_name', supplierId: 'supplier_id', supplierName: 'supplier_name', paidAmount: 'paid_amount', dueDate: 'due_date' },
      discounts: { minPurchase: 'min_purchase', maxDiscount: 'max_discount', isActive: 'is_active', usageLimit: 'usage_limit', usageCount: 'usage_count', validFrom: 'valid_from', validUntil: 'valid_until' },
      users: { isActive: 'is_active' },
      sales: { customerName: 'customer_name', paymentMethod: 'payment_method', paidAmount: 'paid_amount', discountAmount: 'discount_amount' },
    };

    for (const [localKey, serverKey] of Object.entries(fieldMaps[table] || {})) {
      if (data[localKey] !== undefined && data[serverKey] === undefined) {
        data[serverKey] = data[localKey];
      }
      delete data[localKey];
    }
    return data;
  }

  /**
   * Delete data dari Supabase
   */
  private async deleteFromSupabase(table: TableName, id: string) {
    // ☁️ Data cloud adalah satu kesatuan bersama antar-cabang — id bersifat global,
    // jadi hapus murni berdasarkan id tanpa filter branch.
    const { error } = await supabase.from(table).delete().eq('id', id);

    if (error) {
      throw new Error(`Supabase delete error: ${error.message}`);
    }
  }

  /**
   * Manual sync trigger (untuk button atau testing)
   */
  async syncNow(): Promise<SyncResult[]> {
    return this.sync();
  }

  /**
   * Sync specific table only
   */
  async syncTableOnly(table: TableName): Promise<SyncResult> {
    // 🔴 GUARD: Jangan sync jika Supabase tidak dikonfigurasi
    if (!isPostgresConfigured) {
      return { table, total: 0, successful: 0, failed: 0, errors: [] };
    }

    if (!offlineDetector.getStatus()) {
      throw new Error('Device offline');
    }
    const running = this.tableSyncPromises.get(table);
    if (running) return running;

    const promise = this.syncTable(table);
    this.tableSyncPromises.set(table, promise);
    try {
      return await promise;
    } finally {
      this.tableSyncPromises.delete(table);
    }
  }

  /**
   * Pull data dari Supabase ke IndexedDB (untuk sync dari server).
   * Mengembalikan jumlah item yang berhasil ditulis ke lokal (0 jika guard aktif).
   */
  async pullFromSupabase(table: TableName): Promise<number> {
    // 🔴 GUARD: Jangan pull jika Supabase tidak dikonfigurasi
    if (!isPostgresConfigured) {
      return 0;
    }

    if (!offlineDetector.getStatus()) {
      console.warn('⚠️ Device offline, cannot pull from server');
      return 0;
    }

    try {
      // Gunakan keyset pagination agar pagination tidak bergeser saat offset
      // mendekati/melampaui limit baris Supabase pada tabel besar.
      const PAGE_SIZE = 1000;
      let pulledCount = 0;
      let cursor: string | null = null;
      let serverCount: number | null = null;
      const remoteIds = new Set<string>();

      while (true) {
        let query = supabase
          .from(table)
          .select('*', { count: 'exact' })
          .order('id', { ascending: true })
          .limit(PAGE_SIZE);
        if (cursor) query = query.gt('id', cursor);

        const { data, error, count } = await query;

        if (error) throw error;
        if (!data?.length) break;
        if (serverCount === null) {
          serverCount = count;
          console.log(`[Sync] ${table}: Supabase dapat diakses ${serverCount ?? 'tanpa count'} baris.`);
        }

        for (const item of data) {
          remoteIds.add(item.id);
          const localItem = await offlineDB[table].get(item.id);
          const localSyncStatus = localItem?.sync_status as SyncStatus | undefined;
          if (localSyncStatus === 'created' || localSyncStatus === 'updated' || localSyncStatus === 'deleted') {
            continue;
          }

          const localData = this.mapFromPostgres(table, item);
          this.normalizePulledTimestamps(localData);

          // Ensure sync_status is synced
          localData.sync_status = 'synced';

          await offlineDB[table].put(localData as any);
          pulledCount += 1;
        }

        const lastItem = data[data.length - 1];
        const lastItemId = lastItem?.id;
        const nextCursor = typeof lastItemId === 'string' || typeof lastItemId === 'number'
          ? String(lastItemId).trim()
          : '';
        if (!nextCursor) break;
        if (nextCursor === cursor) break;
        cursor = nextCursor;
        if (data.length < PAGE_SIZE) break;
      }

      const localItems = await offlineDB[table].toArray();
      for (const localItem of localItems) {
        if (
          localItem.sync_status !== 'created'
          && localItem.sync_status !== 'updated'
          && localItem.sync_status !== 'deleted'
          && !remoteIds.has(localItem.id)
        ) {
          await offlineDB[table].delete(localItem.id);
        }
      }

      console.log(`✅ Pulled ${pulledCount} items from ${table}; lokal ${localItems.length} setelah rekonsiliasi.`);
      return pulledCount;
    } catch (error) {
      console.error(`❌ Error pulling from ${table}:`, error);
      throw error;
    }
  }

  /**
   * Tarik seluruh tabel sinkronisasi dari Supabase ke perangkat ini.
   * Data lokal yang masih pending (created/updated/deleted) tidak akan ditimpa,
   * sehingga aman dijalankan dari UI oleh admin/super_admin.
   */
  async pullAllFromSupabase(): Promise<{ table: TableName; count: number; error?: string }[]> {
    const results: { table: TableName; count: number; error?: string }[] = [];
    for (const table of offlineDB.SYNC_TABLES as readonly TableName[]) {
      try {
        const count = await this.pullFromSupabase(table);
        results.push({ table, count });
      } catch (error) {
        console.error(`Gagal menarik tabel ${table}:`, error);
        results.push({ table, count: 0, error: String(error) });
      }
    }
    return results;
  }

  /**
   * Clear all pending syncs
   */
  async clearPendingSyncs() {
    // Pending records are retained until the server acknowledges them.
    this.notifySyncListeners();
  }

   /**
    * WHITELIST SINKS - kolom yang SAH di Supabase per tabel.
    * Sumber kebenaran: supabase-schema-lengkap.sql. sanitizeForServer pakai
    * ini sebagai gerbang final: kolom di luar daftar (termasuk sync_status /
    * is_synced / is_deleted) TIDAK pernah dikirim, mencegah error
    * "column ... does not exist" yang menyekap sync selamanya.
    */
   private static readonly TABLE_COLUMNS: Record<TableName, string[]> = {
     products:      ['id', 'branch_id', 'name', 'sku', 'barcode', 'branch_data', 'category', 'price_retail', 'price_wholesale', 'price_cost', 'stock', 'stock_damaged', 'min_stock', 'description', 'image_url', 'supplier_id', 'supplier_name', 'created_at', 'updated_at', 'synced_at'],
     categories:    ['id', 'branch_id', 'name', 'created_at', 'updated_at'],
     customers:     ['id', 'branch_id', 'name', 'phone', 'email', 'address', 'city', 'postal_code', 'credit_limit', 'credit_used', 'total_spent', 'total_transactions', 'last_transaction', 'notes', 'created_at', 'updated_at'],
     suppliers:     ['id', 'branch_id', 'name', 'phone', 'email', 'address', 'city', 'contact_person', 'npwp', 'is_active', 'notes', 'product_count', 'total_purchases', 'created_at', 'updated_at'],
     transactions:  ['id', 'branch_id', 'transaction_type', 'transaction_date', 'customer_id', 'supplier_id', 'items', 'total_amount', 'paid_amount', 'payment_method', 'notes', 'cashier_id', 'is_draft', 'created_at', 'updated_at', 'synced_at'],
     restocks:      ['id', 'branch_id', 'product_id', 'product_name', 'product_sku', 'qty', 'price_buy', 'total_cost', 'stock_before', 'stock_after', 'supplier_id', 'supplier_name', 'invoice_number', 'notes', 'restock_date', 'created_at'],
     returs:        ['id', 'branch_id', 'type', 'product_id', 'product_name', 'product_sku', 'qty', 'price', 'total_refund', 'condition', 'reason', 'customer_name', 'transaction_id', 'supplier_name', 'supplier_id', 'invoice_number', 'notes', 'retur_date', 'created_at'],
     debts:         ['id', 'branch_id', 'type', 'customer_id', 'customer_name', 'supplier_id', 'supplier_name', 'amount', 'paid_amount', 'description', 'due_date', 'status', 'created_at', 'updated_at'],
     discounts:     ['id', 'branch_id', 'code', 'name', 'type', 'value', 'min_purchase', 'max_discount', 'is_active', 'usage_limit', 'usage_count', 'valid_from', 'valid_until', 'created_at', 'updated_at'],
     expenses:      ['id', 'branch_id', 'name', 'amount', 'category', 'date', 'notes', 'created_at', 'updated_at'],
     users:         ['id', 'branch_id', 'username', 'password', 'name', 'role', 'is_active', 'created_at', 'updated_at'],
     sales:         ['id', 'branch_id', 'total', 'subtotal', 'discount_amount', 'items', 'customer_name', 'payment_method', 'paid_amount', 'created_at', 'updated_at'],
   };

   /** Kolom bertipe TIMESTAMPTZ - nilai milidetik (number) dikonversi ke ISO8601 */
   private static readonly TIMESTAMP_FIELDS = new Set([
     'transaction_date', 'due_date', 'valid_from', 'valid_until',
     'last_transaction', 'date', 'created_at', 'updated_at', 'synced_at',
     'restock_date', 'retur_date',
   ]);

  /**
   * Saringan akhir sebelum kirim ke Supabase:
   * 1. Buang field yang tidak ada di whitelist kolom tabel.
   * 2. Konversi tanggal milidetik (ms epoch) → ISO8601 string.
   */
  private sanitizeForServer(table: TableName, data: Record<string, any>): Record<string, any> {
    const allowed = SyncService.TABLE_COLUMNS[table];
    if (!allowed) return data;
    const allowedSet = new Set(allowed);
    const out: Record<string, any> = {};
    for (const key of Object.keys(data)) {
      if (!allowedSet.has(key)) continue;
      let value = data[key];
      if (value !== null && typeof value === 'number' && SyncService.TIMESTAMP_FIELDS.has(key)) {
        try { value = new Date(value).toISOString(); } catch { /* biarkan nilai apa adanya */ }
      }
      out[key] = value;
    }
    return out;
  }

  private mapFromPostgres(table: TableName, item: any): any {
    if (table === 'products') return this.mapProductFromPostgres(item);
    const fieldMaps: Partial<Record<TableName, Record<string, string>>> = {
      customers: { total_spent: 'totalSpent', total_transactions: 'totalTransactions', last_transaction: 'lastTransaction' },
      suppliers: { contact_person: 'contactPerson', product_count: 'productCount', total_purchases: 'totalPurchases' },
      transactions: { transaction_type: 'transactionType', transaction_date: 'transactionDate', customer_id: 'customerId', supplier_id: 'supplierId', total_amount: 'totalAmount', paid_amount: 'paidAmount', payment_method: 'paymentMethod', is_draft: 'isDraft', is_deleted: 'isDeleted' },
      restocks: { product_id: 'productId', product_name: 'productName', product_sku: 'productSku', price_buy: 'priceBuy', total_cost: 'totalCost', stock_before: 'stockBefore', stock_after: 'stockAfter', supplier_id: 'supplierId', supplier_name: 'supplierName', invoice_number: 'invoiceNumber' },
      returs: { product_id: 'productId', product_name: 'productName', product_sku: 'productSku', total_refund: 'totalRefund', customer_name: 'customerName', transaction_id: 'transactionId', supplier_name: 'supplierName', supplier_id: 'supplierId', invoice_number: 'invoiceNumber' },
      debts: { customer_id: 'customerId', customer_name: 'customerName', supplier_id: 'supplierId', supplier_name: 'supplierName', paid_amount: 'paidAmount', due_date: 'dueDate' },
      discounts: { min_purchase: 'minPurchase', max_discount: 'maxDiscount', is_active: 'isActive', usage_limit: 'usageLimit', usage_count: 'usageCount', valid_from: 'validFrom', valid_until: 'validUntil' },
      users: { is_active: 'isActive' },
      sales: { customer_name: 'customerName', payment_method: 'paymentMethod', paid_amount: 'paidAmount', discount_amount: 'discountAmount' },
    };

    const localData = { ...item };
    for (const [serverKey, localKey] of Object.entries(fieldMaps[table] || {})) {
      if (localData[serverKey] !== undefined) localData[localKey] = localData[serverKey];
      delete localData[serverKey];
    }
    return localData;
  }

  /**
   * Cleanup
   */
  destroy() {
    this.stopPeriodicSync();
    this.stopRealtimeSync();
    this.syncListeners.clear();
  }
}

// Export singleton instance
export const syncService = new SyncService();
