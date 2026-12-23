const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { ExcelParserStrategy } = require('../dist/modules/parser/strategies/excel-parser.strategy');
const { DomainPricingEngine } = require('../dist/domain/pricing-engine.service');

function runGoldenBenchmark() {
  const parser = new ExcelParserStrategy();
  const engine = new DomainPricingEngine();
  const tnDir = path.resolve(__dirname, '../../tn');
  if (!fs.existsSync(tnDir)) {
    console.log('[SKIP] Golden benchmark: cần file bảng giá thật trong tn/ (máy này không có)');
    return;
  }

  const expectedWorkbooks = [
    { file: 'KANGO FWD HAN UPS 24 AUG 2026.xlsx', pid: 'KANGO', minItems: 400, minComms: 2 },
    { file: 'MKLOG.xlsx', pid: 'MKLOG', minItems: 1500, minComms: 65 },
    { file: 'PARCEL D2D SERVICE - LOGASIA OCT 05 2026.xlsx', pid: 'LOGASIA', minItems: 2100, minComms: 2 },
    { file: 'SPT_BGDL_HÃNG_19.10.xlsx', pid: 'SPT', minItems: 1800, minComms: 20 },
  ];

  const parsedByPid = {};
  for (const spec of expectedWorkbooks) {
    const buf = fs.readFileSync(path.join(tnDir, spec.file));
    const wb = parser.parseWorkbook(buf, spec.pid, spec.pid);
    const comms = wb.surcharges.filter((s) => s.ruleCategory === 'COMMODITY');
    assert(wb.items.length >= spec.minItems, `${spec.pid}: expected >= ${spec.minItems} items, got ${wb.items.length}`);
    assert(comms.length >= spec.minComms, `${spec.pid}: expected >= ${spec.minComms} commodities, got ${comms.length}`);
    parsedByPid[spec.pid] = { wb, comms };
    console.log(`[PASS] Workbook ${spec.pid}: ${wb.items.length} rates, ${comms.length} commodities`);
  }

  // Golden Case 1: MKLOG Sơn Gel weight-tiered surcharge (<5kg=300k, >5-20kg=500k, >20kg=700k)
  const sonGel = parsedByPid.MKLOG.comms.find((c) => /Sơn Gel/i.test(c.commodityNameVi || ''));
  assert(sonGel && sonGel.tiersJson, 'MKLOG Sơn Gel must have tiersJson');
  const parsedSonGelTiers = JSON.parse(sonGel.tiersJson);
  assert(
    parsedSonGelTiers.weightTiers.some((t) => t.minKg === 5 && t.maxKg === 20 && t.amount === 500000),
    `Expected exact tier {5..20 => 500000}, got ${sonGel.tiersJson}`,
  );
  const rateSample = {
    id: 'r1',
    partnerId: 'MKLOG',
    partnerName: 'MKLOG',
    carrierCode: 'SPECIAL',
    serviceCode: 'MKLOG_AIR_UC_METRO',
    serviceName: 'AIR ÚC METRO',
    regionCode: 'AU',
    destZone: 'METRO',
    weightFrom: 0,
    weightTo: 30,
    minBillableWeight: null,
    rateUnit: 'PER_KG',
    currency: 'VND',
    baseRate: 250000,
    fuelStatus: 'INCLUDED',
    fuelRatePercent: 0,
    vatStatus: 'EXCL',
    vatRatePercent: 8,
    dimDivisor: 5000,
    sourceSheetName: 'AIR ÚC',
    sourceCellAddress: 'B5',
    provenance: {
      provenanceType: 'EXCEL_CELL',
      sourceSheetName: 'AIR ÚC',
      cellAddress: 'B5',
      rawTextValue: '250000',
    },
  };
  const sonGelModel = {
    partnerId: 'MKLOG',
    commodityCode: sonGel.commodityCode,
    commodityNameVi: sonGel.commodityNameVi,
    surchargeAmount: sonGel.surchargeAmount,
    surchargeUnit: sonGel.surchargeUnit,
    currency: sonGel.currency || 'VND',
    tiersJson: sonGel.tiersJson,
  };

  const q3kg = engine.calculateQuote(
    { serviceCode: 'MKLOG_AIR_UC_METRO', region: 'AU', weightKg: 3, commodityCode: sonGel.commodityCode, requireVat: false },
    [rateSample],
    [sonGelModel],
    new Map(),
    [],
  );
  assert.strictEqual(q3kg.level3FinalAllin, 250000 * 3 + 300000, '3kg Sơn Gel must add 300k');

  const q12kg = engine.calculateQuote(
    { serviceCode: 'MKLOG_AIR_UC_METRO', region: 'AU', weightKg: 12, commodityCode: sonGel.commodityCode, requireVat: false },
    [rateSample],
    [sonGelModel],
    new Map(),
    [],
  );
  assert.strictEqual(q12kg.level3FinalAllin, 250000 * 12 + 500000, '12kg Sơn Gel must jump to 500k tier');
  console.log('[PASS] Golden Case 1: Sơn Gel tiered surcharge (3kg=300k, 12kg=500k)');

  // Golden Case 2: Conditional foreign fee ("80 GBP return") stays in CONDITION_NOTE (not COMMODITY) + FX guard works for active foreign commodities
  const ukReturnNote = parsedByPid.MKLOG.wb.surcharges.find(
    (c) => c.currency === 'GBP' && c.ruleCategory === 'CONDITION_NOTE' && c.chargeScope === 'SHIPMENT_CONDITIONAL',
  );
  assert(ukReturnNote && ukReturnNote.surchargeAmount === 80, 'MKLOG AIR UK 80 GBP return fee must be CONDITION_NOTE');
  assert(!parsedByPid.MKLOG.comms.some((c) => c.currency === 'GBP'), '80 GBP conditional fee must NOT pollute COMMODITY dropdown');
  const ukModel = {
    partnerId: 'MKLOG',
    commodityCode: ukReturnNote.commodityCode,
    commodityNameVi: ukReturnNote.commodityNameVi,
    surchargeAmount: ukReturnNote.surchargeAmount,
    surchargeUnit: ukReturnNote.surchargeUnit,
    currency: 'GBP',
  };

  const qNoFx = engine.calculateQuote(
    { serviceCode: 'MKLOG_AIR_UC_METRO', region: 'AU', weightKg: 2, commodityCode: ukReturnNote.commodityCode, requireVat: false },
    [rateSample],
    [ukModel],
    new Map(),
    [],
  );
  assert.strictEqual(qNoFx.isQuotable, false, '80 GBP without FX rate must lock quote');

  const qWithFx = engine.calculateQuote(
    { serviceCode: 'MKLOG_AIR_UC_METRO', region: 'AU', weightKg: 2, commodityCode: ukReturnNote.commodityCode, requireVat: false },
    [rateSample],
    [ukModel],
    new Map(),
    [],
    { fxRates: { GBP: 32500 } },
  );
  assert.strictEqual(qWithFx.isQuotable, true, '80 GBP with FX=32500 must be quotable');
  assert.strictEqual(qWithFx.level3FinalAllin, 250000 * 2 + 80 * 32500, '80 GBP * 32500 = 2,600,000 VND');
  console.log('[PASS] Golden Case 2: Foreign-currency guard & FX conversion (80 GBP * 32,500 = 2,600,000 đ)');

  // Golden Case 3: LOGASIA 100 CAD surcharge
  const logCad = parsedByPid.LOGASIA.comms.find((c) => c.currency === 'CAD');
  assert(logCad && logCad.surchargeAmount === 100, 'LOGASIA Large Package must be 100 CAD');
  console.log('[PASS] Golden Case 3: LOGASIA 100 CAD currency preserved');

  console.log('ALL GOLDEN BENCHMARK CHECKS PASSED!');
}

runGoldenBenchmark();
