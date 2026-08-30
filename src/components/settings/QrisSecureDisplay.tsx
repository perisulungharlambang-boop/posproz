/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { ShieldAlert, Loader2 } from 'lucide-react';
import { sha256Hex } from '@/lib/sha256';
import { waLink } from '@/lib/developerContact';
import qrisImage from '@/assets/Qrisposproz.jpg';

/**
 * Display QRIS Donasi dengan verifikasi integritas anti-tamper.
 *
 * Aset QRIS dibundel via Vite (bukan file publik yang bisa ditukar lewat URL)
 * dan diverifikasi SHA-256 + ukuran byte saat dirender. Jika file diganti
 * (misalnya dengan barcode/QRIS milik orang lain), verifikasi gagal dan
 * gambar DIBLOKIR — hanya peringatan tamper yang ditampilkan.
 */

// Sidik jari aset QRIS resmi Posproz (hasil hash dari file sumber asli)
const EXPECTED_SHA256 = 'd9b00bae3355bd7a14ac631e9f1c88669cceff4c3b1c3b70b4e1183dddfa5d80';
const EXPECTED_SIZE = 169403; // byte

type VerifyState = 'verifying' | 'valid' | 'tampered';

export default function QrisSecureDisplay() {
  const [state, setState] = useState<VerifyState>('verifying');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(qrisImage);
        if (!res.ok) throw new Error(`Aset QRIS gagal dimuat (HTTP ${res.status})`);
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.length !== EXPECTED_SIZE) throw new Error('Ukuran aset QRIS tidak cocok');
        const hex = sha256Hex(bytes);
        if (!cancelled) setState(hex === EXPECTED_SHA256 ? 'valid' : 'tampered');
      } catch (e) {
        console.error('Verifikasi integritas QRIS gagal:', e);
        if (!cancelled) setState('tampered');
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (state === 'verifying') {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-amber-600">
        <Loader2 size={28} className="animate-spin" />
        <span className="text-[10px] font-black uppercase tracking-widest">Memverifikasi QRIS…</span>
      </div>
    );
  }

  if (state === 'tampered') {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-red-600 p-4 text-center">
        <ShieldAlert size={36} />
        <span className="text-xs font-black uppercase tracking-widest">QRIS Tidak Terverifikasi</span>
        <span className="text-[10px] font-bold text-slate-500 leading-relaxed">
          Aset pembayaran telah diubah atau rusak. Jangan lakukan pembayaran ke kode ini.
        </span>
        <a
          href={waLink('Halo, tampilan QRIS Posproz saya menampilkan peringatan tidak terverifikasi.')}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 px-4 py-2 bg-green-500 hover:bg-green-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all active:scale-95 shadow-md shadow-green-100"
        >
          Hubungi Pengembang
        </a>
      </div>
    );
  }

  return (
    <img
      src={qrisImage}
      alt="QRIS Posproz"
      className="w-full h-full object-contain rounded-2xl border border-amber-200 bg-white shadow-inner"
    />
  );
}