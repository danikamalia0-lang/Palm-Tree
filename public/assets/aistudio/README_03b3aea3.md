# NEXA Render R90 RC6 • private compile only • 022
Paket pengembangan untuk laptop build Windows yang digunakan saat 017. RC5 aktif tetap dipertahankan. Jangan menimpa folder Plugins, runtime atau instalasi. Tidak ada installer jadi di arsip ini.

## Tugas Dot 022
Ekstrak ZIP ke folder kerja baru yang pendek. Gunakan Python developer yang tersedia untuk menjalankan BUILD_RC6.cmd atau python -I -B build_windows.py. Dua argumen opsional berurutan menunjuk folder build RC5 FINAL PREFLIGHT 017 (berisi NEXA_Setup.iss, release-payload dan output EXE lama) dan folder kit/build-kit RC1 yang digunakan saat RC4. Ruby dengan minitest diperlukan untuk tes Ruby. Tidak perlu memasang dependensi permanen. Tidak ada instalasi atau uninstall.

Build memeriksa hash installer RC5 017, hash dasar 11 file (normalisasi LF), manifest staging, Ruby, regresi Python dan compiler yang dipakai pada RC4. Jika berbeda, simpan laporan perbedaan dan hentikan build tanpa melonggarkan pemeriksaan. Kirim diff source berbeda ke chat NEXA untuk diperbaiki. Jangan gunakan folder instalasi sebagai staging. Jangan mengubah guard, keamanan Windows, Relay, Chrome Extension atau NEXA_AUTO.

Output jika seluruh pemeriksaan lulus ada di build-*/output/NEXA_Render_Setup.exe. Hanya laporkan sukses ketika reports/build-report.json mencatat BUILD_ONLY_REVIEW_REQUIRED dan EXE cocok dengan SHA-256. Verifikasi isi EXE terhadap manifest dengan prosedur RC5. Kirim lokasi EXE, hash, status signature, dan ZIP reports ke chat. Jangan jalankan EXE. Jika gagal, kirim laporan kegagalan. Tidak ada izin untuk mengganti RC5.
 
## Cakupan
- Picker memakai viewport SketchUp. Live Sync perlu aktif, Camera Sync boleh mati. Gunakan Use Selected Face untuk satu Face dalam konteks edit aktif. Cancel dan batas waktu pencocokan 45 detik tidak mengubah heartbeat renderer. Saat frame usang, lakukan permintaan ulang terbatas dengan validasi fingerprint. Kegagalan asli pengguna belum direproduksi secara native.
- Spot menggunakan profil IES. Import, Replace, Remove, pengembalian sudut asli, kompatibilitas profil lama. Periksa Undo dan hasil visual karena cone saat render dengan IES dibuat 180 derajat. Launcher picker menggunakan pythonw bawaan.
- Tab System berisi informasi sesi, perangkat dan runtime. Mode tetap dipilih saat membuka sesi. Lampu lama ada di Lighting hanya jika tersimpan. VRAM belum ditampilkan.
- Batch Queue menyimpan thumbnail frame terakhir saat Add Current View, hanya selama sesi. Tunggu frame baru setelah pindah scene. Hasil final dapat berbeda. Batch recovery tidak memulihkan thumbnail.
- Preview 24 dan batch 64 sampel maksimum, adaptive sampling, indirect clamp 5 dan Open Image Denoise jika didukung. Plan lama 8/32 mempertahankan jalurnya. Periksa NEXA_QUALITY dalam log Blender. Uji biaya waktu render, highlight, tekstur dan detail halus pada Windows. Batas 1920 tetap.
 
## Evidence lokal
Screenshot berasal dari Tk Linux dengan data host sintetis dan gambar RC5 UAT 020. System di sini menggambarkan lingkungan uji. Render Cycles CPU Blender 4.3.2 pada fixture yang sama menunjukkan pengaruh sampling, tanpa OIDN. Uji Python dan GUI lokal terpisah dari UAT. Uji susun paket memakai 78 file bridge rekonstruksi dan 8.339 file pengganti, bukan runtime Windows. Hanya changes/ yang masuk overlay. Ruby, SketchUp, compiler, Defender Windows, OptiX, dan OIDN belum dijalankan di lingkungan ini. Beta HOLD.
