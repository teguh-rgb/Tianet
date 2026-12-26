const API_KEY = process.env.TRELLO_API_KEY;
const TOKEN = process.env.TRELLO_TOKEN;

if (!API_KEY || !TOKEN) {
  console.error(
    "Set TRELLO_API_KEY dan TRELLO_TOKEN terlebih dahulu.",
  );
  process.exit(1);
}

const post = async (path, params = {}) => {
  const url = new URL(`https://api.trello.com/1${path}`);
  url.searchParams.set("key", API_KEY);
  url.searchParams.set("token", TOKEN);

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  }

  const response = await fetch(url, { method: "POST" });
  if (!response.ok) {
    throw new Error(
      `Gagal ${path}: ${response.status} ${await response.text()}`,
    );
  }
  return response.json();
};

const CARDS = [
  {
    list: "Selesai",
    name: "[Minggu 1 | 9–15 Nov] Pengumpulan Data & File Excel Tianet",
    due: "2026-11-15T17:00:00.000Z",
    labels: ["Bersama"],
    items: [
      { text: "Mengumpulkan informasi alur bisnis Tianet", done: true },
      { text: "Mengumpulkan file Excel operasional toko", done: true },
    ],
  },
  {
    list: "Selesai",
    name: "[Minggu 2 | 16–22 Nov] Wawancara Staf Toko Tianet",
    due: "2026-11-22T17:00:00.000Z",
    labels: ["Bersama"],
    items: [
      { text: "Wawancara staf toko (admin, kasir, teknisi)", done: true },
    ],
  },
  {
    list: "Selesai",
    name: "[Minggu 3 | 23–29 Nov] Penulisan SRS v1.1 & Rancangan Backend",
    due: "2026-11-29T17:00:00.000Z",
    labels: ["Bersama"],
    items: [
      { text: "Menulis dokumen SRS v1.1", done: true },
      { text: "Merancang arsitektur backend", done: true },
    ],
  },
  {
    list: "Selesai",
    name: "[Minggu 4 | 30 Nov–6 Des] Setup Project, PostgreSQL, ERD & Wireframe",
    due: "2026-12-06T17:00:00.000Z",
    labels: ["Backend (Teguh)", "Frontend (Raes)", "Bersama"],
    items: [
      { text: "Backend: Setup project, database PostgreSQL & struktur ERD", done: true },
      { text: "Frontend: Membuat wireframe halaman-halaman utama", done: true },
      { text: "Bersama: Menggambar alur kerja servis, penjualan, dan kasir", done: true },
    ],
  },
  {
    list: "Selesai",
    name: "[Minggu 5 | 7–13 Des] Backend: Login, Logout & Hak Akses (RBAC)",
    due: "2026-12-13T17:00:00.000Z",
    labels: ["Backend (Teguh)"],
    desc: "Repository: https://github.com/teguh-rgb/Tianet",
    items: [
      { text: "Login, logout, cek profil aktif & ubah kata sandi", done: true },
      { text: "Hak akses peran (Approver, Admin, Kasir, Teknisi) & kelola pengguna", done: true },
    ],
  },
  {
    list: "Sedang Dikerjakan",
    name: "[Minggu 5 | 7–13 Des] Frontend: Tampilan Dasar, Login & Kelola Pengguna",
    due: "2026-12-13T17:00:00.000Z",
    labels: ["Frontend (Raes)"],
    items: [
      { text: "Tampilan dasar aplikasi", done: false },
      { text: "Halaman login dan halaman kelola pengguna", done: false },
    ],
  },
  {
    list: "Sedang Dikerjakan",
    name: "[Minggu 6 | 14–20 Des] Data Barang & Impor Excel",
    due: "2026-12-20T17:00:00.000Z",
    labels: ["Backend (Teguh)", "Frontend (Raes)"],
    items: [
      { text: "Backend: Simpan data barang, impor stok dari Excel, log perubahan data", done: false },
      { text: "Frontend: Halaman daftar barang, impor Excel, persetujuan hapus data", done: false },
    ],
  },
  {
    list: "Belum Mulai",
    name: "[Minggu 7 | 21–27 Des] Barang Masuk & Keluar",
    due: "2026-12-27T17:00:00.000Z",
    labels: ["Backend (Teguh)", "Frontend (Raes)", "Libur Nataru"],
    desc: "Catatan: bertepatan dengan libur Natal dan Tahun Baru.",
    items: [
      { text: "Backend: Catat barang masuk dari supplier & barang keluar beralasan", done: false },
      { text: "Frontend: Halaman barang masuk/keluar & riwayat tiap barang", done: false },
    ],
  },
  {
    list: "Belum Mulai",
    name: "[Minggu 8 | 28 Des–3 Jan] Pelanggan & Penerimaan Servis",
    due: "2027-01-03T17:00:00.000Z",
    labels: ["Backend (Teguh)", "Frontend (Raes)", "Libur Nataru"],
    desc: "Catatan: bertepatan dengan libur Natal dan Tahun Baru.",
    items: [
      { text: "Backend: Data pelanggan, penerimaan unit servis, ID unit & tanda terima", done: false },
      { text: "Frontend: Halaman pelanggan & formulir terima servis cetak tanda terima", done: false },
    ],
  },
  {
    list: "Belum Mulai",
    name: "[Minggu 9 | 4–10 Jan] Proses Servis & Sparepart",
    due: "2027-01-10T17:00:00.000Z",
    labels: ["Backend (Teguh)", "Frontend (Raes)"],
    items: [
      { text: "Backend: Diagnosis, harga, status servis, permintaan sparepart & pengambilan unit", done: false },
      { text: "Frontend: Daftar/detail servis, ubah status & teks pesan WhatsApp", done: false },
    ],
  },
  {
    list: "Belum Mulai",
    name: "[Minggu 10 | 11–17 Jan] Penjualan & Kasir POS",
    due: "2027-01-17T17:00:00.000Z",
    labels: ["Backend (Teguh)", "Frontend (Raes)"],
    items: [
      { text: "Backend: Faktur, diskon, pembayaran (tunai/transfer/QRIS/bertahap), stok berkurang otomatis", done: false },
      { text: "Frontend: Halaman kasir penjualan dan cetak struk", done: false },
    ],
  },
  {
    list: "Belum Mulai",
    name: "[Minggu 11 | 18–24 Jan] Retur, Garansi & Stock Opname",
    due: "2027-01-24T17:00:00.000Z",
    labels: ["Backend (Teguh)", "Frontend (Raes)"],
    items: [
      { text: "Backend: Pembatalan penjualan, retur, klaim garansi & stock opname", done: false },
      { text: "Frontend: Halaman retur, garansi, dan stock opname", done: false },
    ],
  },
  {
    list: "Belum Mulai",
    name: "[Minggu 12 | 25–31 Jan] Keuangan, Kasir Harian & Hutang",
    due: "2027-01-31T17:00:00.000Z",
    labels: ["Backend (Teguh)", "Frontend (Raes)"],
    items: [
      { text: "Backend: Buka/tutup kasir, pengeluaran, hutang supplier & cocokkan mutasi bank", done: false },
      { text: "Frontend: Halaman kasir harian, pengeluaran, dan hutang", done: false },
    ],
  },
  {
    list: "Belum Mulai",
    name: "[Minggu 13 | 1–7 Feb] Laporan, Ekspor Excel & Dashboard",
    due: "2027-02-07T17:00:00.000Z",
    labels: ["Backend (Teguh)", "Frontend (Raes)"],
    items: [
      { text: "Backend: Laporan harian, ekspor Excel, rekap bulanan & backup otomatis", done: false },
      { text: "Frontend: Halaman laporan dan dashboard harian", done: false },
    ],
  },
  {
    list: "Belum Mulai",
    name: "[Minggu 14 | 8–14 Feb] Uji Coba (UAT) & Pemasangan di Toko",
    due: "2027-02-14T17:00:00.000Z",
    labels: ["Bersama"],
    items: [
      { text: "Staf Tianet mencoba aplikasi & perbaikan bug", done: false },
      { text: "Pemasangan di komputer toko & pelatihan staf", done: false },
    ],
  },
];

