# Handover NEXA Render untuk chat baru

Pembaruan berdasarkan informasi yang tersedia pada 20 Desember 2026, WIB.

## Baca ini terlebih dahulu

Princess ingin melanjutkan NEXA Render sampai tersedia installer yang dapat dipakai dan diuji sendiri. Source terbaru dalam paket ini adalah **R90 RC6 FIX1, build 027 V2**. EXE 027 sudah dibuat dan tersedia di laptop build untuk uji pribadi Princess.

**Dot melaporkan build 027 selesai.** Tes Ruby dan Python Windows lulus dan Defender tidak melaporkan ancaman. Installer, SketchUp native dan OptiX tidak dijalankan dalam task build.

Arah pekerjaan terdekat adalah membantu Princess mengambil EXE 027 untuk uji pribadi. Princess ingin menilai langsung fungsi dan kualitas render. Gunakan hasil uji tersebut untuk perbaikan berikutnya.

Paket handover ini berisi source dan evidence. **EXE 026, EXE 027, runtime Windows penuh, build kit Windows dan baseline RC5 tidak disertakan.** Build memerlukan aset developer yang sebelumnya berada di laptop Windows. Jangan menganggap lingkungan chat memiliki akses ke laptop.

## Cara melanjutkan di chat baru

1. Baca dokumen ini, daftar isi paket dan `DOT_BUILD_027.txt`.
2. Ekstrak paket-paket ZIP yang diperlukan ke folder kerja terpisah.
3. Gunakan `paket/NEXA_RC6_FIX1_027_REVIEWED_SOURCE_V2.zip` sebagai kandidat build terbaru. Paket 026 dan versi sebelumnya merupakan referensi historis. Abaikan draf 027 tanpa V2.
4. Build 027 sudah selesai menurut evidence Dot. Bantu Princess mendapatkan EXE 027 di laptop build dan lanjutkan dari temuan uji pribadinya.
5. Bedakan hasil uji sintetis, hasil Windows build dan hasil SketchUp native. Jangan menyatakan pengujian selesai tanpa bukti.

## Tujuan produk dan batas proyek

- Satu installer Windows bernama `NEXA_Render_Setup.exe` yang memasang komponen SketchUp dan runtime yang dibutuhkan.
- Pengguna akhir di PC lain diharapkan tidak perlu mengunduh Python, Pillow, Blender atau memasang RBZ secara terpisah. Kondisi ini masih perlu diuji pada PC target yang sesuai.
- Preview dan Settings merupakan aplikasi standalone yang bekerja bersama plugin SketchUp. UI NEXA menggunakan bahasa Inggris.
- Live Sync menjadi tujuan utama untuk kamera, geometri, material dan perubahan scene. Cakupan yang sudah terbukti perlu dibaca per versi pada evidence.
- Dukungan CPU dan GPU tetap menjadi bagian tujuan. Buktikan perangkat dan backend yang digunakan, termasuk jika terjadi fallback.
- Prioritaskan pengujian otomatis, gunakan bukti sebelumnya, analisis dan perbaiki error secara mandiri.
- Jangan mengembangkan Hybrid atau Lightweight terlebih dahulu.
- Periksa malware sebelum final release. Scan yang bersih adalah hasil pemeriksaan pada waktu dan file yang diuji, bukan jaminan mutlak.
- Jangan memasang atau menghapus instalasi permanen tanpa izin Princess. Build dan pemeriksaan di staging terpisah tetap dapat dilanjutkan.
- Pertahankan Relay FIX2, NEXA_AUTO V2 dan Chrome Extension V4. Jangan mengubah konfigurasinya untuk kebutuhan proyek tanpa instruksi atau kebutuhan yang sudah disetujui. Koneksi Dot ke chat baru belum diverifikasi dalam handover ini.
- Paket Beta harus rapi. Dummy SKP, cache uji, screenshot pengujian dan file debug tidak boleh ikut ke installer.

## Preferensi kerja Princess dan Dot

