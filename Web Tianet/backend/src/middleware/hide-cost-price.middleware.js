function removeHargaModal(value) {
  if (Array.isArray(value)) return value.map(removeHargaModal);
  if (!value || typeof value !== 'object') return value;

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'hargaModal')
      .map(([key, nestedValue]) => [key, removeHargaModal(nestedValue)]),
  );
}

function hideCostPriceForTechnician(request, response, next) {
  const sendJson = response.json;
  response.json = function jsonWithoutCostPrice(body) {
    const isTechnician = request.user
      && request.user.peran.some((role) => role.kode === 'TEKNISI');

    return sendJson.call(this, isTechnician ? removeHargaModal(body) : body);
  };

  return next();
}

module.exports = { hideCostPriceForTechnician, removeHargaModal };
