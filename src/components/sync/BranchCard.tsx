/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * 🏬 BranchCard — atur branch_id aktif untuk perangkat ini (multi-cabang BYOK).
 * Penyimpanan lokal (localStorage via lib/branch) → aplikasi tetap offline-first
 * penuh; nilai hanya dipakai saat sinkronisasi cloud.
 */

import React, { useState } from 'react';
import { Store } from 'lucide-react';
import { getBranchId, setBranchId } from '@/lib/branch';

export const BranchCard: React.FC<{ className?: string }> = ({ className }) => {
  const [branchId, setBranch] = useState<string>(getBranchId());
  const [saved, setSaved] = useState(false);

  const handleSave = () => {
    setBranchId(branchId.trim());
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className={`bg-white p-6 rounded-[24px] border border-slate-100 shadow-sm ${className || ''}`}>
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 bg-indigo-50 rounded-xl flex items-center justify-center text-indigo-600">
          <Store size={18} />
        </div>
        <div>
          <h3 className="font-black text-slate-800">Cabang (Branch)</h3>
          <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">ID cabang untuk perangkat ini</p>
        </div>
      </div>

      <p className="text-xs text-slate-500 mb-3">
        Diisi saat multi-cabang aktif. Setiap perangkat memakai <b>URL + anon key yang sama</b>;
        data dipisahkan per cabang memakai ID ini saat sinkronisasi ke Supabase.
        Kosongkan untuk mode toko tunggal.
      </p>

      <div className="flex gap-2">
        <input
          type="text"
          value={branchId}
          onChange={(e) => setBranch(e.target.value)}
          placeholder="Contoh: cabang-utama"
          className="flex-1 px-4 py-3 bg-slate-50 border border-slate-100 rounded-2xl focus:ring-2 focus:ring-indigo-400 outline-none text-sm font-bold text-slate-700"
        />
        <button
          onClick={handleSave}
          className="px-5 py-3 bg-indigo-600 text-white rounded-2xl font-black text-sm hover:bg-indigo-700 transition-all active:scale-95"
        >
          {saved ? 'Tersimpan ✓' : 'Simpan'}
        </button>
      </div>
    </div>
  );
};

export default BranchCard;