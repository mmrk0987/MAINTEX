import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  BookOpen,
  Boxes,
  CheckCircle2,
  ClipboardList,
  CloudUpload,
  Cpu,
  FileText,
  LayoutDashboard,
  Lightbulb,
  Mail,
  Search,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { NavSectionId } from '../types.ts';
import { EmptyState, PageHeader, StatusBadge } from './ui/CmmsPrimitives.tsx';

interface InstructionsBookProps {
  companyName?: string;
  companyCode?: string;
  onNavigate?: (section: NavSectionId) => void;
}

interface GuideSectionItem {
  id: NavSectionId;
  sectionIndex: string;
  title: string;
  icon: React.FC<any>;
  summary?: string;
  whatItShows?: string;
  intro?: string;
  bullets?: { label: string; desc: string }[];
  workflowSteps?: string[];
}

const GUIDE_SECTIONS: GuideSectionItem[] = [
  {
    id: 'dashboard',
    sectionIndex: '01',
    title: 'Dashboard',
    icon: LayoutDashboard,
    summary: 'Real-time plant overview across running equipment, PM countdowns, and urgent tasks.',
    whatItShows:
      'Active running machines, preventive counters due within 50 hours, overdue maintenance tasks, discontinued spare parts in use, and the prioritized Attention Required queue.',
  },
  {
    id: 'assets',
    sectionIndex: '02',
    title: 'Assets & Machine Hierarchy',
    icon: Cpu,
    intro: 'Organize your facility from floor sections down to individual spare parts:',
    bullets: [
      {
        label: 'Sections (+ Add Section)',
        desc: 'Define plant zones or bays (e.g., Boiler & Feedwater Bay, Turbine Hall).',
      },
      {
        label: 'Machines & Engines (+ Register Machine)',
        desc: 'Track asset codes, OEM details, live Running/Stopped switches, and cumulative Lifetime Running Hours.',
      },
      {
        label: 'Components (+ Add Component)',
        desc: 'Group sub-assemblies inside each machine (e.g., Mechanical Seal, Bearing Housing, Actuator).',
      },
      {
        label: 'Spare Parts (+ Catalog Part)',
        desc: 'Link OEM part numbers, lifecycle status, minimum stock thresholds, and warehouse bin locations.',
      },
    ],
  },
  {
    id: 'maintenance',
    sectionIndex: '03',
    title: 'Alerts & Maintenance',
    icon: Wrench,
    intro: 'Manage preventive counters, breakdown tickets, and daily inspections:',
    bullets: [
      {
        label: 'Priority Queue',
        desc: 'Triage alerts ordered strictly from OVERDUE (negative hours) to DUE <50H to INFO advisories.',
      },
      {
        label: 'Breakdown Logs (+ Log Breakdown)',
        desc: 'Open fault tickets when an asset trips or fails. Resolving a ticket returns the asset to active service.',
      },
      {
        label: 'Daily Maintenance (+ Daily Inspection)',
        desc: 'Record shift-level lubrication, pressure, temperature, and vibration checks.',
      },
      {
        label: 'Preventive Schedules (+ Add Counter)',
        desc: 'Configure 2,000h / 10,000h / 20,000h / 60,000h service counters that reset cleanly on completion.',
      },
    ],
  },
  {
    id: 'store',
    sectionIndex: '04',
    title: 'Spare Parts & MRO Store',
    icon: Boxes,
    intro: 'Track OEM parts inventory, lifecycle risk, stock issues, and receipts:',
    bullets: [
      {
        label: 'Spare Parts Catalog',
        desc: 'Filter by ACTIVE, PHASE-OUT, or DISCONTINUED status, manufacturer, or OEM part number.',
      },
      {
        label: 'Stock Issues (Issue Stock)',
        desc: 'Issue parts from warehouse bins directly to a technician and work order reference.',
      },
      {
        label: 'Goods Received (Receive Stock / GRN)',
        desc: 'Log vendor deliveries and invoice numbers to replenish bin stock levels automatically.',
      },
      {
        label: 'Low Stock Alerts',
        desc: 'Automatic alerts whenever stock on hand drops to or below minimum reorder thresholds.',
      },
    ],
  },
  {
    id: 'procurement',
    sectionIndex: '05',
    title: 'Procurement & Approvals',
    icon: ClipboardList,
    intro: 'Three-step workflow for restocking critical MRO parts:',
    bullets: [
      {
        label: 'Requisitions (+ New Requisition)',
        desc: 'Create purchase requests (PR) for low-stock or discontinued replacement parts.',
      },
      {
        label: 'Approvals',
        desc: 'Plant Managers can approve or reject pending PRs and generate Purchase Orders (PO).',
      },
      {
        label: 'Purchase History',
        desc: 'Audit trail of approved Purchase Orders, suppliers, and delivery status.',
      },
    ],
  },
  {
    id: 'users',
    sectionIndex: '06',
    title: 'Crew & Roles',
    icon: Users,
    summary:
      'Create departments and assign operational roles (Plant Manager, Maintenance Officer, Technician, Store Keeper), shifts, and workspace permissions.',
  },
  {
    id: 'activity',
    sectionIndex: '07',
    title: 'Activity Log',
    icon: Activity,
    summary:
      'Complete audit trail recording who added, modified, or approved plant records and when.',
  },
  {
    id: 'reports',
    sectionIndex: '08',
    title: 'Reports & Analytics',
    icon: BarChart3,
    summary:
      'Review plant MTTR, average machine availability, downtime hours, MRO store valuation, and procurement spend.',
  },
  {
    id: 'documents',
    sectionIndex: '09',
    title: 'Technical Documents',
    icon: FileText,
    summary:
      'Store OEM manuals, electrical/hydraulic schematics, SOPs, and inspection certificates with version tracking.',
  },
];

