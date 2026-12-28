import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Machine, MachineHistoryItem, formatRunningHours, sanitizeAssetType } from '../types.ts';

interface LogBookPdfOptions {
  companyName?: string;
  companyCode?: string;
  machine: Machine;
  entries: MachineHistoryItem[];
  filterLabel?: string;
}

export function exportMaintenanceLogBookPdf({
  companyName,
  companyCode,
  machine,
  entries,
  filterLabel,
}: LogBookPdfOptions): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const assetType = sanitizeAssetType(machine.assetType);
  const totalCost = entries.reduce((sum, item) => sum + (Number(item.costIncurred) || 0), 0);

  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 17, 21);
  doc.text(`${assetType.toUpperCase()} MAINTENANCE LOG BOOK`, 40, 42);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(75, 85, 99);
  const companyLine = [companyName, companyCode ? `(${companyCode})` : '']
    .filter(Boolean)
    .join(' ');
  if (companyLine) {
    doc.text(companyLine, 40, 58);
  }
  doc.text(`Printed: ${new Date().toLocaleString()}`, pageWidth - 40, 42, { align: 'right' });
  if (filterLabel) {
    doc.text(`Filter: ${filterLabel}`, pageWidth - 40, 58, { align: 'right' });
  }

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.75);
  doc.line(40, 68, pageWidth - 40, 68);

  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 17, 21);
  doc.text(`${machine.name}  [${machine.code}]`, 40, 86);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(55, 65, 81);
  const metaParts = [
    `Type: ${assetType}`,
    `OEM: ${machine.manufacturer || '—'}`,
    `Model: ${machine.modelNumber || '—'}`,
    `S/N: ${machine.serialNumber || '—'}`,
    `Entries: ${entries.length}`,
    `Total Cost: $${totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
  ];
  doc.text(metaParts.join('   |   '), 40, 102);

  const body = entries.map((item, idx) => [
    String(idx + 1),
    item.eventDate || (item.completedAt ? item.completedAt.slice(0, 10) : '—'),
    item.eventType || 'General',
    item.summary || '—',
    item.workDescription || item.notes || '—',
    item.partsReplaced || '—',
    item.technician || '—',
    item.runningHrAtCompletion !== undefined
      ? `${formatRunningHours(item.runningHrAtCompletion, 1)} hr`
      : '—',
    `$${(Number(item.costIncurred) || 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`,
  ]);

  autoTable(doc, {
    startY: 116,
    margin: { left: 40, right: 40, bottom: 36 },
    head: [[
      '#',
      'Date',
      'Type',
      'Summary / Work Title',
      'Work Description / Notes',
      'Parts Used',
      'Technician',
      'Running Hr',
      'Cost',
    ]],
    body: body.length > 0
      ? body
      : [['—', '—', '—', 'No log book entries recorded for this filter.', '—', '—', '—', '—', '—']],
    theme: 'grid',
    styles: {
      fontSize: 8.2,
      cellPadding: 5,
      textColor: [15, 17, 21],
      lineColor: [0, 0, 0],
      lineWidth: 0.4,
      valign: 'top',
    },
    headStyles: {
      fillColor: [237, 239, 243],
      textColor: [15, 17, 21],
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: 0.6,
    },
    columnStyles: {
      0: { cellWidth: 24, halign: 'center' },
      1: { cellWidth: 64 },
      2: { cellWidth: 82 },
      3: { cellWidth: 118 },
      4: { cellWidth: 145 },
      5: { cellWidth: 108 },
      6: { cellWidth: 80 },
      7: { cellWidth: 66, halign: 'right' },
      8: { cellWidth: 68, halign: 'right' },
    },
  });

  const safeCode = (machine.code || `unit-${machine.id}`)
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-');
  doc.save(`${safeCode}-maintenance-log-book.pdf`);
}
