NEXA Render 0.1.5.90.6 | 015_R90_RC6_FIX1 | 023 | Beta HOLD

Baca source/ untuk kode aplikasi hasil rekonstruksi dari arsip pengembangan. Dari 78 file RC6 sebelum FIX1, 77 cocok byte demi byte dengan manifest Windows 022. scene_batch.rb cocok setelah penyesuaian akhir baris CRLF. FIX1 mengubah tiga file Python. Hash dalam Project.json dihitung dari salinan source/ ini.

Live Sync memakai file lokal. Ruby menulis standalone/session.json (protocol 1), host-N.json dibaca oleh Python dan app-N.json dibaca Ruby. Pesan memuat token, index, kind, data. Renderer memakai job-N.json, result-N.json dan frame-N.png. Telusuri urutan pesan, heartbeat dan identitas frame. UI standalone memakai Tk.

Build/ berisi overlay dan skrip compile-only Windows. Builder membaca baseline RC5 017 dan Build/changes, sehingga edit source/ perlu disinkronkan ke overlay dan versions.json sebelum build ulang. Kit developer RC1, baseline lengkap RC5 017 termasuk EXE dan runtime, Ruby, Python dan Inno Setup diperlukan secara terpisah. Arsip ini tidak menyertakan EXE atau runtime. Jangan mengubah instalasi aktif atau Relay.

Bukti 018 dan 020 berasal dari SketchUp Windows RC5. Pada 018 CPU dan OptiX menghasilkan frame, OptiX berpindah revisi 1 ke 2. Windows 022 hanya kompilasi RC6, unsigned, Defender tanpa temuan menurut laporan. FIX1 023 diuji dengan fixture sintetis di Linux. Kompilasi Windows dan uji SketchUp native FIX1 belum terverifikasi.

Pesan pengguna dari screenshot adalah “NEXA: Unsupported PNG”. Tekstur asli dan stack trace kejadian tidak tersedia. Reproduksi menggunakan fixture sintetis. Enam mode ditolak sebelum FIX1, tujuh diterima setelahnya. Batas tetap PNG statis hingga 4096 piksel per sisi dan 16 MiB. Uji Bridge hanya memanggil kelas Python dengan host tiruan.

Salinan log menyamarkan nama akun Windows dan ID sesi 32 digit heksadesimal. SHA256SUMS.txt berlaku untuk salinan ini.
Untuk mengulang simulasi dari akar arsip Source di Linux dengan Python dan Pillow, jalankan
PYTHONPATH=source/nexa_cpu_r66/engine python -B Build/tests/probe.py
PYTHONPATH=source/nexa_cpu_r66/engine python -B Build/tests/test_png.py
