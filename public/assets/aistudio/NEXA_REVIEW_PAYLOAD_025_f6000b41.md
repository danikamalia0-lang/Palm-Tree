# Review evidence NEXA RC6 FIX1 payload 025

Evidence 025 melaporkan ekstraksi pasif EXE 024 dengan innounp, tanpa menjalankan installer. EXE itu sendiri dan direktori ekstraksi tidak disertakan dalam ZIP evidence. Karena itu review ini tidak menghitung ulang hash dari file EXE maupun setiap file hasil ekstraksi secara langsung.

## Pemeriksaan yang dilakukan

- ZIP dapat dibaca dan pemeriksaan CRC untuk lima entri lulus. Evidence tidak menyertakan daftar SHA-256 tersendiri untuk lima entri tersebut.
- CSV memuat 8.419 jalur unik dan setiap nilai berbentuk SHA-256.
- Sebanyak 8.417 hash bridge dan runtime yang tercatat dalam CSV cocok dengan manifest 024. Hash `payload-manifest.json` yang tercatat juga cocok dengan berkas manifest evidence 024. Hash `R90_RC6_NOTICE.txt` ada dalam CSV, tetapi isi notice tidak terlampir terpisah untuk dihitung ulang.
- Perbandingan dua manifest menunjukkan 78 file bridge tetap sama. Dari 8.339 runtime, empat file dikeluarkan dan 8.335 hash lain tetap sama. Metadata `payload_review` ditambahkan.
- Empat nama launcher yang dikeluarkan tidak ditemukan sebagai referensi teks langsung pada source NEXA kandidat 024. Ini bukan pembuktian semua kemungkinan dependensi dinamis.
- Laporan Dot mencatat 8.415 file di staging dan 8.414 file lain dengan hash tetap. Staging sebenarnya tidak tersedia di ZIP ini.
- Log smoke mencatat hasil `PYTHON_PILLOW_TCL_OK` dan `BLENDER_BPY_NUMPY_OK`. Perintah atau skrip smoke tidak terlampir. Log ini belum membuktikan render atau SketchUp native.

## Empat file yang dikeluarkan di staging

- `runtime/blender/blender_debug_cycles.cmd`
- `runtime/blender/blender_debug_gpu.cmd`
- `runtime/blender/blender_debug_gpu_glitchworkaround.cmd`
- `runtime/blender/blender_debug_log.cmd`

Dot melaporkan total ukurannya 3.750 byte. Nilai ini belum dapat dihitung ulang dari ZIP evidence karena isi empat file tidak dilampirkan.

## Yang masih perlu diperhatikan

EXE 024 tetap memuat empat file tersebut sesuai hasil ekstraksi Dot. Tidak ada EXE baru yang dibangun pada task 025.

Staging 025 masih mempertahankan 68 file `idle_test` dan 12 file `numpy.testing`. IDLE memiliki pemanggil diagnostik dan NumPy mengekspos `testing` sebagai API. Fakta itu belum menetapkan bahwa NEXA membutuhkan seluruh komponen tersebut. Audit dependensi dan uji per fitur diperlukan sebelum memutuskan apakah dapat dikeluarkan dengan aman. Jangan menghapus DLL atau modul hanya berdasarkan nama.

Pada saat review 025, build 026 belum tersedia. Dot kemudian menyelesaikan build 026 dan 027. Lihat NEXA_REVIEW_BUILD_027.md untuk status terbaru. Uji SketchUp native dan OptiX 027 belum dilaporkan pada task build.

Beta tetap HOLD. EXE 024 tetap tersedia di laptop build untuk uji Princess sesuai pilihannya.
