# Review perbaikan NEXA setelah build 026

## Status EXE 026

Evidence Dot menyatakan EXE 026 selesai dibuat pada laptop Windows.

Lokasi
```text
C:\Users\USER\Downloads\NEXA_R90_RC6_HYGIENE_BUILD_026\build_022\build-aaeb303a\output\NEXA_Render_Setup.exe
```

SHA-256 yang dilaporkan `d8a001df3c4755b3ded3eb11a8522b930ee6a50f1f3d6cce9bb3e373d6e05cb4`. Ukuran 412.873.361 byte. Tanda tangan `NotSigned`.

Delapan hash berkas evidence diverifikasi. Daftar 8.415 hash hasil ekstraksi yang dilaporkan Dot cocok dengan 8.413 hash bridge/runtime dan hash manifest yang tersedia. Hash file notice tercantum, tetapi isi notice tidak disertakan terpisah dalam evidence untuk dihitung ulang. File EXE dan hasil ekstraksi tidak berada di lingkungan review ini. Defender melaporkan tidak ada ancaman pada staging, compiler dan EXE. Uji SketchUp native dan OptiX untuk 026 belum ada dalam evidence.

## Perbaikan yang disiapkan pada source kandidat 027

- **Cache sesi.** Patch asli bisa menghapus folder tekstur yang masih dipakai antrean batch. Implementasi yang direvisi membatasi pembersihan pada file dan folder yang dicatat sebagai milik sesi, serta mempertahankan data batch, frame yang sedang ditampilkan dan frame yang masih dipakai proses Capture.
- **Material SketchUp.** Kandidat memeriksa pilihan material saat ini dan mencocokkannya dengan material pada frame. Jika beberapa kelompok render cocok, antarmuka meminta pengguna memakai picker.
- **Emissive.** Checkbox ditambahkan dan kontrol warna RGB tetap tersedia.
- **Capture.** Pesan sukses, batal atau kesalahan dari picker diteruskan ke status Preview.
- **Kamera.** Patch fast path belum diaktifkan. Status `model.modified?` dan jumlah entitas saja tidak membuktikan bahwa geometri atau material tidak berubah. Jalur standar tetap digunakan. Diff asli disertakan sebagai referensi untuk pengembangan dan pengujian berikutnya.

Dua lampiran Capture dan dua lampiran tes Capture merupakan pasangan yang identik. Satu salinan dari masing-masing dipakai.

## Batas pengujian

Sebanyak 28 unit test Python dan empat skrip Python lulus di Linux dengan data tiruan. Keempat belas overlay cocok dengan source dan hash dasar. Paket yang diekstrak diuji ulang.

Pada saat review Linux, Ruby belum tersedia. Dot kemudian melaporkan 21 tes Ruby dan regresi Python Windows lulus serta EXE 027 selesai dikompilasi. Interaksi SketchUp, GUI native dan penanganan file terkunci dalam sesi native belum dibuktikan. Lihat NEXA_REVIEW_BUILD_027.md untuk status terbaru.

Tetap pisahkan hasil simulasi dan hasil native. Beta HOLD.