Princess ingin bantuan yang langsung dikerjakan dan tidak meminta konfirmasi berulang untuk langkah yang sudah diizinkan. Dot dapat mengerjakan kompilasi dan pengujian di Windows sesuai akses yang tersedia, sedangkan asisten chat melanjutkan pengembangan, meninjau evidence dan memperbaiki source.

Princess meminta tugas untuk Dot ditulis langsung dan Dot membaca sendiri. Jangan mengklaim tugas sudah terkirim atau sedang berjalan jika akses dan penerimaannya belum terbukti. Jangan menjadikan Space atau perubahan Relay sebagai syarat utama untuk melanjutkan.

Jika ada error, pertahankan log, perbaiki penyebabnya dalam staging dan lanjutkan bagian yang aman. Laporkan batas yang benar-benar menghalangi. Jangan menonaktifkan keamanan Windows atau melewati production guard.

## Isi paket handover

| Lokasi | Isi dan kegunaan |
| --- | --- |
| `paket/NEXA_RC6_FIX1_027_REVIEWED_SOURCE_V2.zip` | Source build 027. Ruby dan Python Windows sudah diuji, SketchUp native belum. |
| `paket/NEXA_RC6_FIX1_026_HYGIENE_SOURCE.zip` | Source build 026 yang telah dikompilasi Dot. |
| `paket/NEXA_RC6_FIX1_024_Reviewed.zip` | Source aplikasi dan overlay build sebelumnya, acuan build 024. |
| `referensi_lama/023_png/` | Log dan gambar uji sintetis PNG 023 yang diekstrak dari salinan evidence. Bukti asli RC5 dan build 022 tersedia dalam `evidence_asli/`. |
| `referensi_lama/RC6_022/` | README dan screenshot tab Settings dari host sintetis build 022. |
| `paket/NEXA_RC6_FIX1_Optimized_Patch.zip` | Patch yang diberikan Princess untuk direview. Ada regresi dan tidak boleh menggantikan kandidat 024 begitu saja. |
| `evidence_asli/` | Bukti asli build 027 dan 026, review 025, build 024, RC5 018 dan 020, build 022, serta beberapa bukti RC3, RC4 dan R89. Ada data sesi pengujian, simpan dalam ruang privat. |
| `referensi_lama/NEXA_R89_HANDOVER.md` | Handover historis R89. Informasi dan instruksi yang lebih baru dalam dokumen ini menjadi acuan. |
| `catatan_visual/` | Screenshot asli keluhan dan catatan Princess tentang PNG, noise, batch, IES dan System. |
| `DOT_BUILD_024.txt` | Ringkasan task build 024 yang telah selesai. |
| `DOT_PAYLOAD_REVIEW_025.txt` | Ringkasan review payload 025 yang telah selesai. |
| `DOT_HYGIENE_BUILD_026.txt` | Ringkasan build 026 yang sudah selesai. |
| `DOT_BUILD_027.txt` | Ringkasan build 027 yang telah selesai. |
| `NEXA_REVIEW_BUILD_027.md` | Review evidence build 027 dan batas verifikasi. |
| `NEXA_REVIEW_PATCH_027.md` | Review patch yang dikirim Princess dan catatan uji. |
| `NEXA_REVIEW_PAYLOAD_025.md` | Hasil review evidence payload 025 dan batas verifikasi. |
| `NEXA_REVIEW_BUILD_024.md` | Hasil review evidence build dan batas verifikasi. |
| `SHA256SUMS.txt` | Hash untuk memeriksa integritas berkas dalam handover. |

Source 024 direkonstruksi dari arsip pengembangan sebelumnya. Sebelum FIX1, 77 dari 78 file cocok byte demi byte dengan manifest build Windows 022. Satu file `scene_batch.rb` cocok setelah normalisasi akhir baris Windows. Ini bukan salinan yang diekspor langsung dari instalasi pengguna.

## Status terkini dan batas buktinya

