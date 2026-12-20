function isValidNonNegativeDecimal(value, precision, scale) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return false;
  if (value >= 10 ** (precision - scale)) return false;

  const [mantissa, exponentText] = value.toString().toLowerCase().split('e');
  const exponent = exponentText === undefined ? 0 : Number(exponentText);
  const fractionalDigits = mantissa.includes('.') ? mantissa.split('.')[1].length : 0;
  return Math.max(0, fractionalDigits - exponent) <= scale;
}

module.exports = { isValidNonNegativeDecimal };
