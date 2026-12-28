import { describe, expect, it } from 'vitest';
import {
  computeDailyEnergyDelta,
  formatDailyEnergyReport,
  formatKwhAsMwhExact,
  formatKwhAsMwhOneDecimal,
  formatKwhInteger,
  formatReportDateDMY,
  getDefaultReportDate,
  getReadingEntryDate,
  parseMwhToIntegerKwh,
  shiftDateDays,
} from './energyMath.ts';

describe('energyMath exact integer kWh parser', () => {
  it('parses decimal MWh values without floating point errors', () => {
    expect(parseMwhToIntegerKwh('1.005')).toEqual({
      ok: true,
      kwh: 1005,
      normalizedMwhText: '1.005',
    });
    expect(parseMwhToIntegerKwh('20.7')).toEqual({
      ok: true,
      kwh: 20700,
      normalizedMwhText: '20.7',
    });
    expect(parseMwhToIntegerKwh('1,250.375')).toEqual({
      ok: true,
      kwh: 1250375,
      normalizedMwhText: '1250.375',
    });
    expect(parseMwhToIntegerKwh('0')).toEqual({
      ok: true,
      kwh: 0,
      normalizedMwhText: '0',
    });
    expect(parseMwhToIntegerKwh('12.300')).toEqual({
      ok: true,
      kwh: 12300,
      normalizedMwhText: '12.3',
    });
  });

  it('rejects negative values, invalid strings, and > 3 decimals', () => {
    expect(parseMwhToIntegerKwh('-5.2').ok).toBe(false);
    expect(parseMwhToIntegerKwh('abc').ok).toBe(false);
    expect(parseMwhToIntegerKwh('12.3456').ok).toBe(false);
    expect(parseMwhToIntegerKwh('').ok).toBe(false);
    expect(parseMwhToIntegerKwh('.').ok).toBe(false);
  });

  it('formats 1-decimal MWh with half-away-from-zero integer rounding', () => {
    expect(formatKwhAsMwhOneDecimal(20700)).toBe('20.7');
    expect(formatKwhAsMwhOneDecimal(20749)).toBe('20.7');
    expect(formatKwhAsMwhOneDecimal(20750)).toBe('20.8');
    expect(formatKwhAsMwhOneDecimal(0)).toBe('0.0');
    expect(formatKwhAsMwhExact(20700)).toBe('20.7');
    expect(formatKwhAsMwhExact(20000)).toBe('20');
    expect(formatKwhInteger(133200)).toBe('133,200');
  });
});

describe('energyMath dates (6:00 AM previous-day convention)', () => {
  it('defaults report date to previous day and entry date to reportDate + 1', () => {
    const now = new Date(2026, 11, 27, 6, 15, 0); // 27 Dec 2026, 06:15 AM
    expect(getDefaultReportDate(now)).toBe('2026-12-26');
    expect(getReadingEntryDate('2026-12-26')).toBe('2026-12-27');
    expect(formatReportDateDMY('2026-12-26')).toBe('26/12/2026');
    expect(shiftDateDays('2027-01-01', -1)).toBe('2026-12-31');
  });
});

describe('energyMath daily deltas & meter reset', () => {
  it('avoids floating point drift like 26.5 - 5.8', () => {
    const open = parseMwhToIntegerKwh('5.8');
    const close = parseMwhToIntegerKwh('26.5');
    if (!open.ok || !close.ok) throw new Error('parse failed');
    const res = computeDailyEnergyDelta({
      entryKind: 'daily',
      openingKwh: open.kwh,
      closingKwh: close.kwh,
    });
    expect(res).toEqual({ status: 'ok', deltaKwh: 20700 });
  });

  it('flags missing previous day and negative readings cleanly', () => {
    expect(
      computeDailyEnergyDelta({ entryKind: 'daily', openingKwh: null, closingKwh: 50000 }).status
    ).toBe('missing_previous');
    expect(
      computeDailyEnergyDelta({ entryKind: 'daily', openingKwh: 50000, closingKwh: 49999 }).status
    ).toBe('negative_delta');
    expect(
      computeDailyEnergyDelta({ entryKind: 'baseline', openingKwh: null, closingKwh: 50000 })
    ).toEqual({
      status: 'baseline',
      deltaKwh: null,
      message: 'Baseline opening meter reading (excluded from daily generation total).',
    });
  });

  it('calculates exact split-day energy on meter reset', () => {
    const res = computeDailyEnergyDelta({
      entryKind: 'reset',
      openingKwh: 995_000,
      preResetFinalKwh: 999_999,
      newMeterStartKwh: 0,
      closingKwh: 12_345,
    });
    expect(res).toEqual({ status: 'ok', deltaKwh: 17_344 });
  });
});

