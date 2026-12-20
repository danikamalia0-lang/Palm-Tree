# NEXA Render R89 — Handover / 18 Desember 2026
Status: private native UAT; public release HOLD. Baseline dibekukan.
SketchUp 2026.1.189, Windows, RTX 4060 Laptop GPU. CPU 4 frame, OptiX 3 frame tanpa fallback menurut report. Group UV 0.634 x 6.208; nested 0.7291 x 4.656; face override hijau menurut observasi UAT. Session CPU revisi 2–4, OptiX 1–3. Backup R88 362 file termasuk 289 cache dilaporkan terverifikasi. Orthographic belum didukung; service log kosong. UAT hanya 320x260, bukan benchmark representatif.

## Installer
NEXA_Render_Setup.exe, build rc89-4252578e. SHA-256 e19f668ec782d1386f70a0adb9cf229beb5dade2be428fb9ef79acfc1426086a. NotSigned; Defender tidak melaporkan ancaman pada pengujian sebelumnya. EXE dan runtime resmi tidak tersedia dalam paket ini. Salin EXE asli dari laptop menggunakan script terpisah; jangan build ulang bila hash cocok. Build ZIP memerlukan project asli, runtime R82 dan compiler R81 terverifikasi. Tidak untuk distribusi publik.

## Rollback
Tutup SketchUp; simpan evidence dan konfigurasi. Jika kegagalan kritis, verifikasi backup R88 dan installer resmi terhadap manifest laptop; gunakan uninstaller resmi R89, lalu installer resmi R88 dengan production guard aktif. Jangan menimpa folder extension secara manual. Pertahankan backup R87/R88, Relay FIX2 dan NEXA_AUTO V2. Jangan jalankan rollback otomatis.

## Pengembangan berikutnya
R90: profiling read-only dahulu. Source menunjukkan worker process sudah persisten, tetapi build scene melakukan factory reset setiap frame; konfigurasi GPU refresh devices tiap render. Worker dipensiunkan setelah 24 job atau idle >60 detik. Ini kandidat bottleneck, bukan hasil profiling native. Ukur scene build, GPU configure, render, transfer, total latency dan VRAM. Jangan mengubah guard, UV, live sync, kualitas atau fallback. Hybrid dan Lightweight ditunda. Batas dimensi worker saat ini 1920 per sumbu; 4K belum menjadi benchmark valid tanpa revisi batas dan uji keamanan.