| Versi atau task | Status yang terbukti |
| --- | --- |
| RC5 private native UAT 018 | Pada SketchUp 2026, Preview CPU menghasilkan frame. RTX 4060 OptiX merender tanpa fallback pada frame yang diperiksa dan tetap dalam sesi yang sama saat revisi scene 1 ke 2. Satu scene batch menghasilkan PNG yang diverifikasi. Dialog IES tetap terbuka selama 100,44 detik sampel heartbeat tanpa `Host heartbeat lost`. Ini hanya UAT parsial. |
| RC5 assisted UAT 020 | Profil IES A dipilih dan ditempatkan pada dummy, lalu menghasilkan frame CPU revisi 3 yang identitas dan hash-nya cocok. Profil B, IES OptiX dan seluruh UAT belum dibuktikan oleh kasus ini. |
| RC6 Windows build 022 | Kompilasi selesai. Log melaporkan 17 tes Ruby dengan 84 assertion, regresi Python, 8.419 entri cocok antara manifest staging dan log compiler, serta Defender tanpa temuan pada staging, compiler dan EXE. Installer belum dijalankan dalam task build tersebut. RC6 native belum dibuktikan oleh evidence ini. |
| RC6 PNG FIX1 023 | Uji sintetis Linux lulus 11 kasus. Tujuh mode PNG diuji. Tujuh render CPU sintetis dicatat pada bukti 023. Model pengguna dan SketchUp Windows belum diuji dengan FIX1. |
| RC6 FIX1 024 | Build Windows selesai menurut evidence Dot. Log menunjukkan 17 tes Ruby, 23 unit test Python dan dua skrip material lulus. PNG 11/11. Manifest dan log compiler memuat 8.419 jalur yang cocok. Defender melaporkan tidak ada ancaman pada tiga sasaran. Installer dan SketchUp native belum dijalankan dalam task ini. |
| Payload review 025 | Dot melaporkan ekstraksi pasif EXE 024, 8.419 file cocok, dan staging 8.415 file setelah empat launcher dikeluarkan. Smoke Python dan Blender lulus menurut log singkat. Tidak ada compile baru. |
| Build 026 | Dot melaporkan EXE selesai dikompilasi, Defender tidak menemukan ancaman, dan 8.415 berkas hasil ekstraksi pasif cocok. Installer, SketchUp native dan OptiX tidak dijalankan dalam task build. |
| Build 027 V2 | Build Windows selesai. Log menunjukkan 21 tes Ruby dengan 111 assertion dan regresi Python lulus. Dot melaporkan 8.415 file hasil ekstraksi pasif cocok dan Defender tidak menemukan ancaman. SketchUp native dan OptiX belum diuji. Patch kamera cepat belum diaktifkan. |

Pada bukti asli RC5 018, RC5 terpasang setelah uninstall resmi RC4 dan installer rollback RC4 disimpan. **Keadaan instalasi laptop saat handover dibuat belum diverifikasi ulang.** Jangan menganggap RC5 atau RC6 pasti masih aktif.

### Identitas EXE kandidat 027

- Lokasi pada laptop build `C:\Users\USER\Downloads\NEXA_R90_RC6_FIX1_PATCH_BUILD_027\build_022\build-94416eb3\output\NEXA_Render_Setup.exe`.
- Ukuran yang dilaporkan 412.874.972 byte.
- SHA-256 yang dilaporkan `eadab01eb02f6bd0d2847bcc4d8b82b6633f2cba1be36de4c5da3b47ad42fb74`.
- `NotSigned`. Defender melaporkan tidak ada ancaman pada staging, compiler dan EXE.
- Dot melaporkan 8.415 file cocok melalui ekstraksi pasif. EXE tidak disertakan dalam evidence atau handover, sehingga hash EXE belum dihitung ulang di lingkungan review ini.
- Installer, SketchUp native dan OptiX tidak dijalankan pada task build.

### Identitas EXE kandidat 026

