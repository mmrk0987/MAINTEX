import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  LocalWorkspaceDataset,
  SYNC_APP_NAME,
  SYNC_APP_SLUG,
  SYNC_COLLECTIONS,
  SYNC_COLLECTION_LABELS,
  SYNC_CURRENCY,
  SyncCollectionName,
  SyncRecordBase,
} from './syncConfig.ts';

export function getPreviousMonthKey(referenceDate: Date = new Date()): string {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth(); // 0-indexed current month -> previous month is month - 1
  const prev = new Date(year, month - 1, 1);
  const y = prev.getFullYear();
  const m = String(prev.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatMonthLabel(monthKey: string): string {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthKey;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, 1);
  return date.toLocaleString('en-US', { month: 'long', year: 'numeric' });
}

export function getCurrentMonthDay(): number {
  return new Date().getDate();
}

function recordMatchesMonth(record: SyncRecordBase, monthKey: string): boolean {
  const candidateFields = [
    'updatedAt',
    'createdAt',
    'reportedAt',
    'checkedAt',
    'eventDate',
    'issuedAt',
    'receivedAt',
    'triggeredAt',
    'uploadedAt',
    'installedDate',
    'nextDueDate',
  ];
  for (const field of candidateFields) {
    const val = record[field];
    if (typeof val === 'string' && val.startsWith(monthKey)) {
      return true;
    }
  }
  return false;
}

function safeCell(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—';
  }
  if (typeof value === 'string') {
    return value.length > 70 ? `${value.slice(0, 67)}...` : value || '—';
  }
  try {
    const str = JSON.stringify(value);
    return str.length > 60 ? `${str.slice(0, 57)}...` : str;
  } catch {
    return '—';
  }
}

function pickSummaryColumns(rows: SyncRecordBase[]): string[] {
  const preferred = [
    'id',
    'code',
    'ticketCode',
    'complaintCode',
    'reqNumber',
    'docCode',
    'partNumber',
    'issueCode',
    'grnCode',
    'scheduleCode',
    'name',
    'title',
    'failureMode',
    'itemDescription',
    'summary',
    'status',
    'severity',
    'priority',
    'workflowStage',
    'complianceStatus',
    'condition',
    'unitCost',
    'estimatedTotalCost',
    'costIncurred',
    'quantityOnHand',
    'updatedAt',
  ];

  const available = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      available.add(key);
    }
  }

  const chosen: string[] = [];
  for (const key of preferred) {
    if (available.has(key) && chosen.length < 6) {
      chosen.push(key);
    }
  }
  if (chosen.length < 4) {
    for (const key of available) {
      if (!chosen.includes(key) && chosen.length < 6) {
        chosen.push(key);
      }
    }
  }
  return chosen.length > 0 ? chosen : ['id', 'updatedAt'];
}

function sumNumericField(rows: SyncRecordBase[], fields: string[]): number {
  let total = 0;
  for (const row of rows) {
    for (const f of fields) {
      const v = Number(row[f]);
      if (Number.isFinite(v) && v > 0) {
        total += v;
        break;
      }
    }
  }
  return total;
}

export interface GeneratedMonthlyPdf {
  monthKey: string;
  monthLabel: string;
  filename: string;
  doc: jsPDF;
  bytes: Uint8Array;
  summaryText: string;
}

