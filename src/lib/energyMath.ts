export type EnergyEntryKind = 'daily' | 'baseline' | 'reset';

export type EnergyPlantGrouping = 'grouped' | 'combined';

export interface EnergyReadingRecord {
  id: string; // deterministic: `${machineId}_${reportDate}`
  companyCode: string;
  machineId: number;
  sectionId: number;
  reportDate: string; // YYYY-MM-DD (represents reportDate 06:00 AM -> next day 06:00 AM)
  readingDate: string; // YYYY-MM-DD (the 06:00 AM logging date = reportDate + 1 day)
  closingMwhText: string; // exact normalized string e.g. "1250.375"
  closingKwh: number; // exact integer kWh
  openingKwh: number | null; // previous day's 06:00 AM reading in exact integer kWh
  deltaKwh: number | null; // exact integer daily energy; null for baseline or missing previous day
  entryKind: EnergyEntryKind;
  preResetFinalKwh: number | null;
  newMeterStartKwh: number | null;
  notes: string;
  enteredByUid: string;
  enteredByEmail: string;
  enteredByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface EnergyReportSettingRecord {
  id: string; // "plant" or `section_${sectionId}`
  companyCode: string;
  scopeKey: string;
  greeting: string;
  unitLabel: string;
  includeBoldMarkers: boolean;
  plantGrouping: EnergyPlantGrouping;
  labelOverrides: Record<string, string>; // key = String(machineId), value = display label e.g. "Generator-1"
  updatedByUid: string;
  createdAt: string;
  updatedAt: string;
}

export const ENERGY_FIELD_LIMITS = {
  maxMwhTextLength: 24,
  maxNotesLength: 500,
  maxGreetingLength: 100,
  maxUnitLabelLength: 100,
  maxLabelLength: 80,
  maxMwhValue: 100_000_000,
  maxKwhValue: 100_000_000_000,
} as const;

export const ENERGY_DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
export const ENERGY_MWH_TEXT_PATTERN = /^[0-9]+(\.[0-9]{1,3})?$/;
export const ENERGY_REPORT_DIVIDER = '____________________________';

export type ParseMwhResult =
  | { ok: true; kwh: number; normalizedMwhText: string }
  | { ok: false; error: string };

/**
 * Parses a decimal MWh string strictly into an exact integer kWh value without floating-point math.
 * Accepts up to 3 decimal places (0.001 MWh = 1 kWh).
 */
export function parseMwhToIntegerKwh(raw: string): ParseMwhResult {
  const cleaned = (raw ?? '').trim().replace(/,/g, '').replace(/\s+/g, '');
  if (!cleaned) {
    return { ok: false, error: 'Enter a meter reading in MWh.' };
  }
  if (cleaned.startsWith('-')) {
    return { ok: false, error: 'Meter reading cannot be negative.' };
  }
  if (!/^[0-9]*(\.[0-9]*)?$/.test(cleaned) || cleaned === '.') {
    return { ok: false, error: 'Enter a valid numeric MWh value (e.g., 1250.375).' };
  }

  const [rawWhole = '0', rawFrac = ''] = cleaned.split('.');
  if (rawFrac.length > 3) {
    return {
      ok: false,
      error: 'Use up to 3 decimal places in MWh (e.g., 1250.375 = 1,250,375 kWh).',
    };
  }

  const strippedWhole = rawWhole.replace(/^0+/, '') || '0';
  const wholeInt = Number(strippedWhole);
  if (!Number.isSafeInteger(wholeInt) || wholeInt > ENERGY_FIELD_LIMITS.maxMwhValue) {
    return { ok: false, error: 'Reading value exceeds the supported meter range.' };
  }

  const paddedFrac = rawFrac.padEnd(3, '0');
  const fracInt = Number(paddedFrac);
  const kwh = wholeInt * 1000 + fracInt;

  if (!Number.isSafeInteger(kwh) || kwh > ENERGY_FIELD_LIMITS.maxKwhValue) {
    return { ok: false, error: 'Reading value exceeds the supported meter range.' };
  }

  const normalizedMwhText = formatKwhAsMwhExact(kwh);
  return { ok: true, kwh, normalizedMwhText };
}

/**
 * Formats an exact integer kWh value as a minimal exact MWh decimal string (no trailing zeros).
 * Examples: 20700 -> "20.7", 20750 -> "20.75", 20000 -> "20", 1250005 -> "1250.005".
 */
export function formatKwhAsMwhExact(kwh: number): string {
  const safe = Math.trunc(Number.isFinite(kwh) ? kwh : 0);
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 1000);
  const rem = abs % 1000;
  if (rem === 0) return `${sign}${whole}`;
  const frac = String(rem).padStart(3, '0').replace(/0+$/, '');
  return `${sign}${whole}.${frac}`;
}

