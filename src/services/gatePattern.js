function normalizeGatePattern(formData = {}) {
  if (formData.structureType !== 'zartprofil' && formData.gatePattern === 'T7 – vízszintes') {
    return { ...formData, gatePattern: 'T7 – függőleges' };
  }
  return formData;
}

module.exports = { normalizeGatePattern };
