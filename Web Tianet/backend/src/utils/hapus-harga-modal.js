function hapusHargaModal(user, barang) {
  const punyaTeknisi = Boolean(user)
    && Array.isArray(user.peran)
    && user.peran.includes('TEKNISI');
  if (!punyaTeknisi || !barang || typeof barang !== 'object' || Array.isArray(barang)) {
    return barang;
  }

  const { hargaModal, laba, ...barangAman } = barang;
  return barangAman;
}

module.exports = { hapusHargaModal };