describe('formatDailyEnergyReport exact user example match', () => {
  it('matches the requested Unit -04 WhatsApp report format character-for-character', () => {
    const lines = [
      { machineId: 1, label: 'Generator-1', sectionId: 4, sectionName: 'Unit 04', sectionCode: 'U04', deltaKwh: 20700, status: 'ok' as const },
      { machineId: 2, label: 'Generator-2', sectionId: 4, sectionName: 'Unit 04', sectionCode: 'U04', deltaKwh: 22200, status: 'ok' as const },
      { machineId: 3, label: 'Generator-3', sectionId: 4, sectionName: 'Unit 04', sectionCode: 'U04', deltaKwh: 26500, status: 'ok' as const },
      { machineId: 4, label: 'Generator-4', sectionId: 4, sectionName: 'Unit 04', sectionCode: 'U04', deltaKwh: 26400, status: 'ok' as const },
      { machineId: 5, label: 'Generator-5', sectionId: 4, sectionName: 'Unit 04', sectionCode: 'U04', deltaKwh: 26200, status: 'ok' as const },
      { machineId: 6, label: 'Generator-6', sectionId: 4, sectionName: 'Unit 04', sectionCode: 'U04', deltaKwh: 11200, status: 'ok' as const },
    ];

    const report = formatDailyEnergyReport({
      greeting: 'DGM Sir',
      unitLabel: '04',
      reportDate: '2026-12-26',
      scopeMode: 'section',
      plantGrouping: 'grouped',
      includeBoldMarkers: true,
      lines,
    });

    const expected = [
      'DGM Sir',
      'Daily Energy report',
      '',
      'Unit -*04*',
      'Date: *26/12/2026*',
      '',
      'Generator-1 = *20.7*  mwh',
      'Generator-2 = *22.2*  mwh',
      'Generator-3 = *26.5*  mwh',
      'Generator-4 = *26.4*  mwh',
      'Generator-5 = *26.2*  mwh',
      'Generator-6 = *11.2*  mwh',
      '____________________________',
      'Total             = *133,200* kwh',
    ].join('\n');

    expect(report.text).toBe(expected);
    expect(report.totalKwh).toBe(133200);
    expect(report.hasRoundingVariance).toBe(false);
  });

  it('detects 3-decimal rounding variance while keeping exact kWh total', () => {
    const lines = [
      { machineId: 1, label: 'Generator-1', sectionId: 4, sectionName: 'Unit 04', sectionCode: 'U04', deltaKwh: 1240, status: 'ok' as const },
      { machineId: 2, label: 'Generator-2', sectionId: 4, sectionName: 'Unit 04', sectionCode: 'U04', deltaKwh: 1240, status: 'ok' as const },
    ];
    const report = formatDailyEnergyReport({
      greeting: 'DGM Sir',
      unitLabel: '04',
      reportDate: '2026-12-26',
      scopeMode: 'section',
      plantGrouping: 'grouped',
      includeBoldMarkers: false,
      lines,
    });
    expect(report.totalKwh).toBe(2480);
    expect(report.displayedMwhTenthsSum).toBe(24); // 1.2 + 1.2
    expect(report.exactTotalRoundedTenths).toBe(25); // 2.48 -> 2.5
    expect(report.hasRoundingVariance).toBe(true);
    expect(report.text).toContain('Total             = 2,480 kwh');
  });

  it('supports grouped plant-wide report with section subtotals and grand total', () => {
    const lines = [
      { machineId: 1, label: 'Generator-1', sectionId: 1, sectionName: 'Unit 01', sectionCode: 'U01', deltaKwh: 10500, status: 'ok' as const },
      { machineId: 2, label: 'Generator-2', sectionId: 2, sectionName: 'Unit 02', sectionCode: 'U02', deltaKwh: 20250, status: 'ok' as const },
    ];
    const report = formatDailyEnergyReport({
      greeting: 'DGM Sir',
      unitLabel: 'All Units',
      reportDate: '2026-12-26',
      scopeMode: 'plant',
      plantGrouping: 'grouped',
      includeBoldMarkers: true,
      lines,
    });
    expect(report.text).toContain('Plant -*All Units*');
    expect(report.text).toContain('*Unit 01*');
    expect(report.text).toContain('Subtotal = *10,500* kwh');
    expect(report.text).toContain('*Unit 02*');
    expect(report.text).toContain('Subtotal = *20,250* kwh');
    expect(report.text).toContain('Grand Total       = *30,750* kwh');
  });
});
