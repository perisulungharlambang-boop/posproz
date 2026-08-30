@echo off
rem run.bat - Menjalankan aplikasi (sama dengan: npm run dev)
title Posproz4 - Dev Server

rem Pindah ke folder tempat file .bat ini berada (aman saat dijalankan dari lokasi mana pun)
cd /d "%~dp0"

echo Memulai dev server... (buka http://localhost:3000)
npm run dev

rem Tetap buka jendela jika server berhenti/error agar pesan terbaca
echo.
echo Dev server berhenti. Tekan tombol apa saja untuk menutup...
pause >nul