- Lokasi pada laptop build `C:\Users\USER\Downloads\NEXA_R90_RC6_HYGIENE_BUILD_026\build_022\build-aaeb303a\output\NEXA_Render_Setup.exe`.
- Ukuran yang dilaporkan 412.873.361 byte.
- SHA-256 yang dilaporkan `d8a001df3c4755b3ded3eb11a8522b930ee6a50f1f3d6cce9bb3e373d6e05cb4`.
- Tanda tangan `NotSigned`. Defender melaporkan tidak ada ancaman pada staging, compiler dan EXE.
- Dot melaporkan ekstraksi pasif cocok dengan 8.415 file. ZIP evidence tidak menyertakan EXE sehingga review ini tidak menghitung hash EXE langsung.
- EXE ini belum mencakup patch 027 dan belum dibuktikan melalui uji SketchUp native pada evidence build.

### Perbaikan setelah EXE 026

Princess memberikan lima diff dan dua tes unik. Dua lampiran Capture dan dua tes Capture identik. Build 027 V2 memuat cache yang mempertahankan antrean batch dan frame yang masih digunakan, sinkronisasi pilihan material, checkbox emissive dengan warna yang tetap bisa diatur, dan pesan Capture.

Patch kamera cepat tidak diaktifkan. `model.modified?` dan jumlah entitas tidak cukup untuk menjamin model tidak berubah. Lihat `NEXA_REVIEW_PATCH_027.md` dan diff asli dalam ZIP source. Tes Ruby tiruan sudah lulus pada build 027, sedangkan cache dan material sync masih perlu uji native.

### Identitas EXE kandidat 024

- Lokasi yang dilaporkan Dot pada laptop build adalah `C:\Users\USER\Downloads\NEXA_R90_RC6_FIX1_BUILD_024\build_022\build-fe9f17e5\output\NEXA_Render_Setup.exe`.
- Ukuran yang dilaporkan 412.873.759 byte.
- SHA-256 yang dilaporkan `8c76cc2ef6ad808bd8539337eb5ccaa9cb8fb19e4e402898c636c065dbae2084`.
- Tanda tangan `NotSigned`, WinVerifyTrust `0x800B0100`. Windows dapat menampilkan peringatan.
- Installer tidak disertakan dalam ZIP evidence atau handover ini. Review ini memeriksa laporan, manifest dan log, sehingga hash EXE belum dihitung secara independen di lingkungan chat.
- Pada review 025 Dot melaporkan EXE diekstrak pasif dan 8.419 file hasilnya cocok. CSV hash konsisten dengan manifest yang tersedia. EXE dan file hasil ekstraksi tidak disertakan di sini untuk pemeriksaan hash langsung. Installer belum dijalankan dalam evidence build dan review tersebut.

### Catatan kebersihan payload

Manifest dan log kompilasi menunjukkan empat skrip diagnostik `blender_debug_*.cmd` bawaan Blender, 68 entri di `python/Lib/idlelib/idle_test/` dan 12 entri pada `numpy/testing/`. Itu merupakan komponen vendor, bukan bukti bahwa dummy model atau file hasil tes NEXA tertinggal.

Tidak ditemukan nama berekstensi `.skp`, `.pyc` atau `.pdb` dalam manifest bridge dan runtime 024. Pada 025, Dot melaporkan empat launcher dikeluarkan di staging, dengan smoke Python dan Blender yang lulus. EXE 024 tetap memuat empat launcher tersebut. Build 026 membatasi penghapusan ke empat file dengan hash yang cocok dan tetap menyertakan 68 file idle_test serta 12 numpy.testing. Kebutuhan komponen test vendor tetap perlu dinilai sebelum Beta. Jangan menghapus modul atau DLL secara massal hanya berdasarkan namanya.

### Identitas EXE lama build 022

- Lokasi yang dilaporkan Dot pada waktu build adalah `C:\Users\USER\Downloads\NEXA_R90_RC6_BUILD_022\build-58b72b89\output\NEXA_Render_Setup.exe`.
- Ukuran 412.872.731 byte.
- SHA-256 `d8c804306763eb505b70b36847b4a5ecbce4bf1f03fbda4d9e025db382fd15f4`.
- Status tanda tangan `NotSigned`, WinVerifyTrust `0x800B0100`.
- Angka dan hasil Defender tersebut hanya berlaku untuk EXE 022. Jangan menggunakan hash itu sebagai identitas EXE 024.

