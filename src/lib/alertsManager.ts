/**
 * CMMS Alert Clearing & Silencing System
 * Supports ISA-18.2 style Alarm Acknowledge / Silence / Stop / Restore.
 */

export const matchAlertId = (targetId: string, clearedId: string): boolean => {
  if (targetId === clearedId) return true;
  // Match preventive maintenance variations: pm-12, pm-ov-12, pm-due-12, pm-info-12
  if (targetId.startsWith('pm-') && clearedId.startsWith('pm-')) {
    const rawTarget = targetId.replace(/^pm-(ov|due|info)-/, '').replace(/^pm-/, '');
    const rawCleared = clearedId.replace(/^pm-(ov|due|info)-/, '').replace(/^pm-/, '');
    return rawTarget === rawCleared;
  }
  return false;
};

export const isAlertCleared = (id: string, clearedIds: string[]): boolean => {
  return clearedIds.some((c) => matchAlertId(id, c));
};

export const getClearedAlertsStorageKey = (companyCode?: string): string => {
  return `maintex_cleared_alerts_${companyCode || 'default'}`;
};

export const loadClearedAlertsFromStorage = (companyCode?: string): string[] => {
  try {
    const raw = localStorage.getItem(getClearedAlertsStorageKey(companyCode));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveClearedAlertsToStorage = (clearedIds: string[], companyCode?: string): void => {
  try {
    localStorage.setItem(getClearedAlertsStorageKey(companyCode), JSON.stringify(clearedIds));
  } catch {
    // Ignore storage quota errors
  }
};