export function generateMonthlySummaryPdf(
  dataset: LocalWorkspaceDataset,
  monthKey: string = getPreviousMonthKey(),
  accountEmail?: string | null
): GeneratedMonthlyPdf {
  const monthLabel = formatMonthLabel(monthKey);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header band
  doc.setFillColor(18, 20, 24);
  doc.rect(0, 0, pageWidth, 84, 'F');
  doc.setFillColor(245, 165, 36);
  doc.rect(0, 81, pageWidth, 3, 'F');

  doc.setTextColor(232, 234, 237);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(`${SYNC_APP_NAME} — Monthly Summary Report`, 40, 38);

  doc.setTextColor(154, 161, 172);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(
    `Reporting Period: ${monthLabel} (${monthKey})   |   Currency: ${SYNC_CURRENCY}   |   Generated: ${new Date().toISOString().slice(0, 10)}`,
    40,
    56
  );
  if (accountEmail) {
    doc.text(`Workspace Account: ${accountEmail}`, 40, 70);
  }

  // Executive Summary KPI calculations
  const machines = dataset.collections.machines || [];
  const runningMachines = machines.filter((m) => m.status === 'Running').length;
  const breakdowns = dataset.collections.breakdownLogs || [];
  const openBreakdowns = breakdowns.filter(
    (b) => b.status !== 'Resolved' && b.status !== 'Closed'
  ).length;
  const complaints = dataset.collections.complaints || [];
  const openComplaints = complaints.filter((c) => c.workflowStage !== 'Closed').length;
  const lowStock = (dataset.collections.lowStockAlerts || []).filter(
    (a) => a.alertStatus !== 'Resolved'
  ).length;
  const requisitions = dataset.collections.requisitions || [];
  const reqCost = sumNumericField(requisitions, ['estimatedTotalCost']);
  const historyCost = sumNumericField(dataset.collections.machineHistory || [], ['costIncurred']);
  const totalRecords = SYNC_COLLECTIONS.reduce(
    (sum, name) => sum + (dataset.collections[name]?.length || 0),
    0
  );
  const periodRecords = SYNC_COLLECTIONS.reduce(
    (sum, name) =>
      sum + (dataset.collections[name] || []).filter((r) => recordMatchesMonth(r, monthKey)).length,
    0
  );

  doc.setTextColor(15, 17, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Executive Summary KPIs', 40, 114);

  autoTable(doc, {
    startY: 124,
    theme: 'grid',
    head: [['Key Metric', 'Value', 'Notes']],
    body: [
      ['Total Saved Records', String(totalRecords), `${periodRecords} updated/logged in ${monthKey}`],
      ['Registered Machines & Engines', String(machines.length), `${runningMachines} running`],
      ['Breakdown Logs', String(breakdowns.length), `${openBreakdowns} open / active`],
      ['Preventive Schedules', String((dataset.collections.preventiveSchedules || []).length), 'Tracked running-hour PM plans'],
      ['Complaints', String(complaints.length), `${openComplaints} open`],
      ['Spare Parts Catalog', String((dataset.collections.spareParts || []).length), `${lowStock} active low-stock alert(s)`],
      ['Requisitions Estimated Value', `${SYNC_CURRENCY} ${reqCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, `${requisitions.length} total requisition(s)`],
      ['Logged Maintenance Spend', `${SYNC_CURRENCY} ${historyCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'From Machine History records'],
    ],
    headStyles: { fillColor: [26, 29, 35], textColor: [245, 165, 36], fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: [20, 24, 30] },
    margin: { left: 40, right: 40 },
  });

  // One table per collection
  let cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 280) + 24;

  for (const name of SYNC_COLLECTIONS as readonly SyncCollectionName[]) {
    const allRows = dataset.collections[name] || [];
    const monthRows = allRows.filter((r) => recordMatchesMonth(r, monthKey));
    const displayRows = monthRows.length > 0 ? monthRows : allRows;

    if (cursorY > 720) {
      doc.addPage();
      cursorY = 48;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 17, 21);
    const label = SYNC_COLLECTION_LABELS[name];
    const scopeNote =
      monthRows.length > 0
        ? `${monthRows.length} in ${monthKey} (${allRows.length} total)`
        : `${allRows.length} total record(s)`;
    doc.text(`${label} — ${scopeNote}`, 40, cursorY);

    if (displayRows.length === 0) {
      autoTable(doc, {
        startY: cursorY + 8,
        theme: 'plain',
        body: [['No records saved in this collection yet.']],
        bodyStyles: { fontSize: 8.5, textColor: [107, 114, 128], fontStyle: 'italic' },
        margin: { left: 40, right: 40 },
      });
    } else {
      const cols = pickSummaryColumns(displayRows);
      autoTable(doc, {
        startY: cursorY + 8,
        theme: 'striped',
        head: [cols],
        body: displayRows.slice(0, 60).map((row) => cols.map((col) => safeCell(row[col]))),
        headStyles: { fillColor: [38, 42, 49], textColor: [232, 234, 237], fontSize: 8 },
        bodyStyles: { fontSize: 7.5, textColor: [30, 35, 42], cellPadding: 4 },
        styles: { overflow: 'linebreak' },
        margin: { left: 40, right: 40 },
      });
    }

    cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || cursorY + 30) + 20;
  }

  // Page footer
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120, 126, 136);
    doc.text(
      `${SYNC_APP_NAME} · ${monthLabel} Summary · Page ${i} of ${pageCount}`,
      40,
      doc.internal.pageSize.getHeight() - 20
    );
  }

  const filename = `${SYNC_APP_SLUG}-summary-${monthKey}.pdf`;
  const arrayBuffer = doc.output('arraybuffer');
  const bytes = new Uint8Array(arrayBuffer);

  const summaryText = [
    `Hello,`,
    ``,
    `Attached is your ${SYNC_APP_NAME} monthly summary report for ${monthLabel} (${monthKey}).`,
    ``,
    `Key Highlights:`,
    `- Total Saved Records: ${totalRecords} (${periodRecords} in ${monthKey})`,
    `- Registered Machines & Engines: ${machines.length} (${runningMachines} running)`,
    `- Open Breakdowns: ${openBreakdowns}`,
    `- Open Complaints: ${openComplaints}`,
    `- Active Low-Stock Alerts: ${lowStock}`,
    `- Requisitions Estimated Value: ${SYNC_CURRENCY} ${reqCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    `- Logged Maintenance Spend: ${SYNC_CURRENCY} ${historyCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    ``,
    `Generated automatically from your local-first ${SYNC_APP_NAME} workspace.`,
  ].join('\n');

  return { monthKey, monthLabel, filename, doc, bytes, summaryText };
}

export function downloadMonthlyPdf(pdf: GeneratedMonthlyPdf): void {
  pdf.doc.save(pdf.filename);
}
