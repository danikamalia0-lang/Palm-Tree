# Review evidence NEXA R90 RC6 FIX1 build 024

Review terhadap ZIP evidence yang dikirim Dot dan ZIP source kandidat 024. Installer EXE tidak disertakan dalam evidence, sehingga pemeriksaan ini tidak menghitung hash EXE dari file biner dan tidak memeriksa isi EXE secara langsung.

## Hasil

| Pemeriksaan | Hasil |
| --- | --- |
| Integritas file di evidence | 8 dari 8 hash sesuai `SHA256SUMS.txt`. |
| Integritas ZIP kandidat source | 116 dari 116 hash sesuai `SHA256SUMS.txt`. |
| Overlay source terhadap manifest build | 13 dari 13 cocok. |
| Seluruh source bridge terhadap manifest | 77 dari 78 cocok byte demi byte. Satu file `scene_batch.rb` cocok setelah normalisasi akhir baris CRLF. |
| Daftar masukan compiler | 8.419 jalur unik cocok dengan 78 file bridge, 8.339 runtime dan dua file metadata. Pemeriksaan ini membandingkan daftar di log dengan manifest. |
| Runtime dibandingkan build 022 | 8.339 nama dan hash pada manifest identik. |
| Regresi Windows | Log mencatat 17 tes Ruby dengan 84 assertion, 23 unit test Python dan dua skrip material lulus. PNG 11/11. |
| Defender | Tiga log melaporkan tidak ada ancaman pada staging, compiler dan EXE. |
| Signature | Laporan WinVerifyTrust menyatakan `NotSigned` dan `0x800B0100`. |
| Instalasi dan native UAT | Laporan menyatakan installer, SketchUp native dan OptiX tidak dijalankan dalam task build. |

## Identitas EXE menurut laporan Dot

Lokasi pada laptop build:

```text
C:\Users\USER\Downloads\NEXA_R90_RC6_FIX1_BUILD_024\build_022\build-fe9f17e5\output\NEXA_Render_Setup.exe
```

- Ukuran 412.873.759 byte.
- SHA-256 `8c76cc2ef6ad808bd8539337eb5ccaa9cb8fb19e4e402898c636c065dbae2084`.
- ZIP evidence SHA-256 `d57f8408d269b409ca66ad303e90ffc44fc26283a9848cb79470b8c843c6a901`.

Hash EXE berasal dari laporan Dot. File EXE tidak tersedia dalam lingkungan review ini.

## Temuan kebersihan runtime

Manifest dan log compiler menunjukkan empat skrip diagnostik bawaan Blender.

- `runtime/blender/blender_debug_cycles.cmd`
- `runtime/blender/blender_debug_gpu.cmd`
- `runtime/blender/blender_debug_gpu_glitchworkaround.cmd`
- `runtime/blender/blender_debug_log.cmd`

Manifest juga mencatat 68 entri di `runtime/python/Lib/idlelib/idle_test/` dan 12 entri di `runtime/blender/5.3/python/lib/site-packages/numpy/testing/`. Komponen ini berasal dari runtime vendor dan bukan bukti adanya model dummy atau file hasil uji NEXA.

Nama file berekstensi `.skp`, `.pyc` dan `.pdb` tidak ditemukan dalam daftar manifest bridge atau runtime. Daftar log dan manifest belum membuktikan isi EXE melalui ekstraksi langsung.

Princess meminta paket Beta bersih. Identifikasi komponen test dan diagnostik vendor yang benar-benar tidak diperlukan, lalu uji dependensi jika ada perubahan. Jangan menghapus komponen hanya karena nama mengandung kata `debug` atau `test`, karena ada modul dan DLL yang mungkin diperlukan.

## Keputusan untuk tahap berikutnya

Build 024 tersedia menurut laporan dan layak ditinjau sebagai kandidat uji pribadi. Kesesuaian isi EXE secara langsung, uji SketchUp native, material picker, IES, kualitas noise, CPU dan OptiX masih memerlukan bukti kandidat 024. Keadaan instalasi aktif laptop belum diverifikasi oleh review ini.

Beta tetap HOLD. Pertahankan instalasi dan Relay sesuai batas izin Princess.
