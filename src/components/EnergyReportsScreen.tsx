import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  History,
  Info,
  Lock,
  RefreshCw,
  Save,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  type Machine,
  type PlantStateData,
  type Section,
  sanitizeAssetType,
} from '../types.ts';
import {
  ENERGY_FIELD_LIMITS,
  type EnergyEntryKind,
  type EnergyPlantGrouping,
  type EnergyReadingRecord,
  type EnergyReportSettingRecord,
  type PlantDraftOverride,
  type ReportEngineLine,
  buildPlantWiseEnergyReports,
  computeDailyEnergyDelta,
  deriveDefaultUnitLabel,
  formatDailyEnergyReport,
  formatKwhAsMwhExact,
  formatKwhAsMwhOneDecimal,
  formatKwhInteger,
  formatReportDateDMY,
  getDefaultEngineReportLabel,
  getDefaultReportDate,
  getReadingEntryDate,
  joinPlantWiseReportsText,
  parseMwhToIntegerKwh,
  shiftDateDays,
} from '../lib/energyMath.ts';
import {
  deleteEnergyReading,
  fetchAllEnergySettings,
  fetchEnergyReadingsForDates,
  fetchRecentEnergyReadings,
  isEnergyPermissionError,
  saveEnergyReadingsBatch,
  saveEnergyReportSetting,
} from '../lib/energyStore.ts';
import { copyTextToClipboard } from '../lib/clipboard.ts';
import {
  firebaseConfig,
  firestoreDatabaseId,
  formatFirestoreErrorForUi,
} from '../lib/firebase.ts';
import { getFirebaseConsoleRulesUrl } from '../lib/localFirstSyncEngine.ts';
import { LATEST_RULES_RAW, LATEST_RULES_VERSION } from '../lib/syncConfig.ts';

