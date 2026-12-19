-- Posproz — MIGRASI MULTI-CABANG (BYOK, offline-first)
-- ============================================================
-- SKENARIO: Satu project Supabase (URL + anon key SAMA untuk semua
-- cabang). Pemisahan data antar cabang dilakukan via kolom branch_id
-- yang diisi & difilter secara manual di layer aplikasi (bukan RLS
-- berbasis auth.uid, agar tetap BYOK & tanpa login cloud tambahan).
--
-- File ini IDEMPOTEN & ADDITIF — aman dijalankan ulang, dan memakai
-- ALTER ... IF NOT EXISTS agar tidak merusak skema yang sudah ada.
-- ============================================================

-- ------------------------------------------------------------
-- 1. TABEL MASTER CABANG
-- ------------------------------------------------------------

-- branches: daftar cabang pusat
CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  location TEXT DEFAULT '',
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- user_branches: relasi user -> cabang yang boleh diakses
CREATE TABLE IF NOT EXISTS user_branches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  role TEXT DEFAULT 'admin',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uq_user_branch UNIQUE (user_id, branch_id)
);

-- devices: pendaftaran perangkat/PC (opsional, untuk audit sinkronisasi)
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  name TEXT DEFAULT '',
  device_code TEXT DEFAULT '',
  last_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- sync_logs: jejak audit sinkronisasi (opsional)
CREATE TABLE IF NOT EXISTS sync_logs (
  id TEXT PRIMARY KEY,
  branch_id TEXT DEFAULT '',
  device_id TEXT DEFAULT '',
  table_name TEXT DEFAULT '',
  action TEXT DEFAULT '',
  synced_at TIMESTAMPTZ DEFAULT NOW()
);

-- ------------------------------------------------------------
-- 2. TAMBAH KOLOM branch_id KE SEMUA TABEL DATA
--    Idempotent — aman untuk database lama yang belum punya kolom
-- ------------------------------------------------------------
ALTER TABLE products    ADD COLUMN IF NOT EXISTS branch_id TEXT DEFAULT '';
ALTER TABLE categories  ADD COLUMN IF NOT EXISTS branch_id TEXT DEFAULT '';
ALTER TABLE customers   ADD COLUMN IF NOT EXISTS branch_id TEXT DEFAULT '';
ALTER TABLE suppliers   ADD COLUMN IF NOT EXISTS branch_id TEXT DEFAULT '';
ALTER TABLE debts       ADD COLUMN IF NOT EXISTS branch_id TEXT DEFAULT '';
ALTER TABLE discounts   ADD COLUMN IF NOT EXISTS branch_id TEXT DEFAULT '';
ALTER TABLE restocks    ADD COLUMN IF NOT EXISTS branch_id TEXT DEFAULT '';
ALTER TABLE returs      ADD COLUMN IF NOT EXISTS branch_id TEXT DEFAULT '';
ALTER TABLE expenses    ADD COLUMN IF NOT EXISTS branch_id TEXT DEFAULT '';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS branch_id TEXT DEFAULT '';
ALTER TABLE sales       ADD COLUMN IF NOT EXISTS branch_id TEXT DEFAULT '';
ALTER TABLE users       ADD COLUMN IF NOT EXISTS branch_id TEXT DEFAULT '';

-- ------------------------------------------------------------
-- 3. TAMBAH KOLOM DATA-LOSS YANG SEBELUMNYA HILANG SAAT SYNC
--    (customers/suppliers + restock_date/retur_date)
-- ------------------------------------------------------------
ALTER TABLE customers ADD COLUMN IF NOT EXISTS email TEXT DEFAULT '';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS city TEXT DEFAULT '';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS postal_code TEXT DEFAULT '';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS credit_limit NUMERIC DEFAULT 0;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS credit_used NUMERIC DEFAULT 0;

ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS email TEXT DEFAULT '';
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

ALTER TABLE restocks ADD COLUMN IF NOT EXISTS restock_date TIMESTAMPTZ;
ALTER TABLE returs   ADD COLUMN IF NOT EXISTS retur_date TIMESTAMPTZ;

-- ------------------------------------------------------------
-- 4. INDEX UNTUK FILTER CABANG
-- ------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_products_branch      ON products(branch_id);
CREATE INDEX IF NOT EXISTS idx_sales_branch         ON sales(branch_id);
CREATE INDEX IF NOT EXISTS idx_customers_branch     ON customers(branch_id);
CREATE INDEX IF NOT EXISTS idx_suppliers_branch     ON suppliers(branch_id);
CREATE INDEX IF NOT EXISTS idx_transactions_branch  ON transactions(branch_id);
CREATE INDEX IF NOT EXISTS idx_debts_branch         ON debts(branch_id);
CREATE INDEX IF NOT EXISTS idx_user_branches_branch ON user_branches(branch_id);

-- ============================================================
-- MIGRASI KATALOG BERSAMA (produk = 1 baris cloud, data operasional per-cabang)
-- Kolom utama (id, name, sku, barcode) = identitas bersama antar-cabang.
-- Harga, stok, supplier, dll. per cabang disimpan di branch_data JSONB.
-- ============================================================
ALTER TABLE products ADD COLUMN IF NOT EXISTS branch_data JSONB DEFAULT '{}'::jsonb;

-- ============================================================
-- CATATAN PENGGUNAAN (layer aplikasi, BUKAN di SQL ini):
-- 1. Simpan branch_id aktif per perangkat (mis. di localStorage/settings).
-- 2. Setiap create/update SISIPKAN branch_id = branch aktif.
-- 3. Setiap SELECT tambahkan .eq('branch_id', branchAktif).
-- 4. SyncService sudah memakai whitelist kolom; pastikan 'branch_id'
--    ditambahkan ke whitelist TABLE_COLUMNS tiap tabel di SyncService.ts.
-- ============================================================

-- ============================================================
-- REALTIME: aktifkan perubahan INSERT/UPDATE/DELETE untuk semua tabel
-- sinkronisasi aplikasi. Blok ini idempotent sehingga aman dijalankan
-- ulang pada project Supabase yang sudah memiliki tabel realtime.
-- ============================================================
DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'products', 'categories', 'customers', 'suppliers', 'transactions',
    'restocks', 'returs', 'debts', 'discounts', 'expenses', 'users', 'sales'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_tables
      WHERE schemaname = 'public' AND tablename = table_name
    ) AND NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = table_name
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', table_name);
    END IF;
  END LOOP;
END $$;
