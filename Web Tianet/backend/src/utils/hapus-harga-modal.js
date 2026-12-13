function hapusHargaModal(user, barang) {
  const hanyaTeknisi = Array.isArray(user.peran)
    && user.peran.length > 0
    && user.peran.every((kode) => kode === 'TEKNISI');
  if (!hanyaTeknisi || !barang || typeof barang !== 'object' || Array.isArray(barang)) {
    return barang;
  }

  const { hargaModal, laba, ...barangAman } = barang;
  return barangAman;
}

module.exports = { hapusHargaModal };