interface EnergyReportsScreenProps {
  data: PlantStateData;
  companyCode: string;
  isDemoMode: boolean;
  isCompanyAdmin: boolean;
  isSectionScoped?: boolean;
  onOpenAssets: () => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

interface DraftRow {
  closingMwh: string;
  entryKind: EnergyEntryKind;
  preResetFinalMwh: string;
  newMeterStartMwh: string;
  notes: string;
  dirty: boolean;
}

export const EnergyReportsScreen: React.FC<EnergyReportsScreenProps> = ({
  data,
  companyCode,
  isDemoMode,
  isCompanyAdmin,
  isSectionScoped = false,
  onOpenAssets,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<'entry' | 'history'>('entry');
  const [reportDate, setReportDate] = useState<string>(() => getDefaultReportDate());
  const [scopeValue, setScopeValue] = useState<string>('all'); // 'all' or String(sectionId)
  const [loading, setLoading] = useState(false);
  const [savingReadings, setSavingReadings] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [copiedMode, setCopiedMode] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isPermissionError, setIsPermissionError] = useState(false);
  const [copiedRules, setCopiedRules] = useState(false);

  // Stored records for [prevDate, reportDate]
  const [prevReadings, setPrevReadings] = useState<Record<number, EnergyReadingRecord>>({});
  const [currReadings, setCurrReadings] = useState<Record<number, EnergyReadingRecord>>({});
  const [drafts, setDrafts] = useState<Record<number, DraftRow>>({});
  const [expandedResetIds, setExpandedResetIds] = useState<Record<number, boolean>>({});

  // Stored template settings per scope key ('plant' or `section_${id}`)
  const [allSettings, setAllSettings] = useState<Record<string, EnergyReportSettingRecord>>({});
  const [greeting, setGreeting] = useState('DGM Sir');
  const [unitLabel, setUnitLabel] = useState('All Units');
  const [includeBoldMarkers, setIncludeBoldMarkers] = useState(true);
  const [plantGrouping, setPlantGrouping] = useState<EnergyPlantGrouping>('grouped');
  const [labelOverrides, setLabelOverrides] = useState<Record<string, string>>({});

  // History view state
  const [historyDays, setHistoryDays] = useState<number>(14);
  const [historyRows, setHistoryRows] = useState<EnergyReadingRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Strict Role & Plant Access Isolation:
  // Only Plant Admin / Department Head / managers (isCompanyAdmin or Demo) can manage All Plants or templates.
  // Non-admin invitees without any assignedSectionIds have energy inputs hidden completely until assigned.
  const assignedSectionIds = useMemo<number[]>(
    () =>
      Array.isArray(data.currentUser?.assignedSectionIds)
        ? data.currentUser!.assignedSectionIds.filter((id) => Number.isFinite(id) && Number(id) > 0)
        : [],
    [data.currentUser?.assignedSectionIds]
  );
  const hasPlantAdminAccess = Boolean(isDemoMode || isCompanyAdmin);
  const isEffectiveSectionScoped = Boolean(
    !hasPlantAdminAccess && (isSectionScoped || assignedSectionIds.length > 0)
  );
  const isUnassignedNonAdmin = Boolean(!hasPlantAdminAccess && assignedSectionIds.length === 0);

  // Visible plants (non-admins strictly see only their assigned Plants)
  const visibleSections = useMemo<Section[]>(() => {
    const base = data.sections.filter((s) => s.id > 0);
    if (hasPlantAdminAccess) return base;
    if (assignedSectionIds.length === 0) return [];
    const allowedSet = new Set(assignedSectionIds);
    return base.filter((s) => allowedSet.has(s.id));
  }, [data.sections, hasPlantAdminAccess, assignedSectionIds]);

  const sectionsById = useMemo(() => {
    const map = new Map<number, Section>();
    for (const s of visibleSections) map.set(s.id, s);
    return map;
  }, [visibleSections]);

  // Engines only (machines flagged assetType === 'Engine') strictly linked to a valid Plant (Section)
  const rawEngines = useMemo<Machine[]>(
    () => data.machines.filter((m) => sanitizeAssetType(m.assetType) === 'Engine'),
    [data.machines]
  );

  const allEngines = useMemo<Machine[]>(
    () => rawEngines.filter((m) => m.sectionId > 0 && sectionsById.has(m.sectionId)),
    [rawEngines, sectionsById]
  );

  const unlinkedEnginesCount = useMemo(
    () =>
      hasPlantAdminAccess
        ? rawEngines.filter((m) => !m.sectionId || !sectionsById.has(m.sectionId)).length
        : 0,
    [hasPlantAdminAccess, rawEngines, sectionsById]
  );

  const sectionsWithEngines = useMemo(() => {
    const engineSecIds = new Set(allEngines.map((e) => e.sectionId));
    return visibleSections.filter((s) => engineSecIds.has(s.id));
  }, [visibleSections, allEngines]);

  const allowedSectionIds = useMemo(
    () => (hasPlantAdminAccess ? null : assignedSectionIds),
    [hasPlantAdminAccess, assignedSectionIds]
  );

  // If user is non-admin OR only has engines in a single plant, lock/select that plant automatically
  useEffect(() => {
    if (sectionsWithEngines.length === 0) return;
    const mustLockSinglePlant = !hasPlantAdminAccess || sectionsWithEngines.length === 1;
    if (scopeValue === 'all' && mustLockSinglePlant) {
      setScopeValue(String(sectionsWithEngines[0].id));
      return;
    }
    if (
      scopeValue !== 'all' &&
      !sectionsWithEngines.some((s) => String(s.id) === scopeValue)
    ) {
      setScopeValue(mustLockSinglePlant ? String(sectionsWithEngines[0].id) : 'all');
    }
  }, [sectionsWithEngines, scopeValue, hasPlantAdminAccess]);

  const effectiveScopeValue =
    (!hasPlantAdminAccess || sectionsWithEngines.length === 1) &&
    scopeValue === 'all' &&
    sectionsWithEngines.length > 0
      ? String(sectionsWithEngines[0].id)
      : scopeValue;

  const activeScopeMode: 'section' | 'plant' =
    effectiveScopeValue === 'all' && hasPlantAdminAccess ? 'plant' : 'section';
  const activeSection =
    activeScopeMode === 'section'
      ? sectionsById.get(Number(effectiveScopeValue)) || null
      : null;
  const activeScopeKey =
    activeScopeMode === 'section' ? `section_${effectiveScopeValue}` : 'plant';

  const scopedEngines = useMemo(() => {
    const base =
      activeScopeMode === 'section'
        ? allEngines.filter((e) => e.sectionId === Number(effectiveScopeValue))
        : allEngines;
    return [...base].sort((a, b) => {
      if (a.sectionId !== b.sectionId) return a.sectionId - b.sectionId;
      return a.name.localeCompare(b.name, undefined, { numeric: true });
    });
  }, [allEngines, activeScopeMode, effectiveScopeValue]);

  const loadSettings = useCallback(async () => {
    if (!companyCode || isUnassignedNonAdmin) {
      setAllSettings({});
      return;
    }
    try {
      const map = await fetchAllEnergySettings(companyCode, isDemoMode, allowedSectionIds);
      setAllSettings(map);
    } catch (err) {
      if (isEnergyPermissionError(err)) setIsPermissionError(true);
      setErrorBanner(formatFirestoreErrorForUi(err));
    }
  }, [companyCode, isDemoMode, allowedSectionIds, isUnassignedNonAdmin]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  // Apply stored template settings when scope changes
  useEffect(() => {
    const saved = allSettings[activeScopeKey];
    if (saved) {
      setGreeting(saved.greeting || 'DGM Sir');
      setUnitLabel(saved.unitLabel || deriveDefaultUnitLabel(activeSection));
      setIncludeBoldMarkers(saved.includeBoldMarkers);
      setPlantGrouping(saved.plantGrouping);
      setLabelOverrides(saved.labelOverrides || {});
    } else if (isEffectiveSectionScoped) {
      // Section-scoped members never inherit plant-wide overrides from other units
      setGreeting('DGM Sir');
      setUnitLabel(deriveDefaultUnitLabel(activeSection));
      setIncludeBoldMarkers(true);
      setPlantGrouping('grouped');
      setLabelOverrides({});
    } else {
      const plantFallback = allSettings['plant'];
      setGreeting(plantFallback?.greeting || 'DGM Sir');
      setUnitLabel(deriveDefaultUnitLabel(activeSection));
      setIncludeBoldMarkers(plantFallback?.includeBoldMarkers ?? true);
      setPlantGrouping(plantFallback?.plantGrouping ?? 'grouped');
      setLabelOverrides(plantFallback?.labelOverrides || {});
    }
  }, [activeScopeKey, allSettings, activeSection, isEffectiveSectionScoped]);

  const loadDateWindow = useCallback(async () => {
    if (!companyCode || isUnassignedNonAdmin) {
      setPrevReadings({});
      setCurrReadings({});
      setDrafts({});
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorBanner(null);
    const prevDate = shiftDateDays(reportDate, -1);
    try {
      const rows = await fetchEnergyReadingsForDates(
        companyCode,
        [prevDate, reportDate],
        isDemoMode,
        allowedSectionIds
      );
      setIsPermissionError(false);
      const prevMap: Record<number, EnergyReadingRecord> = {};
      const currMap: Record<number, EnergyReadingRecord> = {};
      for (const r of rows) {
        if (r.reportDate === prevDate) prevMap[r.machineId] = r;
        if (r.reportDate === reportDate) currMap[r.machineId] = r;
      }
      setPrevReadings(prevMap);
      setCurrReadings(currMap);

      const nextDrafts: Record<number, DraftRow> = {};
      for (const eng of allEngines) {
        const curr = currMap[eng.id];
        const prev = prevMap[eng.id];
        nextDrafts[eng.id] = {
          closingMwh: curr ? curr.closingMwhText : '',
          entryKind: curr ? curr.entryKind : prev ? 'daily' : 'baseline',
          preResetFinalMwh:
            curr && curr.preResetFinalKwh !== null
              ? formatKwhAsMwhExact(curr.preResetFinalKwh)
              : '',
          newMeterStartMwh:
            curr && curr.newMeterStartKwh !== null
              ? formatKwhAsMwhExact(curr.newMeterStartKwh)
              : '0',
          notes: curr ? curr.notes : '',
          dirty: false,
        };
      }
      setDrafts(nextDrafts);
      setExpandedResetIds({});
    } catch (err) {
      if (isEnergyPermissionError(err)) setIsPermissionError(true);
      setErrorBanner(formatFirestoreErrorForUi(err));
    } finally {
      setLoading(false);
    }
  }, [companyCode, reportDate, isDemoMode, allEngines, allowedSectionIds, isUnassignedNonAdmin]);

  useEffect(() => {
    void loadDateWindow();
  }, [loadDateWindow]);

  const loadHistory = useCallback(async () => {
    if (!companyCode || isUnassignedNonAdmin) {
      setHistoryRows([]);
      return;
    }
    setHistoryLoading(true);
    setErrorBanner(null);
    try {
      const rows = await fetchRecentEnergyReadings(
        companyCode,
        historyDays,
        isDemoMode,
        allowedSectionIds
      );
      setHistoryRows(rows);
    } catch (err) {
      if (isEnergyPermissionError(err)) setIsPermissionError(true);
      setErrorBanner(formatFirestoreErrorForUi(err));
    } finally {
      setHistoryLoading(false);
    }
  }, [companyCode, historyDays, isDemoMode, allowedSectionIds, isUnassignedNonAdmin]);

  useEffect(() => {
    if (activeTab === 'history' && !isUnassignedNonAdmin) {
      void loadHistory();
    }
  }, [activeTab, loadHistory, isUnassignedNonAdmin]);

  const updateDraft = (machineId: number, patch: Partial<DraftRow>) => {
    setDrafts((prev) => {
      const current = prev[machineId] || {
        closingMwh: '',
        entryKind: prevReadings[machineId] ? 'daily' : 'baseline',
        preResetFinalMwh: '',
        newMeterStartMwh: '0',
        notes: '',
        dirty: false,
      };
      return {
        ...prev,
        [machineId]: { ...current, ...patch, dirty: true },
      };
    });
  };

  // Compute live validation & exact integer-kWh delta per scoped engine
  const evaluatedRows = useMemo(() => {
    return scopedEngines.map((eng) => {
      const sec = sectionsById.get(eng.sectionId);
      const prev = prevReadings[eng.id] || null;
      const savedCurr = currReadings[eng.id] || null;
      const draft: DraftRow = drafts[eng.id] || {
        closingMwh: savedCurr?.closingMwhText || '',
        entryKind: savedCurr?.entryKind || (prev ? 'daily' : 'baseline'),
        preResetFinalMwh:
          savedCurr?.preResetFinalKwh != null ? formatKwhAsMwhExact(savedCurr.preResetFinalKwh) : '',
        newMeterStartMwh:
          savedCurr?.newMeterStartKwh != null ? formatKwhAsMwhExact(savedCurr.newMeterStartKwh) : '0',
        notes: savedCurr?.notes || '',
        dirty: false,
      };
      const secLabelOverrides =
        activeScopeMode === 'section'
          ? labelOverrides
          : {
              ...(hasPlantAdminAccess ? allSettings['plant']?.labelOverrides || {} : {}),
              ...(allSettings[`section_${eng.sectionId}`]?.labelOverrides || {}),
              ...labelOverrides,
            };
      const label = getDefaultEngineReportLabel(eng.id, eng.name, secLabelOverrides);
      const canEdit =
        hasPlantAdminAccess || (eng.sectionId > 0 && assignedSectionIds.includes(eng.sectionId));

      if (!draft.closingMwh.trim()) {
        return {
          engine: eng,
          section: sec || null,
          label,
          prev,
          savedCurr,
          draft,
          canEdit,
          status: 'pending' as const,
          deltaKwh: null as number | null,
          errorMsg: null as string | null,
          warnMsg: null as string | null,
        };
      }

      const parsedClose = parseMwhToIntegerKwh(draft.closingMwh);
      if (!parsedClose.ok) {
        return {
          engine: eng,
          section: sec || null,
          label,
          prev,
          savedCurr,
          draft,
          canEdit,
          status: 'error' as const,
          deltaKwh: null,
          errorMsg: parsedClose.error,
          warnMsg: null,
        };
      }

      let preFinalKwh: number | null = null;
      let newStartKwh: number | null = 0;
      if (draft.entryKind === 'reset') {
        if (draft.preResetFinalMwh.trim()) {
          const pp = parseMwhToIntegerKwh(draft.preResetFinalMwh);
          if (!pp.ok) {
            return {
              engine: eng,
              section: sec || null,
              label,
              prev,
              savedCurr,
              draft,
              canEdit,
              status: 'error' as const,
              deltaKwh: null,
              errorMsg: `Pre-reset: ${pp.error}`,
              warnMsg: null,
            };
          }
          preFinalKwh = pp.kwh;
        }
        if (draft.newMeterStartMwh.trim()) {
          const ps = parseMwhToIntegerKwh(draft.newMeterStartMwh);
          if (!ps.ok) {
            return {
              engine: eng,
              section: sec || null,
              label,
              prev,
              savedCurr,
              draft,
              canEdit,
              status: 'error' as const,
              deltaKwh: null,
              errorMsg: `New start: ${ps.error}`,
              warnMsg: null,
            };
          }
          newStartKwh = ps.kwh;
        }
      }

      const deltaRes = computeDailyEnergyDelta({
        entryKind: draft.entryKind,
        openingKwh: prev ? prev.closingKwh : null,
        closingKwh: parsedClose.kwh,
        preResetFinalKwh: preFinalKwh,
        newMeterStartKwh: newStartKwh,
      });

      if (deltaRes.status === 'negative_delta' || deltaRes.status === 'invalid_reset') {
        return {
          engine: eng,
          section: sec || null,
          label,
          prev,
          savedCurr,
          draft,
          canEdit,
          status: 'error' as const,
          deltaKwh: null,
          errorMsg: deltaRes.message || 'Invalid meter reading.',
          warnMsg: null,
        };
      }

      if (deltaRes.status === 'baseline') {
        return {
          engine: eng,
          section: sec || null,
          label,
          prev,
          savedCurr,
          draft,
          canEdit,
          status: 'baseline' as const,
          deltaKwh: null,
          errorMsg: null,
          warnMsg: 'Opening baseline (excluded from daily total)',
        };
      }

      if (deltaRes.status === 'missing_previous') {
        return {
          engine: eng,
          section: sec || null,
          label,
          prev,
          savedCurr,
          draft,
          canEdit,
          status: 'missing_previous' as const,
          deltaKwh: null,
          errorMsg: null,
          warnMsg: deltaRes.message || 'Previous day reading missing',
        };
      }

      return {
        engine: eng,
        section: sec || null,
        label,
        prev,
        savedCurr,
        draft,
        canEdit,
        status: 'ok' as const,
        deltaKwh: deltaRes.deltaKwh,
        errorMsg: null,
        warnMsg: null,
      };
    });
  }, [
    scopedEngines,
    sectionsById,
    prevReadings,
    currReadings,
    drafts,
    labelOverrides,
    allSettings,
    activeScopeMode,
    hasPlantAdminAccess,
    assignedSectionIds,
  ]);

  const dirtyEntries = useMemo(
    () => evaluatedRows.filter((r) => r.draft.dirty && r.draft.closingMwh.trim() && r.canEdit),
    [evaluatedRows]
  );

  const hasValidationErrors = useMemo(
    () => dirtyEntries.some((r) => r.status === 'error'),
    [dirtyEntries]
  );

  // Group evaluated meter sheet rows cleanly by Plant (Section/Unit)
  const plantEntryGroups = useMemo(() => {
    const bySec = new Map<number, typeof evaluatedRows>();
    for (const row of evaluatedRows) {
      const sid = row.engine.sectionId;
      const list = bySec.get(sid) || [];
      list.push(row);
      bySec.set(sid, list);
    }

    const orderedSecIds: number[] = [];
    for (const sec of sectionsWithEngines) {
      if (bySec.has(sec.id)) orderedSecIds.push(sec.id);
    }

    return orderedSecIds.map((sid) => {
      const section = sectionsById.get(sid)!;
      const rows = bySec.get(sid) || [];
      const secSetting = allSettings[`section_${sid}`];
      const unitTxt =
        activeScopeMode === 'section' && activeSection?.id === sid
          ? unitLabel || deriveDefaultUnitLabel(section)
          : (secSetting?.unitLabel || '').trim() || deriveDefaultUnitLabel(section);
      const dirtyRows = rows.filter(
        (r) => r.draft.dirty && r.draft.closingMwh.trim() && r.canEdit
      );
      const hasGroupErrors = dirtyRows.some((r) => r.status === 'error');
      const includedCount = rows.filter((r) => r.status === 'ok' && r.deltaKwh !== null).length;
      const totalKwh = rows.reduce(
        (sum, r) => sum + (r.status === 'ok' && r.deltaKwh !== null ? r.deltaKwh : 0),
        0
      );

      return {
        section,
        unitLabel: unitTxt,
        rows,
        dirtyRows,
        hasGroupErrors,
        includedCount,
        totalKwh,
      };
    });
  }, [
    evaluatedRows,
    sectionsWithEngines,
    sectionsById,
    allSettings,
    activeScopeMode,
    activeSection,
    unitLabel,
  ]);

  const reportLines: ReportEngineLine[] = useMemo(
    () =>
      evaluatedRows.map((row) => ({
        machineId: row.engine.id,
        label: row.label,
        sectionId: row.engine.sectionId,
        sectionName: row.section?.name || `Section ${row.engine.sectionId}`,
        sectionCode: row.section?.code || '',
        deltaKwh: row.deltaKwh,
        status: row.status,
      })),
    [evaluatedRows]
  );

  const draftOverridesMap = useMemo(() => {
    const out: Record<number, PlantDraftOverride> = {};
    for (const row of evaluatedRows) {
      out[row.engine.id] = {
        deltaKwh: row.deltaKwh,
        status: row.status,
        label: row.label,
      };
    }
    return out;
  }, [evaluatedRows]);

  // Separated plant-wise reports (one independent report per Plant / Section)
  const plantWiseReports = useMemo(
    () =>
      buildPlantWiseEnergyReports({
        sections:
          activeScopeMode === 'section' && activeSection
            ? [activeSection]
            : visibleSections,
        engines: scopedEngines,
        reportDate,
        prevReadings,
        currReadings,
        allSettings,
        draftOverrides: draftOverridesMap,
        activeSectionOverride:
          activeScopeMode === 'section' && activeSection
            ? {
                sectionId: activeSection.id,
                greeting,
                unitLabel,
                includeBoldMarkers,
                labelOverrides,
              }
            : null,
        isSectionScoped: isEffectiveSectionScoped,
      }),
    [
      activeScopeMode,
      activeSection,
      visibleSections,
      scopedEngines,
      reportDate,
      prevReadings,
      currReadings,
      allSettings,
      draftOverridesMap,
      greeting,
      unitLabel,
      includeBoldMarkers,
      labelOverrides,
      isEffectiveSectionScoped,
    ]
  );

  const generatedReport = useMemo(
    () =>
      formatDailyEnergyReport({
        greeting,
        unitLabel,
        reportDate,
        scopeMode: activeScopeMode,
        plantGrouping,
        includeBoldMarkers,
        lines: reportLines,
      }),
    [greeting, unitLabel, reportDate, activeScopeMode, plantGrouping, includeBoldMarkers, reportLines]
  );

  const generatedPlainReport = useMemo(
    () =>
      formatDailyEnergyReport({
        greeting,
        unitLabel,
        reportDate,
        scopeMode: activeScopeMode,
        plantGrouping,
        includeBoldMarkers: false,
        lines: reportLines,
      }),
    [greeting, unitLabel, reportDate, activeScopeMode, plantGrouping, reportLines]
  );

  const combinedScopeTotalKwh = useMemo(
    () => plantWiseReports.reduce((sum, p) => sum + p.totalKwh, 0),
    [plantWiseReports]
  );
  const combinedScopeIncludedCount = useMemo(
    () => plantWiseReports.reduce((sum, p) => sum + p.includedEngineCount, 0),
    [plantWiseReports]
  );

  const handleSaveBatch = async (subsetEntries?: typeof dirtyEntries) => {
    const targetEntries = subsetEntries ?? dirtyEntries;
    if (targetEntries.length === 0) {
      onToast('info', 'No unsaved reading changes.');
      return;
    }
    if (targetEntries.some((r) => r.status === 'error')) {
      onToast('error', 'Fix the highlighted reading errors before saving.');
      return;
    }
    setSavingReadings(true);
    setErrorBanner(null);
    try {
      const res = await saveEnergyReadingsBatch({
        companyCode,
        actorName: data.currentUser?.displayName,
        isDemoMode,
        entries: targetEntries.map((r) => ({
          machineId: r.engine.id,
          sectionId: r.engine.sectionId,
          reportDate,
          closingMwhText: r.draft.closingMwh,
          entryKind: r.draft.entryKind,
          preResetFinalMwhText: r.draft.entryKind === 'reset' ? r.draft.preResetFinalMwh : undefined,
          newMeterStartMwhText: r.draft.entryKind === 'reset' ? r.draft.newMeterStartMwh : undefined,
          notes: r.draft.notes,
        })),
      });
      const cascadeNote =
        res.cascaded.length > 0
          ? ` (${res.cascaded.length} next-day delta${res.cascaded.length > 1 ? 's' : ''} auto-recalculated)`
          : '';
      onToast(
        'success',
        `Saved ${res.saved.length} reading${res.saved.length > 1 ? 's' : ''} for ${formatReportDateDMY(reportDate)}${cascadeNote}.`
      );
      await loadDateWindow();
    } catch (err) {
      if (isEnergyPermissionError(err)) setIsPermissionError(true);
      setErrorBanner(formatFirestoreErrorForUi(err));
      onToast('error', 'Could not save readings. Check error banner.');
    } finally {
      setSavingReadings(false);
    }
  };

  const handleSaveTemplate = async () => {
    setSavingTemplate(true);
    try {
      const saved = await saveEnergyReportSetting({
        companyCode,
        scopeKey: activeScopeKey,
        greeting,
        unitLabel,
        includeBoldMarkers,
        plantGrouping,
        labelOverrides,
        isDemoMode,
      });
      setAllSettings((prev) => ({ ...prev, [saved.id]: saved }));
      onToast('success', 'Report template and Engine labels saved.');
    } catch (err) {
      if (isEnergyPermissionError(err)) setIsPermissionError(true);
      setErrorBanner(formatFirestoreErrorForUi(err));
      onToast('error', 'Could not save report template.');
    } finally {
      setSavingTemplate(false);
    }
  };

  const copyTextWithFeedback = async (key: string, text: string, successMessage: string) => {
    const copied = await copyTextToClipboard(text);
    if (copied) {
      setCopiedMode(key);
      onToast('success', successMessage);
      setTimeout(() => {
        setCopiedMode((curr) => (curr === key ? null : curr));
      }, 2000);
    } else {
      onToast('info', 'Clipboard access blocked — select the preview text and press Ctrl/Cmd+C.');
    }
  };

  const handleCopyReport = async (mode: 'bold' | 'plain') => {
    const text = mode === 'bold' ? generatedReport.text : generatedPlainReport.text;
    await copyTextWithFeedback(
      mode,
      text,
      mode === 'bold'
        ? 'Daily Energy Report copied (WhatsApp bold format).'
        : 'Plain text Daily Energy Report copied.'
    );
  };

  const handleCopyAllPlants = async (mode: 'bold' | 'plain') => {
    const text = joinPlantWiseReportsText(plantWiseReports, mode);
    if (!text) return;
    await copyTextWithFeedback(
      `all-${mode}`,
      text,
      `Copied all ${plantWiseReports.length} plant reports (${mode === 'bold' ? 'WhatsApp bold' : 'plain text'}).`
    );
  };

  const handleDeleteHistoryRow = async (readingId: string) => {
    try {
      await deleteEnergyReading(companyCode, readingId, isDemoMode);
      setHistoryRows((prev) => prev.filter((r) => r.id !== readingId));
      setConfirmDeleteId(null);
      onToast('info', 'Reading deleted.');
      await loadDateWindow();
    } catch (err) {
      setErrorBanner(formatFirestoreErrorForUi(err));
    }
  };

  const entryDateDmy = formatReportDateDMY(getReadingEntryDate(reportDate));
  const reportDateDmy = formatReportDateDMY(reportDate);
  const prevDateDmy = formatReportDateDMY(shiftDateDays(reportDate, -1));

  const filteredHistoryRows = useMemo(() => {
    const engMap = new Map(allEngines.map((e) => [e.id, e]));
    return historyRows.filter((row) => {
      if (activeScopeMode === 'section' && row.sectionId !== Number(effectiveScopeValue)) {
        return false;
      }
      return engMap.has(row.machineId);
    });
  }, [historyRows, allEngines, activeScopeMode, effectiveScopeValue]);

  const engineById = useMemo(() => new Map(allEngines.map((e) => [e.id, e])), [allEngines]);

  return (
    <div className="space-y-5">
      {/* Header & Top Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-[6px] border flex items-center justify-center shrink-0"
              style={{
                borderColor: 'var(--cat-engine-border)',
                backgroundColor: 'var(--cat-engine-bg)',
                color: 'var(--cat-engine-icon)',
              }}
            >
              <Zap className="w-4 h-4" strokeWidth={1.85} />
            </div>
            <h1 className="text-[26px] font-semibold leading-tight" style={{ color: 'var(--text)' }}>
              Daily Energy Reports
            </h1>
          </div>
          <p className="text-xs sm:text-[13px]" style={{ color: 'var(--text-muted)' }}>
            6:00 AM-to-6:00 AM MWh meter readings &middot; Exact integer-kWh subtraction &middot; Ready-to-copy WhatsApp report
          </p>
        </div>

        {/* Tab switcher (hidden when unassigned non-admin member is locked out) */}
        {!isUnassignedNonAdmin && (
          <div
            className="inline-flex rounded-[6px] border p-0.5 self-start lg:self-auto"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
            <button
              type="button"
              onClick={() => setActiveTab('entry')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] text-xs font-medium cursor-pointer transition-colors"
              style={{
                backgroundColor: activeTab === 'entry' ? 'var(--surface-elevated)' : 'transparent',
                color: activeTab === 'entry' ? 'var(--text)' : 'var(--text-muted)',
              }}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Daily Entry &amp; Report</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] text-xs font-medium cursor-pointer transition-colors"
              style={{
                backgroundColor: activeTab === 'history' ? 'var(--surface-elevated)' : 'transparent',
                color: activeTab === 'history' ? 'var(--text)' : 'var(--text-muted)',
              }}
            >
              <History className="w-3.5 h-3.5" />
              <span>History</span>
            </button>
          </div>
        )}
      </div>

      {isUnassignedNonAdmin ? (
        <div
          className="rounded-[6px] border p-8 text-center space-y-3"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
        >
          <div
            className="w-11 h-11 rounded-[6px] border mx-auto flex items-center justify-center"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--surface-elevated)',
              color: 'var(--accent)',
            }}
          >
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>
            Plant Assignment Required for Energy Input
          </h2>
          <p className="text-xs max-w-lg mx-auto leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Energy meter logging is strictly separated by Plant. Your account has not been assigned to a Plant (Section) yet, so all energy inputs and plant reports stay hidden until a Plant Admin or Department Head assigns your unit under Users &amp; Roles.
          </p>
        </div>
      ) : (
        <>

      {errorBanner && (
        <div
          role="alert"
          className="rounded-[6px] border px-4 py-3 text-xs space-y-2.5"
          style={{ borderColor: 'var(--critical)', color: 'var(--critical)', backgroundColor: 'var(--surface)' }}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="font-semibold break-words">{errorBanner}</div>
              {isPermissionError && (
                <p className="leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  Your configured Firestore database ({firebaseConfig.projectId || 'Firebase'} /{' '}
                  {firestoreDatabaseId || '(default)'}) needs rules version{' '}
                  <span className="mono font-semibold" style={{ color: 'var(--text)' }}>
                    {LATEST_RULES_VERSION}
                  </span>{' '}
                  published in Firebase Console for the new Energy Readings &amp; Report Settings collections.
                </p>
              )}
            </div>
          </div>
          {isPermissionError && (
            <div className="flex flex-wrap items-center gap-2 pl-6">
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyTextToClipboard(LATEST_RULES_RAW);
                  if (ok) {
                    setCopiedRules(true);
                    onToast('success', `Copied firestore.rules (${LATEST_RULES_VERSION}) to clipboard.`);
                    setTimeout(() => setCopiedRules(false), 3000);
                  } else {
                    onToast('error', 'Clipboard blocked. Use Download .rules instead.');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border text-xs font-semibold cursor-pointer"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-elevated)', color: 'var(--text)' }}
              >
                {copiedRules ? <Check className="w-3.5 h-3.5" style={{ color: 'var(--ok)' }} /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedRules ? 'Copied Rules' : `Copy firestore.rules (${LATEST_RULES_VERSION})`}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([LATEST_RULES_RAW], { type: 'text/plain;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `firestore-${LATEST_RULES_VERSION}.rules`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border text-xs font-semibold cursor-pointer"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-elevated)', color: 'var(--text)' }}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .rules</span>
              </button>
              <a
                href={getFirebaseConsoleRulesUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border text-xs font-semibold"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-elevated)', color: 'var(--text)' }}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Firebase Console Rules</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  void loadSettings();
                  void loadDateWindow();
                  if (activeTab === 'history') void loadHistory();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: '#111317' }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Filter & Cycle Controls */}
      <div
        className="rounded-[6px] border p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3"
        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Plant / Scope Selector */}
          <div className="flex items-center gap-2">
            <label htmlFor="energy-scope-select" className="text-xs font-medium whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
              Plant:
            </label>
            {!hasPlantAdminAccess && sectionsWithEngines.length <= 1 ? (
              <div
                id="energy-scope-select"
                className="px-3 py-2 text-xs font-medium rounded-[6px] border min-h-[38px] flex items-center gap-2"
                style={{
                  borderColor: 'var(--border-strong)',
                  backgroundColor: 'var(--surface-elevated)',
                  color: 'var(--text)',
                }}
              >
                {sectionsWithEngines[0] ? (
                  <>
                    <span className="mono" style={{ color: 'var(--accent)' }}>
                      {sectionsWithEngines[0].code}
                    </span>
                    <span>
                      {sectionsWithEngines[0].name} ({allEngines.length} Engine{allEngines.length > 1 ? 's' : ''})
                    </span>
                  </>
                ) : (
                  <span>Assigned Plant</span>
                )}
              </div>
            ) : (
              <select
                id="energy-scope-select"
                value={effectiveScopeValue}
                onChange={(e) => setScopeValue(e.target.value)}
                className="px-3 py-2 text-xs rounded-[6px] border min-h-[38px]"
                style={{
                  borderColor: 'var(--border-strong)',
                  backgroundColor: 'var(--surface-elevated)',
                  color: 'var(--text)',
                }}
              >
                {hasPlantAdminAccess && sectionsWithEngines.length > 1 && (
                  <option value="all">
                    All Plants (Grouped Entry · {sectionsWithEngines.length} Plants · {allEngines.length} Engines)
                  </option>
                )}
                {sectionsWithEngines.map((sec) => {
                  const count = allEngines.filter((e) => e.sectionId === sec.id).length;
                  return (
                    <option key={sec.id} value={String(sec.id)}>
                      {sec.code} — {sec.name} ({count} Engine{count > 1 ? 's' : ''})
                    </option>
                  );
                })}
              </select>
            )}
          </div>

          {activeTab === 'entry' && (
            <>
              {/* Report Date Selector */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setReportDate((d) => shiftDateDays(d, -1))}
                  title="Previous report day"
                  aria-label="Previous report day"
                  className="p-2 rounded-[6px] border cursor-pointer hover:opacity-85 min-h-[38px] min-w-[38px] flex items-center justify-center"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-elevated)' }}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="relative flex items-center">
                  <Calendar className="w-3.5 h-3.5 absolute left-2.5 pointer-events-none" style={{ color: 'var(--accent)' }} />
                  <input
                    type="date"
                    aria-label="Report date"
                    value={reportDate}
                    onChange={(e) => e.target.value && setReportDate(e.target.value)}
                    className="pl-8 pr-2.5 py-2 text-xs rounded-[6px] border mono min-h-[38px]"
                    style={{
                      borderColor: 'var(--border-strong)',
                      backgroundColor: 'var(--surface-elevated)',
                      color: 'var(--text)',
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setReportDate((d) => shiftDateDays(d, 1))}
                  title="Next report day"
                  aria-label="Next report day"
                  className="p-2 rounded-[6px] border cursor-pointer hover:opacity-85 min-h-[38px] min-w-[38px] flex items-center justify-center"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-elevated)' }}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setReportDate(getDefaultReportDate())}
                  className="px-2.5 py-2 text-xs font-medium rounded-[6px] border cursor-pointer hover:opacity-85 min-h-[38px]"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-elevated)', color: 'var(--text)' }}
                >
                  Yesterday
                </button>
              </div>
            </>
          )}
        </div>

        {/* Cycle description + Save button */}
        <div className="flex flex-wrap items-center justify-between xl:justify-end gap-3">
          {activeTab === 'entry' ? (
            <>
              <div className="text-[11.5px] mono" style={{ color: 'var(--text-muted)' }}>
                Cycle:{' '}
                <span style={{ color: 'var(--text)' }}>{reportDateDmy} 06:00 AM</span>
                {' → '}
                <span style={{ color: 'var(--text)' }}>{entryDateDmy} 06:00 AM</span>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveBatch()}
                disabled={savingReadings || dirtyEntries.length === 0 || hasValidationErrors}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-[6px] cursor-pointer disabled:opacity-50 min-h-[40px]"
                style={{ backgroundColor: 'var(--accent)', color: '#111317' }}
              >
                {savingReadings ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>
                  {savingReadings
                    ? 'Saving...'
                    : dirtyEntries.length > 0
                    ? `Save Readings (${dirtyEntries.length})`
                    : 'All Saved'}
                </span>
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Window:
              </span>
              {[7, 14, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setHistoryDays(d)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-[4px] border cursor-pointer"
                  style={{
                    borderColor: historyDays === d ? 'var(--accent)' : 'var(--border)',
                    backgroundColor: historyDays === d ? 'var(--cat-engine-bg)' : 'var(--surface-elevated)',
                    color: historyDays === d ? 'var(--cat-engine-ink)' : 'var(--text-muted)',
                  }}
                >
                  {d}d
                </button>
              ))}
              <button
                type="button"
                onClick={() => void loadHistory()}
                disabled={historyLoading}
                className="p-2 rounded-[6px] border cursor-pointer hover:opacity-85"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-elevated)' }}
                aria-label="Refresh history"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Notice for Admin/Department Head if any generators lack a Plant assignment */}
      {unlinkedEnginesCount > 0 && allEngines.length > 0 && hasPlantAdminAccess && (
        <div
          className="rounded-[6px] border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs"
          style={{
            borderColor: 'var(--warning)',
            backgroundColor: 'var(--surface)',
            color: 'var(--text)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Info className="w-4 h-4 shrink-0" style={{ color: 'var(--warning)' }} />
            <span>
              <strong className="mono">{unlinkedEnginesCount}</strong> unlinked generator
              {unlinkedEnginesCount > 1 ? 's are' : ' is'} excluded because{' '}
              {unlinkedEnginesCount > 1 ? 'they are' : 'it is'} not assigned to a Plant (Section).
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenAssets}
            className="px-3 py-1.5 rounded-[6px] border text-xs font-semibold cursor-pointer hover:opacity-85 shrink-0"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--surface-elevated)',
              color: 'var(--text)',
            }}
          >
            Assign in Assets
          </button>
        </div>
      )}

      {/* Empty state if no Plant-linked Engines registered */}
      {allEngines.length === 0 ? (
        <div
          className="rounded-[6px] border p-8 text-center space-y-3"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
        >
          <div
            className="w-11 h-11 rounded-[6px] border mx-auto flex items-center justify-center"
            style={{
              borderColor: 'var(--cat-engine-border)',
              backgroundColor: 'var(--cat-engine-bg)',
              color: 'var(--cat-engine-icon)',
            }}
          >
            <Zap className="w-5 h-5" />
          </div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>
            {unlinkedEnginesCount > 0
              ? 'No Plant-Linked Engines Found'
              : 'No Engines Registered Yet'}
          </h2>
          <p className="text-xs max-w-md mx-auto leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {unlinkedEnginesCount > 0 ? (
              <>
                {unlinkedEnginesCount} engine{unlinkedEnginesCount > 1 ? 's' : ''} in Assets {unlinkedEnginesCount > 1 ? 'are' : 'is'} not linked to a Plant (Section) yet. Assign each generator to a Plant in Assets to enable 6:00 AM MWh logging.
              </>
            ) : (
              <>
                Add assets with type <strong style={{ color: 'var(--cat-engine-ink)' }}>Engine</strong> inside your plant sections in Assets to start recording 6:00 AM MWh readings and generating daily energy reports.
              </>
            )}
          </p>
          {hasPlantAdminAccess && (
            <button
              type="button"
              onClick={onOpenAssets}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-[6px] cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: '#111317' }}
            >
              Open Assets
            </button>
          )}
        </div>
      ) : activeTab === 'entry' ? (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_390px] gap-5 items-start">
          {/* LEFT: Batch Reading Sheet */}
          <div className="space-y-3 min-w-0">
            {/* Compact KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div
                className="rounded-[6px] border p-3"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
              >
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {activeScopeMode === 'plant' ? 'All Plants Total (Exact)' : 'Plant Total (Exact)'}
                </div>
                <div className="mono text-xl font-semibold mt-0.5 tabular-nums" style={{ color: 'var(--accent)' }}>
                  {formatKwhInteger(
                    activeScopeMode === 'plant' ? combinedScopeTotalKwh : generatedReport.totalKwh
                  )}{' '}
                  <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>kwh</span>
                </div>
              </div>
              <div
                className="rounded-[6px] border p-3"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
              >
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Total in MWh
                </div>
                <div className="mono text-xl font-semibold mt-0.5 tabular-nums" style={{ color: 'var(--text)' }}>
                  {formatKwhAsMwhExact(
                    activeScopeMode === 'plant' ? combinedScopeTotalKwh : generatedReport.totalKwh
                  )}{' '}
                  <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>mwh</span>
                </div>
              </div>
              <div
                className="rounded-[6px] border p-3 col-span-2 sm:col-span-1"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
              >
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Engines Calculated
                </div>
                <div className="mono text-xl font-semibold mt-0.5 tabular-nums" style={{ color: 'var(--ok)' }}>
                  {activeScopeMode === 'plant'
                    ? combinedScopeIncludedCount
                    : generatedReport.includedEngineCount}{' '}
                  <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    / {scopedEngines.length}
                  </span>
                </div>
              </div>
            </div>

            {/* Plant-Wise Grouped 6:00 AM Meter Sheet */}
            {loading ? (
              <div
                className="rounded-[6px] border p-8 text-center text-xs"
                style={{
                  borderColor: 'var(--border)',
                  backgroundColor: 'var(--surface)',
                  color: 'var(--text-muted)',
                }}
              >
                Loading readings for {reportDateDmy}...
              </div>
            ) : (
              <div className="space-y-4">
                {plantEntryGroups.map((group) => (
                  <div
                    key={group.section.id}
                    className="rounded-[6px] border overflow-hidden"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                  >
                    {/* Plant Group Header */}
                    <div
                      className="px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2.5"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-elevated)' }}
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span
                          className="text-[11px] mono font-semibold px-1.5 py-0.5 rounded-[3px] border shrink-0"
                          style={{
                            borderColor: 'var(--cat-engine-border)',
                            backgroundColor: 'var(--cat-engine-bg)',
                            color: 'var(--cat-engine-ink)',
                          }}
                        >
                          {group.section.code}
                        </span>
                        <span className="text-xs sm:text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>
                          {group.section.name}
                        </span>
                        <span className="text-[11px] mono" style={{ color: 'var(--text-muted)' }}>
                          Unit -{group.unitLabel} &middot; {group.includedCount}/{group.rows.length} logged
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="text-right leading-tight">
                          <span className="mono text-xs font-semibold tabular-nums" style={{ color: 'var(--accent)' }}>
                            {formatKwhInteger(group.totalKwh)} kwh
                          </span>
                          <span className="mono text-[11px] ml-1.5 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            ({formatKwhAsMwhExact(group.totalKwh)} mwh)
                          </span>
                        </div>

                        {group.dirtyRows.length > 0 && (
                          <button
                            type="button"
                            disabled={savingReadings || group.hasGroupErrors}
                            onClick={() => void handleSaveBatch(group.dirtyRows)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-[4px] cursor-pointer disabled:opacity-50"
                            style={{ backgroundColor: 'var(--accent)', color: '#111317' }}
                          >
                            <Save className="w-3 h-3" />
                            <span>Save ({group.dirtyRows.length})</span>
                          </button>
                        )}

                        {activeScopeMode === 'plant' && hasPlantAdminAccess && (
                          <button
                            type="button"
                            onClick={() => setScopeValue(String(group.section.id))}
                            className="px-2 py-1 text-[11px] font-medium rounded-[4px] border cursor-pointer hover:opacity-85"
                            style={{
                              borderColor: 'var(--border)',
                              backgroundColor: 'var(--surface)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            Focus
                          </button>
                        )}
                      </div>
                    </div>

                    <div
                      className="px-4 py-1.5 border-b text-[11px] flex items-center justify-between"
                      style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                    >
                      <span>6:00 AM Meter Sheet ({reportDateDmy})</span>
                      <span>
                        Opening = {prevDateDmy} 6 AM &middot; Closing = {entryDateDmy} 6 AM
                      </span>
                    </div>

                    <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
                      {group.rows.map((row) => {
                        const isResetOpen =
                          row.draft.entryKind === 'reset' || expandedResetIds[row.engine.id];
                        return (
                          <div
                            key={row.engine.id}
                            className="p-3.5 space-y-2.5 transition-colors"
                            style={{
                              borderColor: 'var(--border)',
                              backgroundColor: row.draft.dirty ? 'var(--cat-engine-bg)' : 'transparent',
                            }}
                          >
                            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.2fr)_125px_150px_135px] gap-3 items-start md:items-center">
                              {/* Engine Name & Editable Report Label */}
                              <div className="space-y-1 min-w-0">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className="text-[11px] mono px-1.5 py-0.5 rounded-[3px] border shrink-0"
                                    style={{
                                      borderColor: 'var(--cat-engine-border)',
                                      color: 'var(--cat-engine-ink)',
                                    }}
                                  >
                                    {group.section.code}
                                  </span>
                                  <span className="text-xs font-medium truncate" style={{ color: 'var(--text)' }}>
                                    {row.engine.name}
                                  </span>
                                </div>
                                {hasPlantAdminAccess ? (
                                  <div className="flex items-center gap-1.5">
                                    <label
                                      htmlFor={`eng-label-${row.engine.id}`}
                                      className="text-[10.5px] shrink-0"
                                      style={{ color: 'var(--text-muted)' }}
                                    >
                                      Report Label:
                                    </label>
                                    <input
                                      id={`eng-label-${row.engine.id}`}
                                      type="text"
                                      maxLength={ENERGY_FIELD_LIMITS.maxLabelLength}
                                      value={labelOverrides[String(row.engine.id)] ?? row.label}
                                      onChange={(e) =>
                                        setLabelOverrides((prev) => ({
                                          ...prev,
                                          [String(row.engine.id)]: e.target.value,
                                        }))
                                      }
                                      placeholder={row.engine.name}
                                      className="px-2 py-0.5 text-[11.5px] rounded-[4px] border min-w-0 flex-1 max-w-[175px]"
                                      style={{
                                        borderColor: 'var(--border)',
                                        backgroundColor: 'var(--surface)',
                                        color: 'var(--text)',
                                      }}
                                    />
                                  </div>
                                ) : (
                                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                                    Report Label: <span className="mono" style={{ color: 'var(--text)' }}>{row.label}</span>
                                  </div>
                                )}
                              </div>

                          {/* Opening Reading (Prev 6 AM) */}
                          <div className="md:text-right">
                            <div className="text-[10.5px] md:hidden" style={{ color: 'var(--text-muted)' }}>
                              Opening ({prevDateDmy})
                            </div>
                            {row.prev ? (
                              <div>
                                <div className="mono text-xs font-medium" style={{ color: 'var(--text)' }}>
                                  {row.prev.closingMwhText} mwh
                                </div>
                                <div className="mono text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                                  {formatKwhInteger(row.prev.closingKwh)} kwh
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11px]" style={{ color: 'var(--warning)' }}>
                                Missing prev
                              </span>
                            )}
                          </div>

                          {/* Closing 6 AM Input */}
                          <div className="space-y-1">
                            <div className="text-[10.5px] md:hidden" style={{ color: 'var(--text-muted)' }}>
                              Closing ({entryDateDmy} 6 AM)
                            </div>
                            <input
                              type="text"
                              inputMode="decimal"
                              disabled={!row.canEdit}
                              placeholder="MWh reading"
                              aria-label={`${row.engine.name} closing MWh reading`}
                              value={row.draft.closingMwh}
                              onChange={(e) =>
                                updateDraft(row.engine.id, { closingMwh: e.target.value })
                              }
                              className="w-full px-2.5 py-2 text-sm font-medium rounded-[6px] border mono min-h-[38px] disabled:opacity-50"
                              style={{
                                borderColor:
                                  row.status === 'error'
                                    ? 'var(--critical)'
                                    : row.draft.dirty
                                    ? 'var(--accent)'
                                    : 'var(--border-strong)',
                                backgroundColor: 'var(--surface)',
                                color: 'var(--text)',
                              }}
                            />
                            <div className="flex items-center gap-1">
                              {(['daily', 'baseline', 'reset'] as const).map((k) => {
                                const active = row.draft.entryKind === k;
                                return (
                                  <button
                                    key={k}
                                    type="button"
                                    disabled={!row.canEdit}
                                    onClick={() => {
                                      updateDraft(row.engine.id, { entryKind: k });
                                      if (k === 'reset') {
                                        setExpandedResetIds((p) => ({ ...p, [row.engine.id]: true }));
                                      }
                                    }}
                                    className="px-1.5 py-0.5 text-[10px] rounded-[3px] border cursor-pointer disabled:opacity-50"
                                    style={{
                                      borderColor: active ? 'var(--accent)' : 'var(--border)',
                                      backgroundColor: active ? 'var(--surface-elevated)' : 'transparent',
                                      color: active ? 'var(--accent)' : 'var(--text-muted)',
                                    }}
                                  >
                                    {k === 'daily' ? 'Daily' : k === 'baseline' ? 'Base' : 'Reset'}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Calculated Daily Delta */}
                          <div className="md:text-right">
                            <div className="text-[10.5px] md:hidden" style={{ color: 'var(--text-muted)' }}>
                              Daily Generated
                            </div>
                            {row.status === 'ok' && row.deltaKwh !== null ? (
                              <div>
                                <div className="mono text-sm font-semibold inline-flex items-center gap-1" style={{ color: 'var(--ok)' }}>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{formatKwhAsMwhOneDecimal(row.deltaKwh)} mwh</span>
                                </div>
                                <div className="mono text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                                  {formatKwhInteger(row.deltaKwh)} kwh
                                </div>
                              </div>
                            ) : row.status === 'baseline' ? (
                              <span className="text-[11px] font-medium" style={{ color: 'var(--info)' }}>
                                Base logged
                              </span>
                            ) : row.status === 'missing_previous' ? (
                              <span className="text-[11px] font-medium" style={{ color: 'var(--warning)' }}>
                                Need prev day
                              </span>
                            ) : row.status === 'error' ? (
                              <span className="text-[11px] font-medium" style={{ color: 'var(--critical)' }}>
                                Check value
                              </span>
                            ) : (
                              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                —
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Reset fields */}
                        {isResetOpen && row.draft.entryKind === 'reset' && (
                          <div
                            className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-2.5 rounded-[6px] border"
                            style={{ borderColor: 'var(--cat-engine-border)', backgroundColor: 'var(--surface)' }}
                          >
                            <div className="space-y-0.5">
                              <label className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                                Old Meter Final (MWh, optional)
                              </label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.draft.preResetFinalMwh}
                                onChange={(e) =>
                                  updateDraft(row.engine.id, { preResetFinalMwh: e.target.value })
                                }
                                placeholder="e.g. 999.999"
                                className="w-full px-2.5 py-1.5 text-xs rounded-[4px] border mono"
                                style={{
                                  borderColor: 'var(--border-strong)',
                                  backgroundColor: 'var(--surface-elevated)',
                                  color: 'var(--text)',
                                }}
                              />
                            </div>
                            <div className="space-y-0.5">
                              <label className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                                New Meter Start (MWh)
                              </label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.draft.newMeterStartMwh}
                                onChange={(e) =>
                                  updateDraft(row.engine.id, { newMeterStartMwh: e.target.value })
                                }
                                placeholder="0"
                                className="w-full px-2.5 py-1.5 text-xs rounded-[4px] border mono"
                                style={{
                                  borderColor: 'var(--border-strong)',
                                  backgroundColor: 'var(--surface-elevated)',
                                  color: 'var(--text)',
                                }}
                              />
                            </div>
                          </div>
                        )}

                        {/* Row inline error or warning */}
                        {(row.errorMsg || row.warnMsg) && (
                          <div
                            className="text-[11px] flex items-center gap-1.5"
                            style={{ color: row.errorMsg ? 'var(--critical)' : 'var(--warning)' }}
                          >
                            {row.errorMsg ? (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <Info className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{row.errorMsg || row.warnMsg}</span>
                          </div>
                        )}
                      </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* RIGHT: Ready-to-Copy Plant-Wise Report Panel */}
          {activeScopeMode === 'plant' ? (
            <div className="space-y-3.5 xl:sticky xl:top-20">
              {/* Top Multi-Plant Summary & Copy All Bar */}
              <div
                className="rounded-[6px] border p-3.5 space-y-2.5"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
                      Plant-Wise Ready-to-Copy Reports ({plantWiseReports.length})
                    </h2>
                    <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      Separated by plant for {reportDateDmy} &middot; Copy individually or all at once
                    </p>
                  </div>
                </div>
                {plantWiseReports.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyAllPlants('bold')}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-[6px] cursor-pointer min-h-[38px]"
                      style={{ backgroundColor: 'var(--accent)', color: '#111317' }}
                    >
                      {copiedMode === 'all-bold' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedMode === 'all-bold' ? 'Copied All!' : 'Copy All Plants'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyAllPlants('plain')}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-[6px] border cursor-pointer hover:opacity-85 min-h-[38px]"
                      style={{
                        borderColor: 'var(--border-strong)',
                        backgroundColor: 'var(--surface-elevated)',
                        color: 'var(--text)',
                      }}
                    >
                      {copiedMode === 'all-plain' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedMode === 'all-plain' ? 'Copied Plain!' : 'Copy All Plain'}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Separated Per-Plant Cards */}
              {plantWiseReports.map((plant) => {
                const boldCopyKey = `plant-${plant.sectionId}-bold`;
                const plainCopyKey = `plant-${plant.sectionId}-plain`;
                return (
                  <div
                    key={plant.sectionId}
                    className="rounded-[6px] border p-3.5 space-y-3"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>
                          {plant.sectionName}
                        </div>
                        <div className="text-[11px] flex flex-wrap items-center gap-1.5 mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          <span className="mono">{plant.sectionCode}</span>
                          <span aria-hidden="true">&middot;</span>
                          <span>Unit -{plant.unitLabel}</span>
                          <span aria-hidden="true">&middot;</span>
                          <span
                            className="font-medium"
                            style={{
                              color:
                                plant.includedEngineCount === plant.engineCount
                                  ? 'var(--ok)'
                                  : 'var(--warning)',
                            }}
                          >
                            {plant.includedEngineCount}/{plant.engineCount} logged
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="mono text-sm font-semibold tabular-nums" style={{ color: 'var(--accent)' }}>
                          {formatKwhInteger(plant.totalKwh)} kwh
                        </div>
                        <div className="mono text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {plant.totalMwhExact} mwh
                        </div>
                      </div>
                    </div>

                    <pre
                      className="rounded-[6px] border p-3 text-[12px] leading-relaxed mono whitespace-pre-wrap overflow-x-auto select-all"
                      style={{
                        borderColor: 'var(--border-strong)',
                        backgroundColor: 'var(--bg)',
                        color: 'var(--text)',
                      }}
                    >
                      {plant.boldText}
                    </pre>

                    {plant.pendingEngineCount > 0 && (
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {plant.pendingEngineCount} engine{plant.pendingEngineCount > 1 ? 's' : ''} pending daily delta.
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void copyTextWithFeedback(
                            boldCopyKey,
                            plant.boldText,
                            `Copied ${plant.sectionName} Daily Energy Report.`
                          )
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-[6px] cursor-pointer min-h-[38px] whitespace-nowrap"
                        style={{ backgroundColor: 'var(--accent)', color: '#111317' }}
                      >
                        {copiedMode === boldCopyKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedMode === boldCopyKey ? 'Copied!' : 'Copy Report'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void copyTextWithFeedback(
                            plainCopyKey,
                            plant.plainText,
                            `Copied ${plant.sectionName} plain text report.`
                          )
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-[6px] border cursor-pointer hover:opacity-85 min-h-[38px] whitespace-nowrap"
                        style={{
                          borderColor: 'var(--border-strong)',
                          backgroundColor: 'var(--surface-elevated)',
                          color: 'var(--text)',
                        }}
                      >
                        {copiedMode === plainCopyKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedMode === plainCopyKey ? 'Copied!' : 'Plain'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setScopeValue(String(plant.sectionId))}
                        className="inline-flex items-center justify-center px-2.5 py-2 text-xs font-medium rounded-[6px] border cursor-pointer hover:opacity-85 min-h-[38px] whitespace-nowrap"
                        style={{
                          borderColor: 'var(--border)',
                          backgroundColor: 'var(--surface-elevated)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        Customize
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              className="rounded-[6px] border p-4 space-y-4 xl:sticky xl:top-20"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>
                    Ready-to-Copy Report
                  </h2>
                  {activeSection && (
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {activeSection.code} &middot; {activeSection.name}
                    </div>
                  )}
                </div>
                {hasPlantAdminAccess && (
                  <button
                    type="button"
                    onClick={() => void handleSaveTemplate()}
                    disabled={savingTemplate}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-[4px] border cursor-pointer hover:opacity-85 disabled:opacity-50"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-elevated)', color: 'var(--text)' }}
                  >
                    <Save className="w-3 h-3" />
                    <span>{savingTemplate ? 'Saving...' : 'Save Template'}</span>
                  </button>
                )}
              </div>

              {/* Report Customization Controls (Admin / Department Head) */}
              {hasPlantAdminAccess && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label htmlFor="report-greeting" className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        Greeting
                      </label>
                      <input
                        id="report-greeting"
                        type="text"
                        maxLength={ENERGY_FIELD_LIMITS.maxGreetingLength}
                        value={greeting}
                        onChange={(e) => setGreeting(e.target.value)}
                        placeholder="DGM Sir"
                        className="w-full px-2.5 py-1.5 text-xs rounded-[6px] border"
                        style={{
                          borderColor: 'var(--border-strong)',
                          backgroundColor: 'var(--surface-elevated)',
                          color: 'var(--text)',
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="report-unit-label" className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        Unit Label
                      </label>
                      <input
                        id="report-unit-label"
                        type="text"
                        maxLength={ENERGY_FIELD_LIMITS.maxUnitLabelLength}
                        value={unitLabel}
                        onChange={(e) => setUnitLabel(e.target.value)}
                        placeholder="04"
                        className="w-full px-2.5 py-1.5 text-xs rounded-[6px] border"
                        style={{
                          borderColor: 'var(--border-strong)',
                          backgroundColor: 'var(--surface-elevated)',
                          color: 'var(--text)',
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeBoldMarkers}
                        onChange={(e) => setIncludeBoldMarkers(e.target.checked)}
                      />
                      <span style={{ color: 'var(--text)' }}>WhatsApp bold (*...*)</span>
                    </label>
                  </div>
                </>
              )}

              {/* Live Monospace Preview */}
              <pre
                className="rounded-[6px] border p-3.5 text-[12.5px] leading-relaxed mono whitespace-pre-wrap overflow-x-auto select-all"
                style={{
                  borderColor: 'var(--border-strong)',
                  backgroundColor: 'var(--bg)',
                  color: 'var(--text)',
                }}
              >
                {generatedReport.text}
              </pre>

              {/* Rounding Transparency Note */}
              {generatedReport.hasRoundingVariance && (
                <div
                  className="rounded-[6px] border px-3 py-2 text-[11px] flex items-start gap-2 leading-snug"
                  style={{
                    borderColor: 'var(--warning)',
                    backgroundColor: 'var(--surface-elevated)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--warning)' }} />
                  <span>
                    1-decimal display sum:{' '}
                    <strong className="mono" style={{ color: 'var(--text)' }}>
                      {(generatedReport.displayedMwhTenthsSum / 10).toFixed(1)} mwh
                    </strong>{' '}
                    &middot; Exact total:{' '}
                    <strong className="mono" style={{ color: 'var(--text)' }}>
                      {formatKwhInteger(generatedReport.totalKwh)} kwh
                    </strong>{' '}
                    (due to 3-decimal MWh readings).
                  </span>
                </div>
              )}

              {generatedReport.pendingEngineCount > 0 && (
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Note: {generatedReport.pendingEngineCount} engine
                  {generatedReport.pendingEngineCount > 1 ? 's' : ''} without a valid daily delta are omitted from the copied report.
                </div>
              )}

              {/* One-Click Copy Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyReport('bold')}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-[6px] cursor-pointer min-h-[42px]"
                  style={{ backgroundColor: 'var(--accent)', color: '#111317' }}
                >
                  {copiedMode === 'bold' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedMode === 'bold' ? 'Copied!' : 'Copy Report'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyReport('plain')}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-[6px] border cursor-pointer hover:opacity-85 min-h-[42px]"
                  style={{
                    borderColor: 'var(--border-strong)',
                    backgroundColor: 'var(--surface-elevated)',
                    color: 'var(--text)',
                  }}
                >
                  {copiedMode === 'plain' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedMode === 'plain' ? 'Copied!' : 'Copy Plain'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* HISTORY TAB */
        <div
          className="rounded-[6px] border overflow-hidden"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
        >
          {historyLoading ? (
            <div className="p-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              Loading last {historyDays} days of readings...
            </div>
          ) : filteredHistoryRows.length === 0 ? (
            <div className="p-8 text-center space-y-1">
              <div className="text-sm font-medium" style={{ color: 'var(--text)' }}>
                No energy readings recorded in the last {historyDays} days
              </div>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Switch to Daily Entry &amp; Report to enter your first 6:00 AM readings.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr
                    className="border-b"
                    style={{
                      borderColor: 'var(--border)',
                      backgroundColor: 'var(--surface-elevated)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <th className="px-3.5 py-2.5 font-medium">Report Date</th>
                    <th className="px-3.5 py-2.5 font-medium">Section</th>
                    <th className="px-3.5 py-2.5 font-medium">Engine</th>
                    <th className="px-3.5 py-2.5 font-medium">Type</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Opening (MWh)</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Closing (MWh)</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Daily (MWh)</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Exact (kWh)</th>
                    <th className="px-3.5 py-2.5 font-medium">Entered By</th>
                    <th className="px-3.5 py-2.5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border)' }}>
                  {filteredHistoryRows.map((row) => {
                    const eng = engineById.get(row.machineId);
                    const sec = sectionsById.get(row.sectionId);
                    return (
                      <tr key={row.id} className="hover:opacity-95">
                        <td className="px-3.5 py-2.5 mono whitespace-nowrap" style={{ color: 'var(--text)' }}>
                          {formatReportDateDMY(row.reportDate)}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                          {sec ? sec.name : `#${row.sectionId}`}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap font-medium" style={{ color: 'var(--text)' }}>
                          {eng ? eng.name : `Engine #${row.machineId}`}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap capitalize" style={{ color: 'var(--text-muted)' }}>
                          {row.entryKind}
                        </td>
                        <td className="px-3.5 py-2.5 mono text-right" style={{ color: 'var(--text-muted)' }}>
                          {row.openingKwh !== null ? formatKwhAsMwhExact(row.openingKwh) : '—'}
                        </td>
                        <td className="px-3.5 py-2.5 mono text-right font-medium" style={{ color: 'var(--text)' }}>
                          {row.closingMwhText}
                        </td>
                        <td className="px-3.5 py-2.5 mono text-right font-semibold" style={{ color: row.deltaKwh !== null ? 'var(--ok)' : 'var(--text-muted)' }}>
                          {row.deltaKwh !== null ? formatKwhAsMwhOneDecimal(row.deltaKwh) : '—'}
                        </td>
                        <td className="px-3.5 py-2.5 mono text-right" style={{ color: 'var(--text)' }}>
                          {row.deltaKwh !== null ? formatKwhInteger(row.deltaKwh) : '—'}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                          {row.enteredByName}
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setReportDate(row.reportDate);
                                setActiveTab('entry');
                              }}
                              className="px-2 py-1 text-[11px] rounded-[4px] border cursor-pointer hover:opacity-85"
                              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                            >
                              Open
                            </button>
                            {isCompanyAdmin && (
                              confirmDeleteId === row.id ? (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteHistoryRow(row.id)}
                                  className="px-2 py-1 text-[11px] rounded-[4px] cursor-pointer font-semibold"
                                  style={{ backgroundColor: 'var(--critical)', color: '#fff' }}
                                >
                                  Confirm
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(row.id)}
                                  title="Delete reading"
                                  aria-label="Delete reading"
                                  className="p-1 rounded-[4px] border cursor-pointer hover:opacity-85"
                                  style={{ borderColor: 'var(--border)', color: 'var(--critical)' }}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );
};
