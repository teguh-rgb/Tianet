function listMasterData(modelName, responseKey) {
  return async function listMaster(request, response) {
    const records = await request.app.locals.prisma[modelName].findMany({
      where: { aktif: true },
      orderBy: { nama: 'asc' },
      select: { id: true, nama: true },
    });
    return response.status(200).json({ [responseKey]: records });
  };
}

module.exports = {
  listKategori: listMasterData('kategori', 'kategori'),
  listMerek: listMasterData('merek', 'merek'),
  listSatuan: listMasterData('satuan', 'satuan'),
  listLokasi: listMasterData('lokasi', 'lokasi'),
};
