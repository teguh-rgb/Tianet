async function listRoles(request, response) {
  const roles = await request.app.locals.prisma.peran.findMany({
    orderBy: { nama: 'asc' },
    select: {
      id: true,
      kode: true,
      nama: true,
    },
  });
  return response.status(200).json({ peran: roles });
}

module.exports = { listRoles };
