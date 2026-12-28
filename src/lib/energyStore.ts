import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ENERGY_FIELD_LIMITS,
  type EnergyEntryKind,
  type EnergyPlantGrouping,
  type EnergyReadingRecord,
  type EnergyReportSettingRecord,
  buildEnergyReadingId,
  computeDailyEnergyDelta,
  getReadingEntryDate,
  isValidEnergyDate,
  parseMwhToIntegerKwh,
  shiftDateDays,
} from './energyMath.ts';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  isFirebaseConfigured,
} from './firebase.ts';
import { normalizeCompanyCodeForDoc } from './firestoreStore.ts';

const LOCAL_READINGS_PREFIX = 'cmms_energy_readings_v1_';
const LOCAL_SETTINGS_PREFIX = 'cmms_energy_settings_v1_';
const MAX_LOCAL_READINGS = 1500;

function toIsoString(ts: unknown): string {
  if (!ts) return new Date().toISOString();
  if (typeof ts === 'string') return ts;
  if (ts instanceof Timestamp) return ts.toDate().toISOString();
  if (typeof (ts as { toDate?: () => Date })?.toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function readLocalJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in demo/fallback mode
  }
}

function mapDocToReading(id: string, data: Record<string, any>): EnergyReadingRecord {
  return {
    id: String(data.id || id),
    companyCode: String(data.companyCode || ''),
    machineId: Number(data.machineId) || 0,
    sectionId: Number(data.sectionId) || 0,
    reportDate: String(data.reportDate || ''),
    readingDate: String(data.readingDate || ''),
    closingMwhText: String(data.closingMwhText || '0'),
    closingKwh: Math.trunc(Number(data.closingKwh) || 0),
    openingKwh:
      data.openingKwh === null || data.openingKwh === undefined
        ? null
        : Math.trunc(Number(data.openingKwh)),
    deltaKwh:
      data.deltaKwh === null || data.deltaKwh === undefined
        ? null
        : Math.trunc(Number(data.deltaKwh)),
    entryKind:
      data.entryKind === 'baseline' || data.entryKind === 'reset' ? data.entryKind : 'daily',
    preResetFinalKwh:
      data.preResetFinalKwh === null || data.preResetFinalKwh === undefined
        ? null
        : Math.trunc(Number(data.preResetFinalKwh)),
    newMeterStartKwh:
      data.newMeterStartKwh === null || data.newMeterStartKwh === undefined
        ? null
        : Math.trunc(Number(data.newMeterStartKwh)),
    notes: String(data.notes || ''),
    enteredByUid: String(data.enteredByUid || ''),
    enteredByEmail: String(data.enteredByEmail || ''),
    enteredByName: String(data.enteredByName || 'Operator'),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

function sanitizeLabelOverrides(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 200) break;
    const cleanKey = k.trim();
    if (!/^[0-9]{1,12}$/.test(cleanKey)) continue;
    const cleanVal = String(v ?? '').trim().slice(0, ENERGY_FIELD_LIMITS.maxLabelLength);
    if (cleanVal) {
      out[cleanKey] = cleanVal;
      count += 1;
    }
  }
  return out;
}