/**
 * Formats an exact integer kWh value as a 1-decimal MWh string using exact integer half-away-from-zero rounding.
 * Examples: 20700 -> "20.7", 20750 -> "20.8", 20749 -> "20.7", 0 -> "0.0".
 */
export function formatKwhAsMwhOneDecimal(kwh: number): string {
  const safe = Math.trunc(Number.isFinite(kwh) ? kwh : 0);
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const tenths = Math.floor((abs + 50) / 100);
  const whole = Math.floor(tenths / 10);
  const dec = tenths % 10;
  return `${sign}${whole}.${dec}`;
}

/**
 * Returns the rounded tenths integer corresponding to formatKwhAsMwhOneDecimal (e.g. 20750 -> 208).
 */
export function roundKwhToMwhTenths(kwh: number): number {
  const safe = Math.trunc(Number.isFinite(kwh) ? kwh : 0);
  const sign = safe < 0 ? -1 : 1;
  const abs = Math.abs(safe);
  return sign * Math.floor((abs + 50) / 100);
}

/**
 * Formats an exact integer kWh value with comma thousand separators (e.g. 133200 -> "133,200").
 */
export function formatKwhInteger(kwh: number): string {
  const safe = Math.trunc(Number.isFinite(kwh) ? kwh : 0);
  return safe.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function isValidEnergyDate(dateStr: string): boolean {
  if (!ENERGY_DATE_PATTERN.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

export function getLocalTodayDateString(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateDays(isoDate: string, deltaDays: number): string {
  if (!isValidEnergyDate(isoDate)) return getLocalTodayDateString();
  const [y, m, d] = isoDate.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * At 6:00 AM on 27/12/2026, the completed 24-hour energy day being reported is 26/12/2026.
 */
export function getDefaultReportDate(now: Date = new Date()): string {
  return shiftDateDays(getLocalTodayDateString(now), -1);
}

/**
 * Returns the 6:00 AM logging date corresponding to a completed reportDate (reportDate + 1 day).
 */
export function getReadingEntryDate(reportDate: string): string {
  return shiftDateDays(reportDate, 1);
}

/**
 * Formats YYYY-MM-DD as DD/MM/YYYY for the daily report header.
 */
export function formatReportDateDMY(isoDate: string): string {
  if (!isValidEnergyDate(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Formats deterministic reading document ID: `${machineId}_${reportDate}`.
 */
export function buildEnergyReadingId(machineId: number, reportDate: string): string {
  return `${Math.trunc(machineId)}_${reportDate}`;
}

export type DeltaComputationStatus =
  | 'ok'
  | 'baseline'
  | 'missing_previous'
  | 'negative_delta'
  | 'invalid_reset';

export interface DeltaComputationResult {
  status: DeltaComputationStatus;
  deltaKwh: number | null;
  message?: string;
}

/**
 * Computes exact integer daily energy (kWh) from previous day's 6:00 AM reading.
 */
export function computeDailyEnergyDelta(params: {
  entryKind: EnergyEntryKind;
  openingKwh: number | null;
  closingKwh: number;
  preResetFinalKwh?: number | null;
  newMeterStartKwh?: number | null;
}): DeltaComputationResult {
  const { entryKind, openingKwh, closingKwh } = params;

  if (entryKind === 'baseline') {
    return {
      status: 'baseline',
      deltaKwh: null,
      message: 'Baseline opening meter reading (excluded from daily generation total).',
    };
  }

  if (entryKind === 'reset') {
    const preFinal =
      params.preResetFinalKwh !== undefined && params.preResetFinalKwh !== null
        ? Math.trunc(params.preResetFinalKwh)
        : null;
    const newStart =
      params.newMeterStartKwh !== undefined && params.newMeterStartKwh !== null
        ? Math.trunc(params.newMeterStartKwh)
        : 0;

    if (newStart < 0) {
      return {
        status: 'invalid_reset',
        deltaKwh: null,
        message: 'New meter start reading cannot be negative.',
      };
    }
    if (closingKwh < newStart) {
      return {
        status: 'invalid_reset',
        deltaKwh: null,
        message: 'Closing reading cannot be lower than the new meter start reading.',
      };
    }
    let oldSegmentKwh = 0;
    if (preFinal !== null) {
      if (openingKwh === null) {
        return {
          status: 'invalid_reset',
          deltaKwh: null,
          message: 'Previous day reading is needed to compute energy before meter reset.',
        };
      }
      if (preFinal < openingKwh) {
        return {
          status: 'invalid_reset',
          deltaKwh: null,
          message: 'Pre-reset final reading cannot be lower than the previous 6:00 AM reading.',
        };
      }
      oldSegmentKwh = preFinal - openingKwh;
    }

    const newSegmentKwh = closingKwh - newStart;
    return {
      status: 'ok',
      deltaKwh: oldSegmentKwh + newSegmentKwh,
    };
  }

  // Standard daily reading
  if (openingKwh === null || !Number.isFinite(openingKwh)) {
    return {
      status: 'missing_previous',
      deltaKwh: null,
      message: 'Previous day 6:00 AM reading is missing. Log previous day or mark as Baseline.',
    };
  }

  const diff = Math.trunc(closingKwh) - Math.trunc(openingKwh);
  if (diff < 0) {
    return {
      status: 'negative_delta',
      deltaKwh: null,
      message: `Reading is lower than previous 6:00 AM value (${formatKwhAsMwhExact(openingKwh)} MWh). Fix the typo or switch to Meter Reset.`,
    };
  }

  return { status: 'ok', deltaKwh: diff };
}

export interface ReportEngineLine {
  machineId: number;
  label: string;
  sectionId: number;
  sectionName: string;
  sectionCode: string;
  deltaKwh: number | null; // null if baseline / missing / unlogged
  status: 'ok' | 'baseline' | 'missing_previous' | 'pending' | 'error';
}

export interface GenerateReportOptions {
  greeting: string;
  unitLabel: string;
  reportDate: string; // YYYY-MM-DD
  scopeMode: 'section' | 'plant';
  plantGrouping: EnergyPlantGrouping;
  includeBoldMarkers: boolean;
  lines: ReportEngineLine[];
}

export interface GeneratedReportResult {
  text: string;
  totalKwh: number;
  displayedMwhTenthsSum: number;
  exactTotalRoundedTenths: number;
  hasRoundingVariance: boolean;
  includedEngineCount: number;
  pendingEngineCount: number;
}

function wrapBold(value: string, bold: boolean): string {
  return bold ? `*${value}*` : value;
}

/**
 * Generates the exact ready-to-copy Daily Energy Report text matching the plant's WhatsApp format.
 */
export function formatDailyEnergyReport(options: GenerateReportOptions): GeneratedReportResult {
  const bold = options.includeBoldMarkers;
  const greeting = (options.greeting || 'DGM Sir').trim();
  const unitLabel = (options.unitLabel || '').trim();
  const dateDmy = formatReportDateDMY(options.reportDate);

  const out: string[] = [];
  if (greeting) {
    out.push(greeting);
  }
  out.push('Daily Energy report');
  out.push('');

  if (options.scopeMode === 'section') {
    const unitDisplay = unitLabel || '01';
    out.push(`Unit -${wrapBold(unitDisplay, bold)}`);
  } else {
    const plantDisplay = unitLabel || 'All Units';
    out.push(`Plant -${wrapBold(plantDisplay, bold)}`);
  }
  out.push(`Date: ${wrapBold(dateDmy, bold)}`);
  out.push('');

  const validLines = options.lines.filter((l) => l.status === 'ok' && l.deltaKwh !== null);
  const pendingCount = options.lines.length - validLines.length;

  let totalKwh = 0;
  let displayedMwhTenthsSum = 0;

  const formatLine = (line: ReportEngineLine) => {
    const val = formatKwhAsMwhOneDecimal(line.deltaKwh!);
    return `${line.label} = ${wrapBold(val, bold)}  mwh`;
  };

  if (options.scopeMode === 'plant' && options.plantGrouping === 'grouped') {
    const groups = new Map<
      number,
      { sectionName: string; sectionCode: string; items: ReportEngineLine[] }
    >();
    for (const line of options.lines) {
      if (!groups.has(line.sectionId)) {
        groups.set(line.sectionId, {
          sectionName: line.sectionName,
          sectionCode: line.sectionCode,
          items: [],
        });
      }
      groups.get(line.sectionId)!.items.push(line);
    }

    const groupList = Array.from(groups.values());
    groupList.forEach((group, idx) => {
      const headerLabel = group.sectionName || group.sectionCode || 'Section';
      out.push(wrapBold(headerLabel, bold));
      let secKwh = 0;
      let hasAny = false;
      for (const item of group.items) {
        if (item.status === 'ok' && item.deltaKwh !== null) {
          hasAny = true;
          secKwh += item.deltaKwh;
          totalKwh += item.deltaKwh;
          displayedMwhTenthsSum += roundKwhToMwhTenths(item.deltaKwh);
          out.push(formatLine(item));
        }
      }
      if (!hasAny) {
        out.push('(No daily readings logged)');
      } else {
        out.push(`Subtotal = ${wrapBold(formatKwhInteger(secKwh), bold)} kwh`);
      }
      if (idx < groupList.length - 1) {
        out.push('');
      }
    });
  } else {
    if (validLines.length === 0) {
      out.push('(No daily readings logged)');
    } else {
      for (const item of validLines) {
        totalKwh += item.deltaKwh!;
        displayedMwhTenthsSum += roundKwhToMwhTenths(item.deltaKwh!);
        out.push(formatLine(item));
      }
    }
  }

  out.push(ENERGY_REPORT_DIVIDER);
  const totalLabel = options.scopeMode === 'plant' ? 'Grand Total       =' : 'Total             =';
  out.push(`${totalLabel} ${wrapBold(formatKwhInteger(totalKwh), bold)} kwh`);

  const exactTotalRoundedTenths = roundKwhToMwhTenths(totalKwh);
  const hasRoundingVariance = displayedMwhTenthsSum !== exactTotalRoundedTenths;

  return {
    text: out.join('\n'),
    totalKwh,
    displayedMwhTenthsSum,
    exactTotalRoundedTenths,
    hasRoundingVariance,
    includedEngineCount: validLines.length,
    pendingEngineCount: pendingCount,
  };
}

/**
 * Formats a compact report label suggestion from an engine name/code.
 * e.g. "Generator-1" stays "Generator-1".
 */
export function getDefaultEngineReportLabel(
  machineId: number,
  name: string,
  overrides?: Record<string, string>
): string {
  const custom = overrides?.[String(machineId)]?.trim();
  if (custom) return custom.slice(0, ENERGY_FIELD_LIMITS.maxLabelLength);
  return (name || `Engine-${machineId}`).trim().slice(0, ENERGY_FIELD_LIMITS.maxLabelLength);
}

/**
 * Extracts a clean suggested Unit label from a Section code or name (e.g. "UNIT-04" -> "04").
 */
export function deriveDefaultUnitLabel(section?: { code?: string; name?: string } | null): string {
  if (!section) return 'All Units';
  const name = (section.name || '').trim();
  const code = (section.code || '').trim();
  const match = `${name} ${code}`.match(/(?:unit|plant|line)[\s\-_]*([0-9]{1,3}|[A-Za-z0-9]+)/i);
  if (match && match[1]) return match[1].slice(0, ENERGY_FIELD_LIMITS.maxUnitLabelLength);
  return (name || code || '01').slice(0, ENERGY_FIELD_LIMITS.maxUnitLabelLength);
}

export interface PlantSectionSummary {
  id: number;
  code: string;
  name: string;
}

export interface PlantEngineSummary {
  id: number;
  name: string;
  sectionId: number;
}

export interface PlantDraftOverride {
  deltaKwh: number | null;
  status: ReportEngineLine['status'];
  label?: string;
}

export interface PlantActiveTemplateOverride {
  sectionId: number;
  greeting: string;
  unitLabel: string;
  includeBoldMarkers: boolean;
  labelOverrides?: Record<string, string>;
}

export interface PlantWiseEnergyReportItem {
  sectionId: number;
  sectionCode: string;
  sectionName: string;
  greeting: string;
  unitLabel: string;
  includeBoldMarkers: boolean;
  engineCount: number;
  includedEngineCount: number;
  pendingEngineCount: number;
  totalKwh: number;
  totalMwhExact: string;
  hasRoundingVariance: boolean;
  displayedMwhTenthsSum: number;
  boldText: string;
  plainText: string;
}

/**
 * Generates independent, separated Daily Energy Reports per Plant (Section/Unit),
 * matching the exact `Unit -*XX*` WhatsApp report template for each plant.
 */
export function buildPlantWiseEnergyReports(params: {
  sections: PlantSectionSummary[];
  engines: PlantEngineSummary[];
  reportDate: string;
  prevReadings: Record<number, EnergyReadingRecord>;
  currReadings: Record<number, EnergyReadingRecord>;
  allSettings: Record<string, EnergyReportSettingRecord>;
  draftOverrides?: Record<number, PlantDraftOverride>;
  activeSectionOverride?: PlantActiveTemplateOverride | null;
  isSectionScoped?: boolean;
}): PlantWiseEnergyReportItem[] {
  const {
    sections,
    engines,
    reportDate,
    prevReadings,
    currReadings,
    allSettings,
    draftOverrides,
    activeSectionOverride,
    isSectionScoped = false,
  } = params;

  const validSectionsById = new Map<number, PlantSectionSummary>();
  for (const sec of sections) {
    if (sec.id > 0) validSectionsById.set(sec.id, sec);
  }

  const enginesBySection = new Map<number, PlantEngineSummary[]>();
  for (const eng of engines) {
    const sid = Number(eng.sectionId) || 0;
    if (sid <= 0 || !validSectionsById.has(sid)) continue;
    const list = enginesBySection.get(sid) || [];
    list.push(eng);
    enginesBySection.set(sid, list);
  }

  const orderedSections: PlantSectionSummary[] = [];
  const seenSectionIds = new Set<number>();
  for (const sec of sections) {
    if (!seenSectionIds.has(sec.id) && (enginesBySection.get(sec.id)?.length || 0) > 0) {
      orderedSections.push(sec);
      seenSectionIds.add(sec.id);
    }
  }

  const plantFallback = !isSectionScoped ? allSettings['plant'] : undefined;

  return orderedSections.map((sec) => {
    const secSetting = allSettings[`section_${sec.id}`];
    const isOverridden = Boolean(
      activeSectionOverride && activeSectionOverride.sectionId === sec.id
    );

    const greeting = isOverridden
      ? activeSectionOverride!.greeting
      : secSetting?.greeting ?? plantFallback?.greeting ?? 'DGM Sir';

    const unitLabel = isOverridden
      ? activeSectionOverride!.unitLabel
      : (secSetting?.unitLabel || '').trim() || deriveDefaultUnitLabel(sec);

    const includeBoldMarkers = isOverridden
      ? activeSectionOverride!.includeBoldMarkers
      : secSetting?.includeBoldMarkers ?? plantFallback?.includeBoldMarkers ?? true;

    const mergedLabelOverrides: Record<string, string> = {
      ...(plantFallback?.labelOverrides || {}),
      ...(secSetting?.labelOverrides || {}),
      ...(isOverridden ? activeSectionOverride!.labelOverrides || {} : {}),
    };

    const sortedEngines = [...(enginesBySection.get(sec.id) || [])].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true })
    );

    const lines: ReportEngineLine[] = sortedEngines.map((eng) => {
      const draft = draftOverrides?.[eng.id];
      if (draft) {
        return {
          machineId: eng.id,
          label:
            draft.label ?? getDefaultEngineReportLabel(eng.id, eng.name, mergedLabelOverrides),
          sectionId: sec.id,
          sectionName: sec.name,
          sectionCode: sec.code,
          deltaKwh: draft.deltaKwh,
          status: draft.status,
        };
      }

      const curr = currReadings[eng.id] || null;
      const prev = prevReadings[eng.id] || null;
      const label = getDefaultEngineReportLabel(eng.id, eng.name, mergedLabelOverrides);

      if (!curr) {
        return {
          machineId: eng.id,
          label,
          sectionId: sec.id,
          sectionName: sec.name,
          sectionCode: sec.code,
          deltaKwh: null,
          status: 'pending',
        };
      }

      const deltaRes = computeDailyEnergyDelta({
        entryKind: curr.entryKind,
        openingKwh: prev ? prev.closingKwh : curr.openingKwh,
        closingKwh: curr.closingKwh,
        preResetFinalKwh: curr.preResetFinalKwh,
        newMeterStartKwh: curr.newMeterStartKwh,
      });

      const status: ReportEngineLine['status'] =
        deltaRes.status === 'ok'
          ? 'ok'
          : deltaRes.status === 'baseline'
          ? 'baseline'
          : deltaRes.status === 'missing_previous'
          ? 'missing_previous'
          : 'error';

      return {
        machineId: eng.id,
        label,
        sectionId: sec.id,
        sectionName: sec.name,
        sectionCode: sec.code,
        deltaKwh: deltaRes.status === 'ok' ? deltaRes.deltaKwh : null,
        status,
      };
    });

    const boldResult = formatDailyEnergyReport({
      greeting,
      unitLabel,
      reportDate,
      scopeMode: 'section',
      plantGrouping: 'grouped',
      includeBoldMarkers,
      lines,
    });

    const plainResult = formatDailyEnergyReport({
      greeting,
      unitLabel,
      reportDate,
      scopeMode: 'section',
      plantGrouping: 'grouped',
      includeBoldMarkers: false,
      lines,
    });

    return {
      sectionId: sec.id,
      sectionCode: sec.code,
      sectionName: sec.name,
      greeting,
      unitLabel,
      includeBoldMarkers,
      engineCount: sortedEngines.length,
      includedEngineCount: boldResult.includedEngineCount,
      pendingEngineCount: boldResult.pendingEngineCount,
      totalKwh: boldResult.totalKwh,
      totalMwhExact: formatKwhAsMwhExact(boldResult.totalKwh),
      hasRoundingVariance: boldResult.hasRoundingVariance,
      displayedMwhTenthsSum: boldResult.displayedMwhTenthsSum,
      boldText: boldResult.text,
      plainText: plainResult.text,
    };
  });
}

/**
 * Joins multiple separated plant-wise reports cleanly for a one-click Copy All action.
 */
export function joinPlantWiseReportsText(
  reports: PlantWiseEnergyReportItem[],
  mode: 'bold' | 'plain'
): string {
  return reports
    .map((item) => (mode === 'bold' ? item.boldText : item.plainText))
    .filter(Boolean)
    .join('\n\n\n');
}
