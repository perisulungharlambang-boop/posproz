/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * MainLayout — Layout utama dengan navbar floating yang bisa disembunyikan
 * (klik area luar untuk menutup, tombol Menu untuk membuka kembali).
 * Posisi navbar (bawah/atas/kiri/kanan) dibaca dari store yang persisten
 * di localStorage; koordinat custom lama di-clamp agar selalu terlihat.
 */

import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, ShoppingCart, Package, History, Wallet, BarChart3, Store, Truck, Users, TrendingDown, Percent, LogOut, PackagePlus, RotateCcw, Menu } from 'lucide-react';
import StockAlert from '@/components/pos/StockAlert';
import { cn } from '@/lib/utils';
import { useSettingsStore } from '@/store/useSettingsStore';
import { indexdbUser } from '@/lib/indexdbUser';

const MainLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const storeName = useSettingsStore(state => state.storeInfo.name);
  const currentUser = indexdbUser.getCurrentUser();
  const [navCollapsed, setNavCollapsed] = useState(true);

  // 🔴 State posisi navbar dari store
  const navbar = useSettingsStore(state => state.navbar);

  const rawMenuItems = [
    { path: '/', icon: <LayoutDashboard />, label: 'Beranda', roles: ['admin', 'super_admin'], colorHex: '#6366F1', bgHex: '#6366F1', accentStyle: { backgroundColor: '#4f46e5', color: 'white' } },
    { path: '/pos', icon: <ShoppingCart />, label: 'Kasir', roles: ['admin', 'super_admin', 'kasir'], colorHex: '#10b981', bgHex: '#10b981', accentStyle: { backgroundColor: '#059669', color: 'white' } },
    { path: '/restock', icon: <PackagePlus />, label: 'Masuk', roles: ['admin', 'super_admin', 'gudang'], colorHex: '#0ea5e9', bgHex: '#0ea5e9', accentStyle: { backgroundColor: '#0284c7', color: 'white' } },
    { path: '/retur', icon: <RotateCcw />, label: 'Retur', roles: ['admin', 'super_admin', 'gudang'], colorHex: '#f43f5e', bgHex: '#f43f5e', accentStyle: { backgroundColor: '#e11d48', color: 'white' } },
    { path: '/inventory', icon: <Package />, label: 'Produk', roles: ['admin', 'super_admin', 'gudang'], colorHex: '#f59e0b', bgHex: '#f59e0b', accentStyle: { backgroundColor: '#d97706', color: 'white' } },
    { path: '/suppliers', icon: <Truck />, label: 'Supplier', roles: ['admin', 'super_admin', 'gudang'], colorHex: '#8b5cf6', bgHex: '#8b5cf6', accentStyle: { backgroundColor: '#7c3aed', color: 'white' } },
    { path: '/expenses', icon: <TrendingDown />, label: 'Biaya', roles: ['admin', 'super_admin'], colorHex: '#d946ef', bgHex: '#d946ef', accentStyle: { backgroundColor: '#c026d3', color: 'white' } },
    { path: '/discounts', icon: <Percent />, label: 'Diskon', roles: ['admin', 'super_admin'], colorHex: '#ec4899', bgHex: '#ec4899', accentStyle: { backgroundColor: '#db2777', color: 'white' } },
    { path: '/customers', icon: <Users />, label: 'Pelanggan', roles: ['admin', 'super_admin', 'kasir'], colorHex: '#14b8a6', bgHex: '#14b8a6', accentStyle: { backgroundColor: '#0d9488', color: 'white' } },
    { path: '/debts', icon: <Wallet />, label: 'Hutang', roles: ['admin', 'super_admin', 'kasir'], colorHex: '#3b82f6', bgHex: '#3b82f6', accentStyle: { backgroundColor: '#1d4ed8', color: 'white' } },
    { path: '/history', icon: <History />, label: 'Riwayat', roles: ['admin', 'super_admin', 'kasir'], colorHex: '#06b6d4', bgHex: '#06b6d4', accentStyle: { backgroundColor: '#0891b2', color: 'white' } },
    { path: '/reports', icon: <BarChart3 />, label: 'Laporan', roles: ['admin', 'super_admin'], colorHex: '#a855f7', bgHex: '#a855f7', accentStyle: { backgroundColor: '#9333ea', color: 'white' } },
    { path: '/settings', icon: <Store />, label: 'Toko', roles: ['admin', 'super_admin'], colorHex: '#6b7280', bgHex: '#6b7280', accentStyle: { backgroundColor: '#4b5563', color: 'white' } },
  ];

  const menuItems = rawMenuItems.filter(item => {
    const role = currentUser?.role || 'admin';
    return item.roles.includes(role);
  });

  // 🔴 Gaya posisi navbar
  const getNavbarStyle = (): React.CSSProperties => {
    if (navbar.isCustom) {
      // Safety clamp: koordinat custom tersimpan di localStorage bisa berada di luar
      // viewport (mis. layar di-resize lebih kecil setelah dipindah). Karena tombol
      // reset posisi sudah dihapus, navbar wajib selalu tetap terjangkau.
      const maxX = Math.max(8, window.innerWidth - 420);
      const maxY = Math.max(8, window.innerHeight - 100);
      return {
        position: 'fixed',
        left: Math.min(Math.max(8, navbar.x), maxX),
        top: Math.min(Math.max(8, navbar.y), maxY),
        zIndex: 50,
      };
    }
    switch (navbar.position) {
      case 'top':
        return { position: 'fixed', top: 8, left: '50%', transform: 'translateX(-50%)', zIndex: 50 };
      case 'left':
        return { position: 'fixed', left: 8, top: '50%', transform: 'translateY(-50%)', zIndex: 50 };
      case 'right':
        return { position: 'fixed', right: 8, top: '50%', transform: 'translateY(-50%)', zIndex: 50 };
      default:
        return { position: 'fixed', bottom: 8, left: '50%', transform: 'translateX(-50%)', zIndex: 50 };
    }
  };

  // 🔴 Layout navbar: horizontal (bawah/atas) vs vertikal (kiri/kanan)
  const isVertical = navbar.position === 'left' || navbar.position === 'right';

  return (
    <div className="flex flex-col min-h-[calc(var(--vh,1vh)*100)]" style={{ backgroundColor: 'var(--color-bg-primary)', color: 'var(--color-text-primary)' }}>
      {/* Top Header */}
      <header className="h-16 px-6 flex items-center justify-between shrink-0 z-40" style={{ 
        backgroundColor: 'var(--color-bg-elevated)',
        borderBottomColor: 'var(--color-border-light)',
        borderBottomWidth: '1px'
      }}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white shadow-sm shrink-0" style={{ backgroundColor: 'var(--color-primary-600)' }}>
            <Store size={18} strokeWidth={2.5} />
          </div>
          <div>
            <h1 className="text-base font-black leading-tight tracking-tight" style={{ color: 'var(--color-text-primary)' }}>{storeName}</h1>
            <p className="text-[10px] font-bold tracking-widest uppercase" style={{ color: 'var(--color-text-tertiary)' }}>Sistem Kasir · Tema High Density</p>
          </div>
        </div>
        
        <div className="flex items-center gap-3">
          {currentUser && (
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <div className="text-right hidden sm:block">
                  <div className="text-xs font-black leading-none" style={{ color: 'var(--color-text-primary)' }}>{currentUser.name || 'User'}</div>
                  <div className="text-[8px] font-bold uppercase tracking-wider mt-0.5" style={{ color: 'var(--color-primary-600)' }}>{currentUser.role || 'kasir'}</div>
                </div>
                <div className="w-9 h-9 rounded-xl border flex items-center justify-center font-extrabold text-xs uppercase" style={{ 
                  backgroundColor: 'var(--color-primary-100)',
                  borderColor: 'var(--color-primary-300)',
                  color: 'var(--color-primary-700)'
                }}>
                  {(currentUser.name || 'User').slice(0, 2)}
                </div>
              </div>
              <button
                onClick={() => {
                  indexdbUser.logout();
                  navigate('/login');
                }}
                title="Logout"
                className="p-2 rounded-xl transition-all flex items-center justify-center"
                style={{ 
                  color: 'var(--color-text-tertiary)',
                  cursor: 'pointer'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = 'var(--color-error)';
                  e.currentTarget.style.color = 'white';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = 'transparent';
                  e.currentTarget.style.color = 'var(--color-text-tertiary)';
                }}
              >
                <LogOut size={18} />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Scrollable Content Panel — padding menyesuaikan posisi navbar */}
      <main className={`flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-6 transition-all duration-300 ${
        'pb-24'
      }`} style={{ backgroundColor: 'var(--color-bg-primary)' }}>
        <div className="max-w-7xl mx-auto">
          <StockAlert />
          {children}
        </div>
      </main>

      {/* 🔴 Overlay klik-luar: ketika navbar TERBUKA, klik di mana pun di luar navbar akan menutupnya */}
      {!navCollapsed && (
        <div
          onClick={() => setNavCollapsed(true)}
          className="fixed inset-0 z-[45]"
          aria-hidden="true"
        />
      )}

      {/* 🔴 NAVBAR FLOATING */}
      {!navCollapsed && (
        <div
          style={getNavbarStyle()}
          className="select-none"
        >
          <nav 
            className={cn(
              "nav-panel backdrop-blur-md rounded-xl grid gap-2 overflow-y-auto shadow-xl select-none p-3",
              isVertical 
                ? "grid-cols-3 w-[246px] max-h-[calc(var(--vh,1vh)*100-112px)] custom-scrollbar-thin"
                : "grid-cols-4 sm:grid-cols-5 w-[min(calc(100vw-24px),400px)] max-h-[calc(var(--vh,1vh)*100-112px)]"
            )}
            style={{ 
              backgroundColor: 'var(--color-bg-elevated)',
              borderColor: 'var(--color-border-light)',
              borderWidth: '1px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.25)'
            }}
          >
            {/* Menu item */}
            {menuItems.map((item) => {
              const isActive = location.pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={cn(
                    "interactive-hover flex h-[68px] w-full flex-col items-center justify-center gap-1 rounded-lg px-1 transition-all active:scale-95",
                    isActive 
                      ? "scale-105" 
                      : "hover:opacity-75 active:scale-95"
                  )}
                >
                  <div className="w-10 h-10 flex items-center justify-center rounded-xl transition-all duration-200 border" style={{
                    backgroundColor: isActive ? item.accentStyle.backgroundColor : `${item.bgHex}15`,
                    borderColor: isActive ? 'transparent' : `${item.colorHex}40`,
                    boxShadow: isActive ? `0 4px 12px ${item.bgHex}30` : 'none',
                    color: isActive ? 'white' : item.colorHex
                  }}>
                    <div className={cn(
                      "transition-transform duration-200",
                      isActive ? "scale-110" : "scale-100",
                      "[&>svg]:w-[18px] [&>svg]:h-[18px] [&>svg]:stroke-[2.5]"
                    )} style={{ color: isActive ? 'white' : item.colorHex }}>
                      {item.icon}
                    </div>
                  </div>
                  <span className={cn(
                    "text-[8px] tracking-tight leading-none truncate max-w-[62px] uppercase text-center mt-0.5 font-bold",
                    isActive 
                      ? "font-extrabold" 
                      : "font-black"
                  )} style={{
                    color: isActive ? item.accentStyle.backgroundColor : 'var(--color-text-secondary)'
                  }}>
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </nav>

        </div>
      )}

      {/* Tombol untuk membuka kembali navigasi — compact, di bawah */}
      {navCollapsed && (
        <button
          onClick={() => setNavCollapsed(false)}
          style={getNavbarStyle()}
          className="interactive-hover z-[100] flex h-14 min-w-14 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-white shadow-lg transition-all active:scale-95 animate-in fade-in duration-200 backdrop-blur-sm"
          title="Buka navigasi"
        >
          <Menu size={20} strokeWidth={2.5} />
          <span className="text-xs font-black uppercase tracking-wider">Menu</span>
        </button>
      )}
    </div>
  );
};

export default MainLayout;