async function main() {
  const board = await post("/boards/", {
    name: "Sistem Informasi Tianet v1",
    defaultLists: false,
    defaultLabels: false,
    desc: "Jadwal kerja mingguan Sistem Informasi Tianet (Mulai 9 Nov 2026 – Target 14 Feb 2027).",
  });

  const listIds = {};
  const listNames = [
    "Belum Mulai",
    "Sedang Dikerjakan",
    "Revisi / Tertunda",
    "Selesai",
  ];

  for (let index = 0; index < listNames.length; index++) {
    const list = await post(`/boards/${board.id}/lists`, {
      name: listNames[index],
      pos: index + 1,
    });
    listIds[listNames[index]] = list.id;
  }

  const labelIds = {};
  const labelDefinitions = [
    ["Backend (Teguh)", "green"],
    ["Frontend (Raes)", "blue"],
    ["Bersama", "purple"],
    ["Libur Nataru", "orange"],
  ];

  for (const [name, color] of labelDefinitions) {
    const label = await post(`/boards/${board.id}/labels`, { name, color });
    labelIds[name] = label.id;
  }

  for (const cardData of CARDS) {
    const card = await post("/cards", {
      idList: listIds[cardData.list],
      name: cardData.name,
      desc: cardData.desc || "",
      due: cardData.due,
      idLabels: cardData.labels.map((name) => labelIds[name]).join(","),
    });

    if (cardData.items?.length) {
      const checklist = await post("/checklists", {
        idCard: card.id,
        name: "Rincian Tugas",
      });

      for (const item of cardData.items) {
        await post(`/checklists/${checklist.id}/checkItems`, {
          name: item.text,
          checked: item.done,
        });
      }
    }
  }

  console.log(`Selesai! Buka board Trello di: ${board.url}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