function mapDocToSetting(id: string, data: Record<string, any>): EnergyReportSettingRecord {
  return {
    id: String(data.id || id),
    companyCode: String(data.companyCode || ''),
    scopeKey: String(data.scopeKey || id),
    greeting: String(data.greeting ?? 'DGM Sir').slice(0, ENERGY_FIELD_LIMITS.maxGreetingLength),
    unitLabel: String(data.unitLabel ?? '').slice(0, ENERGY_FIELD_LIMITS.maxUnitLabelLength),
    includeBoldMarkers:
      typeof data.includeBoldMarkers === 'boolean' ? data.includeBoldMarkers : true,
    plantGrouping: data.plantGrouping === 'combined' ? 'combined' : 'grouped',
    labelOverrides: sanitizeLabelOverrides(data.labelOverrides),
    updatedByUid: String(data.updatedByUid || ''),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

export function loadLocalEnergyReadings(companyCode: string): EnergyReadingRecord[] {
  const code = normalizeCompanyCodeForDoc(companyCode || 'DEMO-PLANT');
  const list = readLocalJson<EnergyReadingRecord[]>(`${LOCAL_READINGS_PREFIX}${code}`, []);
  return Array.isArray(list) ? list : [];
}

function saveLocalEnergyReadings(companyCode: string, readings: EnergyReadingRecord[]): void {
  const code = normalizeCompanyCodeForDoc(companyCode || 'DEMO-PLANT');
  writeLocalJson(`${LOCAL_READINGS_PREFIX}${code}`, readings.slice(0, MAX_LOCAL_READINGS));
}

export function loadLocalEnergySettings(companyCode: string): Record<string, EnergyReportSettingRecord> {
  const code = normalizeCompanyCodeForDoc(companyCode || 'DEMO-PLANT');
  const map = readLocalJson<Record<string, EnergyReportSettingRecord>>(
    `${LOCAL_SETTINGS_PREFIX}${code}`,
    {}
  );
  return map && typeof map === 'object' ? map : {};
}

function saveLocalEnergySettings(
  companyCode: string,
  settings: Record<string, EnergyReportSettingRecord>
): void {
  const code = normalizeCompanyCodeForDoc(companyCode || 'DEMO-PLANT');
  writeLocalJson(`${LOCAL_SETTINGS_PREFIX}${code}`, settings);
}

export interface EnergyReadingInput {
  machineId: number;
  sectionId: number;
  reportDate: string; // YYYY-MM-DD
  closingMwhText: string;
  entryKind: EnergyEntryKind;
  preResetFinalMwhText?: string;
  newMeterStartMwhText?: string;
  notes?: string;
}

export interface LoadEnergyReadingsWindowOptions {
  companyCode: string;
  reportDates?: string[]; // specific dates to fetch (e.g. [prevDate, reportDate])
  recentDays?: number; // for history view (default bounded to 35 days)
  isDemoMode?: boolean;
}

export function isEnergyPermissionError(error: unknown): boolean {
  const raw = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return raw.includes('insufficient permissions') || raw.includes('permission-denied');
}

/**
 * Fetches energy readings for specific report dates using single-field queries (no composite index needed).
 */
export async function fetchEnergyReadingsForDates(
  companyCodeInput: string,
  dates: string[],
  isDemoMode = false,
  allowedSectionIds?: number[] | null
): Promise<EnergyReadingRecord[]> {
  const code = normalizeCompanyCodeForDoc(companyCodeInput);
  const validDates = Array.from(new Set(dates.filter(isValidEnergyDate))).slice(0, 30);
  if (!code || validDates.length === 0) return [];
  const allowedSet =
    Array.isArray(allowedSectionIds) && allowedSectionIds.length > 0
      ? new Set(allowedSectionIds)
      : null;

  if (isDemoMode || !isFirebaseConfigured || !auth?.currentUser?.emailVerified) {
    const dateSet = new Set(validDates);
    return loadLocalEnergyReadings(code).filter(
      (r) => dateSet.has(r.reportDate) && (!allowedSet || allowedSet.has(r.sectionId))
    );
  }

  const colPath = `companies/${code}/energyReadings`;
  try {
    const results: EnergyReadingRecord[] = [];
    for (let i = 0; i < validDates.length; i += 10) {
      const dateChunk = validDates.slice(i, i + 10);
      const q = query(
        collection(db, colPath),
        where('reportDate', 'in', dateChunk),
        limit(400)
      );
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        const rec = mapDocToReading(d.id, d.data());
        if (!allowedSet || allowedSet.has(rec.sectionId)) {
          results.push(rec);
        }
      }
    }
    return results;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

/**
 * Fetches recent readings for history/audit inspection (single-field index only).
 */
export async function fetchRecentEnergyReadings(
  companyCodeInput: string,
  days = 14,
  isDemoMode = false,
  allowedSectionIds?: number[] | null
): Promise<EnergyReadingRecord[]> {
  const code = normalizeCompanyCodeForDoc(companyCodeInput);
  if (!code) return [];
  const safeDays = Math.max(1, Math.min(90, Math.trunc(days)));
  const minDate = shiftDateDays(new Date().toISOString().slice(0, 10), -safeDays);
  const allowedSet =
    Array.isArray(allowedSectionIds) && allowedSectionIds.length > 0
      ? new Set(allowedSectionIds)
      : null;

  if (isDemoMode || !isFirebaseConfigured || !auth?.currentUser?.emailVerified) {
    return loadLocalEnergyReadings(code)
      .filter((r) => r.reportDate >= minDate && (!allowedSet || allowedSet.has(r.sectionId)))
      .sort((a, b) => (a.reportDate === b.reportDate ? a.machineId - b.machineId : b.reportDate.localeCompare(a.reportDate)));
  }

  const colPath = `companies/${code}/energyReadings`;
  try {
    const q = query(
      collection(db, colPath),
      where('reportDate', '>=', minDate),
      limit(600)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapDocToReading(d.id, d.data()))
      .filter((r) => !allowedSet || allowedSet.has(r.sectionId))
      .sort((a, b) =>
        a.reportDate === b.reportDate
          ? a.machineId - b.machineId
          : b.reportDate.localeCompare(a.reportDate)
      );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

/**
 * Fetches the single latest energy reading before a given reportDate for an engine (useful for quick modal & missing-day context).
 */
export async function fetchPreviousReadingForEngine(
  companyCodeInput: string,
  machineId: number,
  beforeReportDate: string,
  isDemoMode = false
): Promise<EnergyReadingRecord | null> {
  const code = normalizeCompanyCodeForDoc(companyCodeInput);
  if (!code || !isValidEnergyDate(beforeReportDate)) return null;
  const exactPrevDate = shiftDateDays(beforeReportDate, -1);

  if (isDemoMode || !isFirebaseConfigured || !auth?.currentUser?.emailVerified) {
    const local = loadLocalEnergyReadings(code);
    const exact = local.find((r) => r.machineId === machineId && r.reportDate === exactPrevDate);
    if (exact) return exact;
    const earlier = local
      .filter((r) => r.machineId === machineId && r.reportDate < beforeReportDate)
      .sort((a, b) => b.reportDate.localeCompare(a.reportDate));
    return earlier[0] || null;
  }

  const exactId = buildEnergyReadingId(machineId, exactPrevDate);
  const exactPath = `companies/${code}/energyReadings/${exactId}`;
  try {
    const snap = await getDoc(doc(db, exactPath));
    if (snap.exists()) {
      return mapDocToReading(snap.id, snap.data());
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, exactPath);
  }

  // Fallback check: find the most recent prior reading (up to 30 days back) using single-field index
  const colPath = `companies/${code}/energyReadings`;
  try {
    const minSearchDate = shiftDateDays(beforeReportDate, -30);
    const q = query(
      collection(db, colPath),
      where('machineId', '==', Math.trunc(machineId)),
      limit(120)
    );
    const snap = await getDocs(q);
    const earlier = snap.docs
      .map((d) => mapDocToReading(d.id, d.data()))
      .filter((r) => r.reportDate >= minSearchDate && r.reportDate < beforeReportDate)
      .sort((a, b) => b.reportDate.localeCompare(a.reportDate));
    return earlier[0] || null;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export interface SaveEnergyBatchResult {
  saved: EnergyReadingRecord[];
  cascaded: EnergyReadingRecord[];
}

/**
 * Validates and saves one or more daily 6:00 AM energy readings accurately.
 * Automatically ripples updated closing readings to the next day's openingKwh & deltaKwh if next day already exists!
 */
export async function saveEnergyReadingsBatch(params: {
  companyCode: string;
  entries: EnergyReadingInput[];
  actorName?: string;
  isDemoMode?: boolean;
}): Promise<SaveEnergyBatchResult> {
  const code = normalizeCompanyCodeForDoc(params.companyCode);
  if (!code) throw new Error('Missing company code.');
  if (!params.entries.length) return { saved: [], cascaded: [] };

  const isDemo = Boolean(params.isDemoMode || !isFirebaseConfigured || !auth?.currentUser?.emailVerified);
  const fbUser = auth?.currentUser;
  const actorUid = isDemo ? 'demo-user' : fbUser?.uid || '';
  const actorEmail = (isDemo ? 'demo@plant.local' : fbUser?.email || '').trim().toLowerCase();
  const actorName =
    (params.actorName || (isDemo ? 'Demo Engineer' : fbUser?.displayName || actorEmail.split('@')[0] || 'Operator'))
      .trim()
      .slice(0, 160);

  if (!isDemo && (!actorUid || !actorEmail)) {
    throw new Error('Verified Google sign-in is required to save energy readings.');
  }

  // Collect all relevant dates (prev, target, next) for exact delta checks & next-day cascade
  const neededDates = new Set<string>();
  for (const entry of params.entries) {
    if (!isValidEnergyDate(entry.reportDate)) {
      throw new Error(`Invalid report date: ${entry.reportDate}`);
    }
    neededDates.add(shiftDateDays(entry.reportDate, -1));
    neededDates.add(entry.reportDate);
    neededDates.add(shiftDateDays(entry.reportDate, 1));
  }

  // Load existing docs for neededDates into a lookup map
  const existingMap = new Map<string, EnergyReadingRecord>();
  const localAll = isDemo ? loadLocalEnergyReadings(code) : [];

  if (isDemo) {
    for (const rec of localAll) {
      if (neededDates.has(rec.reportDate)) {
        existingMap.set(rec.id, rec);
      }
    }
  } else {
    const dateArr = Array.from(neededDates);
    for (let i = 0; i < dateArr.length; i += 25) {
      const chunk = dateArr.slice(i, i + 25);
      const chunkRows = await fetchEnergyReadingsForDates(code, chunk, false);
      for (const rec of chunkRows) {
        existingMap.set(rec.id, rec);
      }
    }
  }

  // First pass: parse all incoming entries and stage them in workingMap so multi-day batches chain accurately
  const workingMap = new Map<string, EnergyReadingRecord>(existingMap);
  const parsedEntries: Array<{
    entry: EnergyReadingInput;
    id: string;
    closingKwh: number;
    closingMwhText: string;
    preResetFinalKwh: number | null;
    newMeterStartKwh: number | null;
  }> = [];

  for (const entry of params.entries) {
    const parsedClose = parseMwhToIntegerKwh(entry.closingMwhText);
    if (!parsedClose.ok) {
      throw new Error(`Engine #${entry.machineId}: ${parsedClose.error}`);
    }
    let preResetFinalKwh: number | null = null;
    let newMeterStartKwh: number | null = null;

    if (entry.entryKind === 'reset') {
      if ((entry.preResetFinalMwhText || '').trim()) {
        const parsedPre = parseMwhToIntegerKwh(entry.preResetFinalMwhText!);
        if (!parsedPre.ok) {
          throw new Error(`Engine #${entry.machineId} pre-reset reading: ${parsedPre.error}`);
        }
        preResetFinalKwh = parsedPre.kwh;
      }
      if ((entry.newMeterStartMwhText || '').trim()) {
        const parsedStart = parseMwhToIntegerKwh(entry.newMeterStartMwhText!);
        if (!parsedStart.ok) {
          throw new Error(`Engine #${entry.machineId} new meter start: ${parsedStart.error}`);
        }
        newMeterStartKwh = parsedStart.kwh;
      } else {
        newMeterStartKwh = 0;
      }
    }

    parsedEntries.push({
      entry,
      id: buildEnergyReadingId(entry.machineId, entry.reportDate),
      closingKwh: parsedClose.kwh,
      closingMwhText: parsedClose.normalizedMwhText,
      preResetFinalKwh,
      newMeterStartKwh,
    });
  }

  // Sort chronologically so Day N closing feeds Day N+1 opening inside a multi-day batch
  parsedEntries.sort((a, b) => a.entry.reportDate.localeCompare(b.entry.reportDate));

  const nowIso = new Date().toISOString();
  const saved: EnergyReadingRecord[] = [];
  const savedIds = new Set<string>();

  for (const item of parsedEntries) {
    const { entry, id, closingKwh, closingMwhText, preResetFinalKwh, newMeterStartKwh } = item;
    const prevId = buildEnergyReadingId(entry.machineId, shiftDateDays(entry.reportDate, -1));
    const prevRec = workingMap.get(prevId);
    const openingKwh = prevRec ? prevRec.closingKwh : null;

    const deltaRes = computeDailyEnergyDelta({
      entryKind: entry.entryKind,
      openingKwh,
      closingKwh,
      preResetFinalKwh,
      newMeterStartKwh,
    });

    if (deltaRes.status === 'negative_delta' || deltaRes.status === 'invalid_reset') {
      throw new Error(`Engine #${entry.machineId} (${entry.reportDate}): ${deltaRes.message}`);
    }

    const existing = existingMap.get(id);
    const record: EnergyReadingRecord = {
      id,
      companyCode: code,
      machineId: Math.trunc(entry.machineId),
      sectionId: Math.trunc(entry.sectionId),
      reportDate: entry.reportDate,
      readingDate: getReadingEntryDate(entry.reportDate),
      closingMwhText,
      closingKwh,
      openingKwh,
      deltaKwh: deltaRes.status === 'ok' ? deltaRes.deltaKwh : null,
      entryKind: entry.entryKind,
      preResetFinalKwh,
      newMeterStartKwh,
      notes: (entry.notes || '').trim().slice(0, ENERGY_FIELD_LIMITS.maxNotesLength),
      enteredByUid: actorUid,
      enteredByEmail: actorEmail,
      enteredByName: actorName,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };
    workingMap.set(id, record);
    saved.push(record);
    savedIds.add(id);
  }

  // Cascade update to the immediate next day if it already exists and wasn't explicitly in this batch
  const cascaded: EnergyReadingRecord[] = [];
  for (const rec of saved) {
    const nextDate = shiftDateDays(rec.reportDate, 1);
    const nextId = buildEnergyReadingId(rec.machineId, nextDate);
    if (savedIds.has(nextId)) continue;
    const nextExisting = existingMap.get(nextId);
    if (!nextExisting || nextExisting.entryKind === 'baseline') continue;

    const nextDelta = computeDailyEnergyDelta({
      entryKind: nextExisting.entryKind,
      openingKwh: rec.closingKwh,
      closingKwh: nextExisting.closingKwh,
      preResetFinalKwh: nextExisting.preResetFinalKwh,
      newMeterStartKwh: nextExisting.newMeterStartKwh,
    });

    if (
      nextExisting.openingKwh === rec.closingKwh &&
      nextExisting.deltaKwh === (nextDelta.status === 'ok' ? nextDelta.deltaKwh : null)
    ) {
      continue;
    }

    const updatedNext: EnergyReadingRecord = {
      ...nextExisting,
      openingKwh: rec.closingKwh,
      deltaKwh: nextDelta.status === 'ok' ? nextDelta.deltaKwh : null,
      enteredByUid: actorUid,
      enteredByEmail: actorEmail,
      enteredByName: actorName,
      updatedAt: nowIso,
    };
    cascaded.push(updatedNext);
  }

  if (isDemo) {
    const mergedMap = new Map<string, EnergyReadingRecord>();
    for (const r of localAll) mergedMap.set(r.id, r);
    for (const r of saved) mergedMap.set(r.id, r);
    for (const r of cascaded) mergedMap.set(r.id, r);
    saveLocalEnergyReadings(code, Array.from(mergedMap.values()));
    return { saved, cascaded };
  }

  // Commit atomically in Firestore batch(es)
  const allToWrite = [...saved, ...cascaded];
  const colPath = `companies/${code}/energyReadings`;
  try {
    for (let i = 0; i < allToWrite.length; i += 400) {
      const batch = writeBatch(db);
      const chunk = allToWrite.slice(i, i + 400);
      for (const rec of chunk) {
        const ref = doc(db, colPath, rec.id);
        const existed = existingMap.has(rec.id);
        if (existed) {
          batch.update(ref, {
            sectionId: rec.sectionId,
            readingDate: rec.readingDate,
            closingMwhText: rec.closingMwhText,
            closingKwh: rec.closingKwh,
            openingKwh: rec.openingKwh,
            deltaKwh: rec.deltaKwh,
            entryKind: rec.entryKind,
            preResetFinalKwh: rec.preResetFinalKwh,
            newMeterStartKwh: rec.newMeterStartKwh,
            notes: rec.notes,
            enteredByUid: rec.enteredByUid,
            enteredByEmail: rec.enteredByEmail,
            enteredByName: rec.enteredByName,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(ref, {
            id: rec.id,
            companyCode: rec.companyCode,
            machineId: rec.machineId,
            sectionId: rec.sectionId,
            reportDate: rec.reportDate,
            readingDate: rec.readingDate,
            closingMwhText: rec.closingMwhText,
            closingKwh: rec.closingKwh,
            openingKwh: rec.openingKwh,
            deltaKwh: rec.deltaKwh,
            entryKind: rec.entryKind,
            preResetFinalKwh: rec.preResetFinalKwh,
            newMeterStartKwh: rec.newMeterStartKwh,
            notes: rec.notes,
            enteredByUid: rec.enteredByUid,
            enteredByEmail: rec.enteredByEmail,
            enteredByName: rec.enteredByName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }
    return { saved, cascaded };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, colPath);
  }
}

export async function deleteEnergyReading(
  companyCodeInput: string,
  readingId: string,
  isDemoMode = false
): Promise<void> {
  const code = normalizeCompanyCodeForDoc(companyCodeInput);
  if (!code || !readingId) return;

  if (isDemoMode || !isFirebaseConfigured || !auth?.currentUser?.emailVerified) {
    const remaining = loadLocalEnergyReadings(code).filter((r) => r.id !== readingId);
    saveLocalEnergyReadings(code, remaining);
    return;
  }

  const docPath = `companies/${code}/energyReadings/${readingId}`;
  try {
    await deleteDoc(doc(db, docPath));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function fetchAllEnergySettings(
  companyCodeInput: string,
  isDemoMode = false,
  allowedSectionIds?: number[] | null
): Promise<Record<string, EnergyReportSettingRecord>> {
  const code = normalizeCompanyCodeForDoc(companyCodeInput);
  if (!code) return {};
  const allowedKeys =
    Array.isArray(allowedSectionIds) && allowedSectionIds.length > 0
      ? new Set(allowedSectionIds.map((sid) => `section_${sid}`))
      : null;

  if (isDemoMode || !isFirebaseConfigured || !auth?.currentUser?.emailVerified) {
    const local = loadLocalEnergySettings(code);
    if (!allowedKeys) return local;
    const scoped: Record<string, EnergyReportSettingRecord> = {};
    for (const [k, v] of Object.entries(local)) {
      if (allowedKeys.has(k)) scoped[k] = v;
    }
    return scoped;
  }

  const colPath = `companies/${code}/energySettings`;
  try {
    const q = query(collection(db, colPath), limit(100));
    const snap = await getDocs(q);
    const out: Record<string, EnergyReportSettingRecord> = {};
    for (const d of snap.docs) {
      if (!allowedKeys || allowedKeys.has(d.id)) {
        out[d.id] = mapDocToSetting(d.id, d.data());
      }
    }
    return out;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export async function saveEnergyReportSetting(params: {
  companyCode: string;
  scopeKey: string; // "plant" or "section_{id}"
  greeting: string;
  unitLabel: string;
  includeBoldMarkers: boolean;
  plantGrouping: EnergyPlantGrouping;
  labelOverrides: Record<string, string>;
  isDemoMode?: boolean;
}): Promise<EnergyReportSettingRecord> {
  const code = normalizeCompanyCodeForDoc(params.companyCode);
  const settingId = params.scopeKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'plant';
  const isDemo = Boolean(params.isDemoMode || !isFirebaseConfigured || !auth?.currentUser?.emailVerified);
  const actorUid = isDemo ? 'demo-user' : auth?.currentUser?.uid || '';
  if (!isDemo && !actorUid) {
    throw new Error('Verified Google sign-in is required to save report template settings.');
  }

  const nowIso = new Date().toISOString();
  const cleanOverrides = sanitizeLabelOverrides(params.labelOverrides);
  const record: EnergyReportSettingRecord = {
    id: settingId,
    companyCode: code,
    scopeKey: settingId,
    greeting: params.greeting.trim().slice(0, ENERGY_FIELD_LIMITS.maxGreetingLength),
    unitLabel: params.unitLabel.trim().slice(0, ENERGY_FIELD_LIMITS.maxUnitLabelLength),
    includeBoldMarkers: Boolean(params.includeBoldMarkers),
    plantGrouping: params.plantGrouping === 'combined' ? 'combined' : 'grouped',
    labelOverrides: cleanOverrides,
    updatedByUid: actorUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (isDemo) {
    const existing = loadLocalEnergySettings(code);
    const prev = existing[settingId];
    const saved = { ...record, createdAt: prev?.createdAt || nowIso };
    existing[settingId] = saved;
    saveLocalEnergySettings(code, existing);
    return saved;
  }

  const docPath = `companies/${code}/energySettings/${settingId}`;
  try {
    const ref = doc(db, docPath);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        scopeKey: record.scopeKey,
        greeting: record.greeting,
        unitLabel: record.unitLabel,
        includeBoldMarkers: record.includeBoldMarkers,
        plantGrouping: record.plantGrouping,
        labelOverrides: record.labelOverrides,
        updatedByUid: record.updatedByUid,
        updatedAt: serverTimestamp(),
      });
      return { ...record, createdAt: toIsoString(snap.data().createdAt) };
    }
    await setDoc(ref, {
      id: record.id,
      companyCode: record.companyCode,
      scopeKey: record.scopeKey,
      greeting: record.greeting,
      unitLabel: record.unitLabel,
      includeBoldMarkers: record.includeBoldMarkers,
      plantGrouping: record.plantGrouping,
      labelOverrides: record.labelOverrides,
      updatedByUid: record.updatedByUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }
}