export const InstructionsBookScreen: React.FC<InstructionsBookProps> = ({
  onNavigate,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return GUIDE_SECTIONS;
    return GUIDE_SECTIONS.filter((sec) => {
      const matchTitle = sec.title.toLowerCase().includes(q);
      const matchSummary = sec.summary?.toLowerCase().includes(q);
      const matchShows = sec.whatItShows?.toLowerCase().includes(q);
      const matchIntro = sec.intro?.toLowerCase().includes(q);
      const matchBullets = sec.bullets?.some(
        (b) => b.label.toLowerCase().includes(q) || b.desc.toLowerCase().includes(q)
      );
      const matchWorkflow = sec.workflowSteps?.some((w) => w.toLowerCase().includes(q));
      return (
        matchTitle || matchSummary || matchShows || matchIntro || matchBullets || matchWorkflow
      );
    });
  }, [searchQuery]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operations Guide"
        description="Step-by-step reference for Plant Managers, Maintenance Officers, Technicians, and Store Keepers."
        icon={<BookOpen className="w-5 h-5" />}
        actions={
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search guide (e.g. Store, Counter)..."
              className="cmms-input !pl-9 !pr-8 text-xs min-h-[40px]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        }
      />

      {/* Quick Start Order */}
      <div className="cmms-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border-color)] flex items-center gap-2">
          <Lightbulb className="w-4 h-4 text-[var(--accent-color)] shrink-0" />
          <h3 className="text-xs sm:text-sm font-semibold text-[var(--text-heading)]">
            Recommended Plant Setup Sequence
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--border-color)]">
          <div className="p-4 flex items-start gap-3">
            <span className="w-6 h-6 rounded-[4px] bg-[var(--accent-color)] text-[var(--on-accent)] font-mono-tech text-xs font-semibold flex items-center justify-center shrink-0">
              1
            </span>
            <p className="text-xs text-[var(--text-primary)] leading-relaxed">
              Configure departments in <strong className="text-[var(--accent-text)]">Crew &amp; Roles</strong> and create floor zones under{' '}
              <strong className="text-[var(--accent-text)]">Assets &rarr; Sections</strong>.
            </p>
          </div>
          <div className="p-4 flex items-start gap-3">
            <span className="w-6 h-6 rounded-[4px] bg-[var(--accent-color)] text-[var(--on-accent)] font-mono-tech text-xs font-semibold flex items-center justify-center shrink-0">
              2
            </span>
            <p className="text-xs text-[var(--text-primary)] leading-relaxed">
              Register <strong className="text-[var(--accent-text)]">Machines</strong>,{' '}
              <strong className="text-[var(--accent-text)]">Components</strong>, and{' '}
              <strong className="text-[var(--accent-text)]">Spare Parts</strong> with running hours and PM counters.
            </p>
          </div>
          <div className="p-4 flex items-start gap-3">
            <span className="w-6 h-6 rounded-[4px] bg-[var(--accent-color)] text-[var(--on-accent)] font-mono-tech text-xs font-semibold flex items-center justify-center shrink-0">
              3
            </span>
            <p className="text-xs text-[var(--text-primary)] leading-relaxed">
              Manage daily inspections, <strong className="text-[var(--accent-text)]">Alerts</strong>,{' '}
              <strong className="text-[var(--accent-text)]">Spare Parts</strong> stock, and{' '}
              <strong className="text-[var(--accent-text)]">Procurement</strong> workflows.
            </p>
          </div>
        </div>
      </div>

      {/* Auth & Cloud Sync Summary */}
      <div className="cmms-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border-color)] flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-heading)]">
            Authentication &amp; Cloud Sync
          </h3>
          <StatusBadge tone="success">Cloud Sync Ready</StatusBadge>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--border-color)]">
          <div className="p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent-text)]">
              <Mail className="w-4 h-4 shrink-0" />
              <span>Google Sign-In &amp; Facility Switching</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Use the Facility Selector in the top bar or Settings to switch between isolated plant workspaces or change your operational role and shift.
            </p>
          </div>
          <div className="p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ok-text)]">
              <CloudUpload className="w-4 h-4 shrink-0" />
              <span>Real-Time Sync &amp; Manual Refresh</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Every screen displays a Last updated timestamp and Refresh control in the context bar to verify live facility state on demand.
            </p>
          </div>
        </div>
      </div>

      {/* Module Guides */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[var(--text-heading)]">
            Module Reference
          </h3>
          <span className="text-xs font-mono-tech text-[var(--text-muted)] tabular-nums">
            {filteredSections.length} modules
          </span>
        </div>

        {filteredSections.length === 0 ? (
          <div className="cmms-card">
            <EmptyState
              icon={<BookOpen className="w-6 h-6" />}
              title="No matching guide topics"
              description="Try a different keyword or clear the search input."
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredSections.map((sec) => {
              const Icon = sec.icon;
              return (
                <div key={sec.id} className="cmms-card overflow-hidden flex flex-col">
                  <div className="px-5 py-4 border-b border-[var(--border-color)] flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-mono-tech text-[var(--text-muted)] font-semibold">
                          MODULE {sec.sectionIndex}
                        </span>
                        <h4 className="text-sm font-semibold text-[var(--text-heading)] truncate">
                          {sec.title}
                        </h4>
                      </div>
                    </div>

                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate(sec.id)}
                        className="px-3 py-1.5 rounded-[6px] bg-[var(--bg-secondary)] hover:border-[var(--accent-color)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1 transition-colors shrink-0 min-h-[36px] cursor-pointer"
                      >
                        <span>Open</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="p-5 space-y-3 flex-1">
                    {sec.summary && (
                      <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                        <span className="font-semibold text-[var(--accent-text)]">Purpose: </span>
                        {sec.summary}
                      </p>
                    )}

                    {sec.whatItShows && (
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed pt-2 border-t border-[var(--border-color)]">
                        <span className="font-semibold text-[var(--text-primary)]">Displays: </span>
                        {sec.whatItShows}
                      </p>
                    )}

                    {sec.intro && (
                      <p className="text-xs font-semibold text-[var(--text-secondary)]">
                        {sec.intro}
                      </p>
                    )}

                    {sec.bullets && (
                      <div className="divide-y divide-[var(--border-color)] border-t border-[var(--border-color)]">
                        {sec.bullets.map((b, idx) => (
                          <div key={idx} className="py-2.5 text-xs space-y-1">
                            <div className="font-mono-tech font-semibold text-[var(--accent-text)] flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-color)] shrink-0" />
                              <span>{b.label}</span>
                            </div>
                            <p className="text-[var(--text-secondary)] leading-relaxed pl-5">
                              {b.desc}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