## Ringkasan perjalanan sebelum RC6

- R70 memulai arah Standalone Application dan integrated installer. Setelah beberapa iterasi, R89 menjadi baseline private UAT untuk perbaikan UV material warisan dan perubahan edit group atau component. R89 melaporkan frame CPU dan OptiX pada model uji. Dokumen R89 menyebut kamera orthographic belum didukung pada saat itu. Statusnya pada kandidat 024 perlu diverifikasi terpisah.
- Pada RC1, Preview gagal karena modul `gizmo_ui_r90` tidak ditemukan. RC2 memperbaiki pemuatan modul dengan tetap menggunakan isolasi Python dan kemudian dibuktikan memulai Preview pada SketchUp native.
- Pada RC2 ditemukan cache `.pyc` baru setelah uji. Pembersihan runtime dan pencegahan cache dikembangkan pada revisi berikutnya. Pastikan hasil kandidat terbaru tetap bersih.
- Pada RC4, pemilihan IES melalui dialog sinkron pernah menghentikan heartbeat dan menyebabkan engine keluar. RC5 memindahkan pemilihan file ke proses terpisah. Bukti RC5 018 menunjukkan heartbeat bertahan saat dialog dibuka selama pengamatan. Ini tidak membuktikan seluruh interaksi picker.
- RC5 juga mencakup perbaikan capture, ekspor batch dan cleanup staging yang diuji secara bertahap. Hasil simulasi, tindakan paksa dan UAT native memiliki batas masing-masing. Lihat evidence asli jika masalah terkait muncul kembali.
- Build 022 menyusun revisi UI RC6, material picker, batch dan kualitas sampling. FIX1 023 menambahkan penanganan beberapa mode PNG. Review 024 memperbaiki regresi pada patch optimasi sebelum build baru.

## Temuan Princess yang harus dibawa

### IES dan Lighting

Princess ingin IES menjadi profil pada **Spot Light**. Tombol IES mandiri di Lighting harus dihilangkan. Pengaturan lampu dipusatkan di Lighting tanpa duplikasi yang membingungkan pada System. Lampu dan data lama harus tetap kompatibel. Format angka dan System perlu dirapikan.

Source RC6 memiliki jalur import, replace dan remove profil untuk Spot serta penanganan lampu lama. Perubahan ini memerlukan uji native pada kandidat terbaru, termasuk perubahan profil A/B, CPU, OptiX, Undo/Redo dan Live Sync. Kasus RC5 020 tidak otomatis membuktikan desain UI RC6.

### Material Picker

Princess melaporkan material belum bisa dipilih. Kandidat RC6 memiliki perubahan pada pemilihan lewat viewport, tetapi keluhan Princess belum terbukti selesai di SketchUp native RC6 atau 024. Uji pemilihan face biasa, grup atau komponen bertingkat, material warisan, perubahan tool dan pembatalan. Pertahankan identitas material dan sinkronisasi perubahan.

### Preview pada Scenes & Batch

Princess menginginkan preview saat melihat daftar batch. RC6 menyediakan thumbnail frame terakhir saat `Add Current View` pada sumber yang tersedia. Thumbnail ini bersifat sementara selama sesi dan dapat tertinggal jika frame scene baru belum selesai. Periksa langsung apakah perilakunya memenuhi kebutuhan Princess, termasuk kesesuaian thumbnail dan scene yang dirender.

### Noise render

Princess melaporkan hasil Preview sangat berbintik. Source RC6 mengatur sampling adaptif dengan target 24 sampel Preview dan 64 batch, serta Open Image Denoise jika tersedia. Performa, detail dan kualitas aktual pada Windows dan RTX belum dibuktikan untuk 024. Verifikasi kualitas secara visual dan catat waktu, backend serta apakah denoiser benar-benar aktif. Hindari menganggap pengurangan noise pasti selesai.

### Konsol hitam dan file picker

