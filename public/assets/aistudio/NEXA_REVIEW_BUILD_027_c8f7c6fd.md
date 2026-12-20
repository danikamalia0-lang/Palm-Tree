# Review evidence NEXA RC6 FIX1 build 027

EXE 027 dilaporkan selesai dikompilasi oleh Dot. ZIP evidence tidak menyertakan EXE atau file hasil ekstraksi. Review ini membandingkan laporan, daftar hash dan manifest yang tersedia.

## Pemeriksaan

- Sepuluh hash berkas evidence dan 132 hash pada paket source V2 cocok dengan daftar masing-masing.
- SHA-256 paket source pada laporan Dot cocok dengan paket V2.
- Empat belas overlay cocok dengan source dan manifest build.
- Manifest memuat 78 file bridge dan 8.335 file runtime. Daftar 8.415 hash hasil ekstraksi yang dilaporkan Dot memiliki 8.415 jalur unik. Hash 8.413 file bridge dan runtime serta hash manifest cocok dengan manifest yang tersedia. Hash notice tercatat dalam daftar, tetapi isi notice tidak dilampirkan terpisah untuk dihitung ulang.
- Runtime pada manifest identik dengan build 026. Lima file bridge berubah sesuai paket source 027.
- Log menunjukkan 21 tes Ruby, 111 assertion, serta regresi Python lulus pada Windows. Tes cache, material, emissive dan Capture menggunakan host tiruan.
- Defender melaporkan tidak ada ancaman pada staging, compiler dan EXE.
- Installer belum dijalankan pada task build. Uji SketchUp native dan OptiX 027 belum tercatat.

## EXE menurut laporan Dot

```text
C:\Users\USER\Downloads\NEXA_R90_RC6_FIX1_PATCH_BUILD_027\build_022\build-94416eb3\output\NEXA_Render_Setup.exe
```

- Ukuran 412.874.972 byte.
- SHA-256 `eadab01eb02f6bd0d2847bcc4d8b82b6633f2cba1be36de4c5da3b47ad42fb74`.
- Status tanda tangan `NotSigned`.

Hash EXE diperoleh dari laporan Dot dan belum dihitung ulang secara langsung oleh review ini.

## Perubahan dan pengujian lanjutan

Build mencakup perubahan cache sesi, sinkronisasi pilihan material, checkbox emissive dengan warna RGB, dan pesan Capture. Kesesuaiannya dalam SketchUp dan kualitas render masih perlu diuji. Patch kamera cepat tetap tidak aktif.

Princess ingin mencoba sendiri. Pemasangan atau uninstall oleh asisten memerlukan izinnya. Pertahankan Relay FIX2, NEXA_AUTO V2, Chrome Extension V4, backup dan guard.

Beta tetap HOLD sampai pengujian yang diperlukan selesai.