Pada RC5, konsol hitam terlihat di belakang dialog. Perubahan RC6 menggunakan `pythonw.exe` untuk picker dan sudah diuji secara simulasi. Hilangnya konsol dan interaksi dialog di SketchUp native masih perlu dibuktikan.

### Unsupported PNG

Princess memperlihatkan pesan `NEXA: Unsupported PNG`. File tekstur dan stack trace asli kejadian tidak tersedia, sehingga penyebab spesifik kejadian belum dapat dipastikan. Dalam reproduksi sintetis RC6 022, enam mode ditolak dan RGB diterima. FIX1 menerima RGB, RGBA, LA, P, L, 1 dan I;16 dalam fixture.

PNG pada implementasi ini tetap dibatasi sebagai gambar statis, ukuran maksimal 4096 piksel per sisi dan 16 MiB. Kandidat 024 menambahkan detail mode, dimensi dan ukuran bila header tersedia. Pesan untuk file yang gagal sebelum mencapai decoder mungkin memiliki detail berbeda. Uji kembali dengan file sebenarnya bila tersedia.

## Review patch dan isi kandidat 024

Patch optimasi yang diunggah menambahkan cache thumbnail dan mengurangi pembacaan PNG. Namun patch semula mengubah nilai balik `compile_request` menjadi tiga nilai, sementara Batch masih mengharapkan dua. Tes PNG awal mendapat 3/11 dan tes output 4/6, dengan error akibat perubahan tersebut dan pesan error.

Kandidat 024 mengembalikan kompatibilitas fungsi publik, mempertahankan nilai tambahan pada jalur internal, membatasi cache menjadi 256 thumbnail dan menyinkronkan 13 file overlay dengan `versions.json`. Hasil tes setelah koreksi ada di `review/after.log` dalam ZIP kandidat.

Tidak ada bukti bahwa task optimasi IPC, file locking Windows atau throttling kamera telah diselesaikan oleh patch tersebut. Tidak ada benchmark kecepatan aktual. Jangan menganggap hasil uji sintetis sebagai bukti interaksi native.

## Arsitektur teknis singkat

Plugin SketchUp menggunakan Ruby dan berkomunikasi dengan Preview Python melalui file lokal. Sesi memakai `session.json`, pesan `host-N.json` dan `app-N.json`, identitas token, urutan pesan serta heartbeat. Render memakai file job, hasil dan frame. Pertahankan isolasi Python dan validasi identitas yang sudah ada.

| Area | File utama di source 027 |
| --- | --- |
| Loader dan host | `nexa_cpu_r66.rb`, `nexa_cpu_r66/main.rb` |
| Komunikasi Preview | `nexa_cpu_r66/standalone_bridge.rb`, `engine/standalone_r69.py` |
| Scheduler dan sinkronisasi | `capture_scheduler_015_r64n.rb`, `sync_gate_015_r64f.rb` |
| Exporter dan tekstur | `nexa_snapshot_015_r64c_fix1.rb`, `texture_export_015_r64c.rb`, `engine/snapshot_render_015_r64d.py` |
| Material Picker | `viewport_tools.rb`, `material_control_r90.rb` |
| Lighting dan IES | `gizmo_r90.rb`, `light_components.rb`, `engine/gizmo_ui_r90.py` |
| Renderer | `engine/session_r66.py`, `engine/production_worker_015_r65.py`, `engine/blender_worker_015_r65.py` |
| Batch dan output | `scene_batch.rb`, `engine/batch_session_r66b.py`, `engine/output_ui_r90.py` |
| PNG | `engine/custom_assets_015_r44.py`, `engine/snapshot_render_015_r64d.py` |

Path `engine/` pada tabel berada di bawah `source_RC6/nexa_cpu_r66/`. Lihat source dan tes untuk kontrak yang tepat.

## Build Windows dan dependensi

Kandidat 027 V2 memiliki `source_RC6/` serta `build_022/changes/` yang sudah disinkronkan, termasuk 14 overlay. Perubahan yang dikompilasi berasal dari overlay build, bukan otomatis dari setiap edit di folder source. Bila source diperbaiki lagi, sinkronkan overlay dan hash secara konsisten lalu tes kembali.

Build menggunakan baseline developer RC5 final preflight 017 dan kit RC1 yang dipakai pada build 022. Path default dicari di folder Downloads pengguna Windows. Builder dapat menerima path baseline dan kit sebagai argumen. Versi sebelumnya menggunakan Ruby dengan minitest, Python developer dan compiler Inno Setup. Jangan mengasumsikan aset ini ada sampai Dot memeriksanya.

Baseline yang diharapkan builder meliputi `release-payload`, `NEXA_Setup.iss` dan installer RC5 017. SHA-256 installer RC5 017 yang dipakai sebagai pemeriksaan build adalah `23d67d0c90149c6e5f67c95e141c4d24c3c7cd020bb42978cb5c328860083bd4`. Ini hanya identitas baseline, bukan hash EXE RC6.

Builder 027 memverifikasi baseline 78 file bridge dan 8.339 file runtime, lalu mengeluarkan empat file yang dicocokkan hash-nya di staging. Target baru adalah 78 bridge, 8.335 runtime dan dua metadata, total 8.415 entri. Cocokkan dengan manifest yang sebenarnya. Jika ada perbedaan, analisis asalnya dan perbaiki secara sah. Jangan menonaktifkan guard untuk memaksa build.

Kandidat ini tetap menggunakan penanda versi `015_R90_RC6_FIX1` dan menambahkan `payload_review=027_BUILD_ONLY_REVIEW_REQUIRED` pada manifest. Identifikasi build baru melalui nama task, laporan, tanggal dan SHA-256 EXE yang baru agar tidak tertukar dengan 024.

## Uji tersisa untuk EXE 027

Princess ingin menguji langsung. EXE 027 sudah dilaporkan tersedia di laptop build pada lokasi di atas. Pemasangan atau uninstall oleh asisten tetap memerlukan izin Princess.

Gunakan evidence lama untuk menghindari pengulangan yang tidak relevan. Prioritaskan pengujian native kandidat baru pada:

- Startup Preview dan Settings di SketchUp 2026.
- Material Picker dan perubahan material pada model yang aman.
- IES sebagai profil Spot, interaksi picker dan tidak munculnya konsol hitam.
- Live Sync saat scene, kamera dan material berubah.
- CPU dan RTX 4060 OptiX, dengan backend aktual dan tanpa fallback yang tidak dilaporkan.
- Hasil noise dan waktu render.
- Thumbnail scene, satu batch, ekspor, capture dan recovery.
- Keutuhan runtime, tidak muncul cache uji pada payload, kebersihan output dan pembersihan proses.
- Uninstall dan pemulihan kondisi, termasuk instalasi yang terputus, hanya dalam lingkup uji yang diizinkan.
- Uji installer mandiri pada PC lain yang kompatibel tanpa bergantung pada folder developer atau runtime lama.

Laptop yang pernah diuji menjalankan SketchUp 2026.1, Windows 11 Home, RTX 4060 dan RAM 16 GB. Informasi kompatibilitas AMD, versi SketchUp sebelum 2026 dan spesifikasi PC kantor belum cukup dibuktikan oleh evidence kandidat ini. Jangan menjanjikan kompatibilitas sebelum diverifikasi.

Pada bukti RC6 yang tersedia, preset 2K dan 4K masih dinonaktifkan dan batas output adalah 1920. Catat sebagai keterbatasan saat menilai kesesuaian produk.

## Kriteria laporan Dot

Laporkan status sukses atau kendala, lokasi EXE, SHA-256, ukuran, signature, hasil tes, kesesuaian payload, hasil Defender dan lokasi evidence. Sertakan versi serta batas pengujian. Jangan menyebut build sebagai Beta rilis atau menyatakan RC6 native lulus hanya dari evidence RC5.

**Status handover: EXE 027 selesai menurut evidence. Ruby dan Python Windows lulus. Beta HOLD. SketchUp native dan OptiX 027 belum diuji dalam task build.**
