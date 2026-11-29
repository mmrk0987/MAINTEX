import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { CompanyDirectoryItem, NavSectionId, UpdateRequestItem } from '../types.ts';
import {
  BreadcrumbBar,
  EmptyState,
  FormStepHeader,
  ModalShell,
  PageHeader,
  StatusBadge,
} from './ui/CmmsPrimitives.tsx';

function normalizeAlphaNum(str: string): string {
  return (str || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

export function findSimilarCompanies(
  typedName: string,
  typedCode: string,
  knownCompanies: { companyCode: string; companyName: string }[]
): { companyCode: string; companyName: string; exactMatch: boolean }[] {
  const cleanTypedCode = normalizeAlphaNum(typedCode || typedName);
  const cleanTypedName = normalizeAlphaNum(typedName);
  if (cleanTypedCode.length < 3) return [];

  const matches: { companyCode: string; companyName: string; exactMatch: boolean }[] = [];
  const seen = new Set<string>();

  for (const item of knownCompanies) {
    if (seen.has(item.companyCode)) continue;
    const itemCodeClean = normalizeAlphaNum(item.companyCode);
    const itemNameClean = normalizeAlphaNum(item.companyName);

    if (item.companyCode.toUpperCase() === typedCode.trim().toUpperCase()) {
      matches.push({ ...item, exactMatch: true });
      seen.add(item.companyCode);
      continue;
    }

    const codeDist = editDistance(cleanTypedCode, itemCodeClean);
    const nameDist =
      cleanTypedName.length >= 3 && itemNameClean.length >= 3
        ? editDistance(cleanTypedName, itemNameClean)
        : 99;

    const isSubstring =
      (cleanTypedCode.length >= 4 &&
        (itemCodeClean.includes(cleanTypedCode) || cleanTypedCode.includes(itemCodeClean))) ||
      (cleanTypedName.length >= 4 &&
        (itemNameClean.includes(cleanTypedName) || cleanTypedName.includes(itemNameClean)));

    if (codeDist <= 2 || nameDist <= 2 || isSubstring) {
      matches.push({ ...item, exactMatch: false });
      seen.add(item.companyCode);
    }
  }

  return matches;
}

export function downloadCompanyCardPng(params: {
  companyName: string;
  companyCode: string;
  adminEmail: string;
  role: string;
  shift: string;
}) {
  const canvas = document.createElement('canvas');
  canvas.width = 920;
  canvas.height = 520;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Exported PNG Card visual credential
  ctx.fillStyle = '#0D1014';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#0070F3';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, canvas.width - 36, canvas.height - 36);

  ctx.fillStyle = '#151A21';
  ctx.fillRect(20, 20, canvas.width - 40, 88);

  ctx.fillStyle = '#38BDF8';
  ctx.font = 'bold 24px monospace';
  ctx.fillText('MAINTEX OFFICIAL COMPANY ACCESS CARD (SCREENSHOT PASS)', 48, 60);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '15px sans-serif';
  ctx.fillText(
    'Share this exact Company Code with your factory staff to prevent spelling mistakes during login',
    48,
    90
  );

  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('COMPANY / FACTORY NAME (কোম্পানির নাম):', 48, 155);

  ctx.fillStyle = '#F1F5F9';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(params.companyName, 48, 195);

  ctx.fillStyle = '#151A21';
  ctx.fillRect(48, 225, canvas.width - 96, 110);
  ctx.strokeStyle = '#10B981';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 225, canvas.width - 96, 110);

  ctx.fillStyle = '#10B981';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('EXACT COMPANY ACCESS CODE (লগইন করার সময় হুবহু এই কোডটি লিখুন):', 68, 258);

  ctx.fillStyle = '#38BDF8';
  ctx.font = 'bold 42px monospace';
  ctx.fillText(params.companyCode, 68, 312);

  ctx.fillStyle = '#F1F5F9';
  ctx.font = '17px monospace';
  ctx.fillText(`Plant Admin / User : ${params.adminEmail}`, 48, 385);
  ctx.fillText(`Assigned Role      : ${params.role}  |  Shift: ${params.shift}`, 48, 418);

  ctx.fillStyle = '#F59E0B';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText(
    'WARNING: বানান ভুল এড়াতে একই কোম্পানির সকল ইউজার লগইন করার সময় উপরের Company Code হুবহু ব্যবহার করুন।',
    48,
    468
  );

  const link = document.createElement('a');
  link.download = `Company-Profile-${params.companyCode}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

interface CompanyScreenshotModalProps {
  isOpen: boolean;
  companyName: string;
  companyCode: string;
  adminEmail: string;
  role: string;
  shift: string;
  onConfirmScreenshotTaken: () => void;
  onClose: () => void;
}

export const CompanyScreenshotModal: React.FC<CompanyScreenshotModalProps> = ({
  isOpen,
  companyName,
  companyCode,
  adminEmail,
  role,
  shift,
  onConfirmScreenshotTaken,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const shareText = `🏭 MAINTEX Official Company Login Details\n• Company Name: ${companyName}\n• Company Access Code: ${companyCode}\n• Plant Admin: ${adminEmail}\n\n⚠️ গুরুত্বপূর্ণ: লগইন করার সময় বানান ভুল এড়াতে হুবহু "${companyCode}" কোডটি কপি-পেস্ট বা টাইপ করুন, যাতে ভুলবশত নতুন কোম্পানি তৈরি না হয়।`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="প্লান্ট এডমিনের জরুরি নোটিশ: কার্ডটির স্ক্রিনশট নিন"
      subtitle="Official Company Profile & Exact Access Code Pass"
      maxWidthClass="max-w-xl"
      footer={
        <div className="w-full flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-xs font-semibold text-[var(--accent-text)] min-h-[42px] transition-colors cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 shrink-0" />
              <span>{copied ? 'কপি হয়েছে (Copied!)' : 'Copy Access Code'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                downloadCompanyCardPng({
                  companyName,
                  companyCode,
                  adminEmail,
                  role,
                  shift,
                })
              }
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] min-h-[42px] transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>Download PNG Card</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onConfirmScreenshotTaken}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold min-h-[42px] transition-colors cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>আমি স্ক্রিনশট নিয়েছি (Screenshot Taken)</span>
          </button>
        </div>
      }
    >
      <div className="p-3.5 rounded-xl cmms-badge-warning text-xs space-y-1.5 leading-relaxed">
        <div className="font-bold flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>কেন স্ক্রিনশট নেওয়া আবশ্যক? (Prevent Duplicate Spelling Mistakes)</span>
        </div>
        <p>
          আপনার কোম্পানির অন্যান্য ইঞ্জিনিয়ার, সুপারভাইজার বা স্টোর কিপার যখন তাদের মোবাইল/কম্পিউটার থেকে লগইন করবেন, তখন তারা যদি কোম্পানির কোড বা নামের বানান ভুল (Spelling Mistake) করেন, তবে ভুলবশত একই নামের আরেকটি নতুন ফাঁকা কোম্পানি তৈরি হয়ে যাবে।
        </p>
        <p className="font-semibold text-[var(--accent-text)]">
          তাই এখনই নিচের বক্সটির একটি স্ক্রিনশট (Screenshot) তুলে রাখুন অথবা ইমেজ ডাউনলোড করে আপনার টিমের সবাইকে পাঠিয়ে দিন।
        </p>
      </div>

      {/* Screenshot-Ready Official Pass Card */}
      <div className="bg-[var(--bg-primary)] border-2 border-emerald-500/70 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] pb-3">
          <StatusBadge tone="success" icon={<Camera className="w-3.5 h-3.5" />}>
            OFFICIAL WORKSPACE CREDENTIAL
          </StatusBadge>
          <span className="text-xs font-mono-tech text-[var(--text-muted)] tabular-nums">
            {new Date().toLocaleDateString()}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="min-w-0">
            <div className="text-[11px] font-mono-tech uppercase text-[var(--text-muted)]">
              Company / Factory Name (কোম্পানির নাম)
            </div>
            <div className="text-base sm:text-lg font-bold text-[var(--text-heading)] mt-1 break-words">
              {companyName}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] font-mono-tech uppercase text-emerald-600 dark:text-emerald-400 font-semibold">
              Exact Company Access Code
            </div>
            <div className="text-lg sm:text-xl font-mono-tech font-bold text-[var(--accent-text)] mt-1 tracking-wider select-all bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg px-3 py-1.5 inline-block break-all">
              {companyCode}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[var(--border-color)] text-xs">
          <div className="min-w-0">
            <span className="text-[var(--text-muted)]">Plant Admin / User: </span>
            <span className="font-mono-tech text-[var(--text-primary)] font-semibold break-all">
              {adminEmail}
            </span>
          </div>
          <div className="min-w-0">
            <span className="text-[var(--text-muted)]">Role &amp; Shift: </span>
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">{role}</span>
            <span className="text-[var(--text-muted)]"> &middot; {shift}</span>
          </div>
        </div>
      </div>
    </ModalShell>
  );
};

interface SuperAdminCompaniesScreenProps {
  companies: CompanyDirectoryItem[];
  activeCompanyCode: string;
  superAdminEmail: string;
  isWebsiteSuperAdmin: boolean;
  onSelectCompanyProfile: (companyCode: string, companyName: string) => Promise<void>;
  onDeleteCompanyProfile: (companyCode: string, companyName: string) => Promise<void>;
  onOpenCreateCompanyModal: () => void;
  onOpenScreenshotCard: (companyCode: string, companyName: string) => void;
  onRestoreUserCompanies?: () => void;
  onNavigate?: (section: NavSectionId) => void;
}

export const SuperAdminCompaniesScreen: React.FC<SuperAdminCompaniesScreenProps> = ({
  companies,
  activeCompanyCode,
  superAdminEmail,
  isWebsiteSuperAdmin,
  onSelectCompanyProfile,
  onDeleteCompanyProfile,
  onOpenCreateCompanyModal,
  onOpenScreenshotCard,
  onRestoreUserCompanies,
  onNavigate,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [confirmDeleteCode, setConfirmDeleteCode] = useState<string | null>(null);
  const [deletingCode, setDeletingCode] = useState<string | null>(null);

  if (!isWebsiteSuperAdmin) {
    return (
      <div className="cmms-card p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-xl cmms-badge-critical flex items-center justify-center mx-auto">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-heading)]">
          শুধুমাত্র ওয়েবসাইট সুপার এডমিনের জন্য সংরক্ষিত (Super Admin Only)
        </h3>
        <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
          এই পেজটি শুধুমাত্র ওয়েবসাইটের প্রধান এডমিন ({superAdminEmail}) দেখতে পারবেন। অন্য কোনো কোম্পানির ইউজার বা প্লান্ট এডমিন এটি দেখতে পাবেন না।
        </p>
      </div>
    );
  }

  const filteredCompanies = companies.filter(
    (c) =>
      c.companyName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.companyCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.plantAdmins.some((email) => email.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  // Detect any potential duplicate-spelled companies across the directory
  const duplicatePairs: { a: CompanyDirectoryItem; b: CompanyDirectoryItem }[] = [];
  for (let i = 0; i < companies.length; i++) {
    for (let j = i + 1; j < companies.length; j++) {
      const a = companies[i];
      const b = companies[j];
      const dist = editDistance(
        normalizeAlphaNum(a.companyCode),
        normalizeAlphaNum(b.companyCode)
      );
      if (dist > 0 && dist <= 2) {
        duplicatePairs.push({ a, b });
      }
    }
  }

  const totalUsers = companies.reduce((sum, c) => sum + c.userCount, 0);
  const totalMachines = companies.reduce((sum, c) => sum + c.machineCount, 0);
  const totalOpenBreakdowns = companies.reduce((sum, c) => sum + c.openBreakdowns, 0);

  return (
    <div className="space-y-5">
      <BreadcrumbBar
        companyLabel={activeCompanyCode || 'Platform Root'}
        onHome={onNavigate ? () => onNavigate('dashboard') : undefined}
        segments={[{ id: 'companies', label: 'Company Directory' }]}
      />

      <PageHeader
        title="Multi-Tenant Company Directory"
        description={`Root Admin (${superAdminEmail}) — Inspect isolated factory profiles, detect spelling duplicates, or open any workspace.`}
        icon={<ShieldCheck className="w-5 h-5" />}
        actions={
          <>
            {onRestoreUserCompanies && (
              <button
                type="button"
                onClick={onRestoreUserCompanies}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-xs font-semibold text-emerald-600 dark:text-emerald-400 min-h-[40px] cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Restore Companies</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenCreateCompanyModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Company Profile</span>
            </button>
          </>
        }
      />

      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="cmms-card p-4">
          <div className="text-xs text-[var(--text-secondary)]">Total Companies</div>
          <div className="text-2xl font-mono-tech font-bold text-[var(--accent-text)] mt-1 tabular-nums">
            {companies.length}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">Isolated Profiles</div>
        </div>
        <div className="cmms-card p-4">
          <div className="text-xs text-[var(--text-secondary)]">Total Users</div>
          <div className="text-2xl font-mono-tech font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            {totalUsers}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">Admins, Engineers &amp; Staff</div>
        </div>
        <div className="cmms-card p-4">
          <div className="text-xs text-[var(--text-secondary)]">Total Machines</div>
          <div className="text-2xl font-mono-tech font-bold text-[var(--text-heading)] mt-1 tabular-nums">
            {totalMachines}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">Registered Assets</div>
        </div>
        <div className="cmms-card p-4">
          <div className="text-xs text-[var(--text-secondary)]">Open Breakdowns</div>
          <div className="text-2xl font-mono-tech font-bold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {totalOpenBreakdowns}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">Active Faults</div>
        </div>
      </div>

      {/* Spelling Mistake Alert */}
      {duplicatePairs.length > 0 && (
        <div className="p-4 rounded-xl cmms-badge-warning text-xs space-y-2">
          <div className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              বানান সতর্কতা (Similar Company Codes Detected): নিচের কোম্পানিগুলোর কোড কাছাকাছি—ডুপ্লিকেট প্রোফাইল কিনা যাচাই করুন:
            </span>
          </div>
          <div className="space-y-1 font-mono-tech">
            {duplicatePairs.map((pair, idx) => (
              <div key={idx}>
                &bull; [{pair.a.companyName} ({pair.a.companyCode})] &amp; [{pair.b.companyName} (
                {pair.b.companyCode})]
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search & Separate Company Profile Cards */}
      <div className="cmms-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[var(--text-heading)]">
              Individual Company Profiles ({filteredCompanies.length})
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Select a company profile to inspect or enter its isolated CMMS workspace.
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-3" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search name, code, or admin email..."
              className="w-full cmms-input pl-9 pr-9 py-2 text-xs min-h-[40px]"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-2.5 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {filteredCompanies.length === 0 ? (
          <EmptyState
            icon={<Building2 className="w-6 h-6" />}
            title="No matching company profiles"
            description="Adjust your search filter or create a new isolated company workspace."
            actionLabel="New Company Profile"
            onAction={onOpenCreateCompanyModal}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredCompanies.map((comp) => {
              const isActive = comp.companyCode === activeCompanyCode;
              return (
                <div
                  key={comp.companyCode}
                  className={`rounded-xl border p-4 flex flex-col justify-between space-y-4 transition-colors ${
                    isActive
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-color)]'
                      : 'bg-[var(--bg-primary)] border-[var(--border-color)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Building2 className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                          <h4 className="text-sm font-bold text-[var(--text-heading)] truncate">
                            {comp.companyName}
                          </h4>
                        </div>
                        <div className="text-xs font-mono-tech text-[var(--accent-text)] font-semibold mt-1">
                          {comp.companyCode}
                        </div>
                      </div>
                      {isActive && (
                        <StatusBadge tone="success" icon={<CheckCircle2 className="w-3 h-3" />}>
                          ACTIVE
                        </StatusBadge>
                      )}
                    </div>

                    <div className="text-xs pt-2 border-t border-[var(--border-color)] space-y-0.5">
                      <div className="text-[11px] text-[var(--text-secondary)]">Plant Admin(s)</div>
                      <div className="font-mono-tech text-[var(--text-primary)] truncate">
                        {comp.plantAdmins.length > 0
                          ? comp.plantAdmins.join(', ')
                          : 'Assigned on First Login'}
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-2 text-center pt-2 border-t border-[var(--border-color)] font-mono-tech tabular-nums">
                      <div>
                        <div className="text-[10px] text-[var(--text-muted)]">Users</div>
                        <div className="text-xs font-bold text-[var(--text-primary)]">
                          {comp.userCount}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--text-muted)]">Depts</div>
                        <div className="text-xs font-bold text-[var(--text-primary)]">
                          {comp.departmentCount}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--text-muted)]">Machines</div>
                        <div className="text-xs font-bold text-[var(--accent-text)]">
                          {comp.machineCount}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--text-muted)]">Spares</div>
                        <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                          {comp.sparePartCount}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[var(--border-color)] space-y-2.5">
                    {confirmDeleteCode === comp.companyCode ? (
                      <div className="p-3 rounded-lg cmms-badge-critical space-y-2">
                        <div className="text-[11px] font-semibold">
                          Permanently delete {comp.companyName} ({comp.companyCode}) and all its data?
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCode(null)}
                            disabled={deletingCode === comp.companyCode}
                            className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] min-h-[36px] cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={deletingCode === comp.companyCode}
                            onClick={async () => {
                              setDeletingCode(comp.companyCode);
                              try {
                                await onDeleteCompanyProfile(comp.companyCode, comp.companyName);
                              } finally {
                                setDeletingCode(null);
                                setConfirmDeleteCode(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1 min-h-[36px] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>
                              {deletingCode === comp.companyCode ? 'Deleting...' : 'Confirm Delete'}
                            </span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenScreenshotCard(comp.companyCode, comp.companyName)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-secondary)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] min-h-[38px] cursor-pointer"
                            title="View Screenshot Card & Code"
                          >
                            <Camera className="w-3.5 h-3.5 text-amber-500" />
                            <span>ID Card</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCode(comp.companyCode)}
                            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg cmms-badge-critical text-xs font-semibold min-h-[38px] cursor-pointer"
                            title="Delete Company Profile"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => onSelectCompanyProfile(comp.companyCode, comp.companyName)}
                          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold min-h-[38px] transition-colors cursor-pointer ${
                            isActive
                              ? 'cmms-badge-success'
                              : 'bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white'
                          }`}
                        >
                          <span>{isActive ? 'Active Profile' : 'Enter Workspace'}</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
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

export const REQUEST_TYPES = [
  'New Feature Request (নতুন ফিচার সংযোজন)',
  'Bug / Problem Report (ওয়েবসাইট বা WebApp-এর অসুবিধা/সমস্যা)',
  'UI / Design Improvement (ডিজাইন ও ব্যবহার সহজীকরণ)',
  'Report / Print Format Request (রিপোর্ট বা প্রিন্ট ফরম্যাট পরিবর্তন)',
  'Performance / Sync Issue (ডাটা সিঙ্ক বা গতির সমস্যা)',
  'Other Update Request (অন্যান্য আপডেট অনুরোধ)',
] as const;

export const TARGET_MODULES = [
  'Whole Webapp (সম্পূর্ণ ওয়েবসাইট / WebApp)',
  'Dashboard',
  'Asset Management (Section / Machine / Spare Part)',
  'Maintenance (Breakdown / Daily / PM)',
  'Store & Inventory',
  'Procurement & PO',
  'Users, Roles & Multi-Company Profile',
  'Reports & Analytics',
  'Documents & Instructions Book',
] as const;

export const REQUEST_PRIORITIES = [
  'Normal (সাধারণ)',
  'High (গুরুত্বপূর্ণ)',
  'Urgent / Blocker (জরুরি সমাধান প্রয়োজন)',
] as const;

export const REQUEST_STATUSES = [
  'Pending Review',
  'Under Development',
  'Completed / Live',
  'Planned',
] as const;

interface UpdateRequestsScreenProps {
  requests: UpdateRequestItem[];
  currentCompanyCode: string;
  currentCompanyName: string;
  currentUserEmail: string;
  currentUserName: string;
  currentUserRole: string;
  isWebsiteSuperAdmin: boolean;
  onNavigate?: (section: NavSectionId) => void;
  onSubmitUpdateRequest: (payload: {
    requestCode: string;
    companyName: string;
    senderName: string;
    senderRole: string;
    requestType: string;
    targetModule: string;
    priority: string;
    title: string;
    description: string;
  }) => Promise<void>;
  onRespondToUpdateRequest: (
    id: number,
    status: string,
    superAdminReply: string
  ) => Promise<void>;
}

export const UpdateRequestsScreen: React.FC<UpdateRequestsScreenProps> = ({
  requests,
  currentCompanyCode,
  currentCompanyName,
  currentUserEmail,
  currentUserName,
  currentUserRole,
  onNavigate,
  onSubmitUpdateRequest,
}) => {
  const [step, setStep] = useState(0);
  const [requestType, setRequestType] = useState<string>(REQUEST_TYPES[0]);
  const [targetModule, setTargetModule] = useState<string>(TARGET_MODULES[0]);
  const [priority, setPriority] = useState<string>(REQUEST_PRIORITIES[0]);
  const [senderName, setSenderName] = useState<string>(
    currentUserName || currentUserEmail.split('@')[0]
  );
  const [title, setTitle] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedSuccess, setSubmittedSuccess] = useState<string | null>(null);

  const companyRequests = useMemo(() => {
    return (requests || []).filter(
      (r) => !currentCompanyCode || r.companyCode === currentCompanyCode
    );
  }, [requests, currentCompanyCode]);

  const handleNextStep = () => {
    if (!senderName.trim()) {
      setFormError('অনুগ্রহ করে আপনার নাম লিখুন (Your name is required).');
      return;
    }
    setFormError(null);
    setStep(1);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      setFormError('অনুগ্রহ করে বিষয় এবং বিস্তারিত বর্ণনা উভয়ই লিখুন (Title and description required).');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    setSubmittedSuccess(null);
    try {
      const reqCode = `UPD-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
      await onSubmitUpdateRequest({
        requestCode: reqCode,
        companyName: currentCompanyName,
        senderName: senderName.trim() || currentUserEmail.split('@')[0],
        senderRole: currentUserRole,
        requestType,
        targetModule,
        priority,
        title: title.trim(),
        description: description.trim(),
      });
      setTitle('');
      setDescription('');
      setStep(0);
      setSubmittedSuccess(
        `আপনার আপডেট রিকোয়েস্ট (${reqCode}) সফলভাবে পাঠানো হয়েছে। ধন্যবাদ!`
      );
    } catch (err: any) {
      setFormError(err?.message || 'Failed to submit update request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <BreadcrumbBar
        companyLabel={currentCompanyName || currentCompanyCode}
        onHome={onNavigate ? () => onNavigate('dashboard') : undefined}
        segments={[{ id: 'update-requests', label: 'Request For An Update' }]}
      />

      <PageHeader
        title="Request For An Update"
        description="আপনার ফ্যাক্টরির জন্য নতুন ফিচার, রিপোর্ট ফরম্যাট বা কোনো সমস্যার সমাধান সরাসরি পাঠান।"
        icon={<MessageSquarePlus className="w-5 h-5" />}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Step-by-Step Request Form */}
        <div className="lg:col-span-7 cmms-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] pb-3">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-heading)]">
                New Update / Feature Request
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Workspace: {currentCompanyName} ({currentCompanyCode}) &middot; {currentUserRole}
              </p>
            </div>
          </div>

          <FormStepHeader
            steps={['Category & Target', 'Title & Description']}
            currentStep={step}
            onStepClick={(idx) => {
              setFormError(null);
              setStep(idx);
            }}
          />

          {submittedSuccess && (
            <div className="p-3.5 rounded-xl cmms-badge-success text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submittedSuccess}</span>
            </div>
          )}

          {formError && (
            <div className="p-3 rounded-xl cmms-badge-critical text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            {step === 0 ? (
              <>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    আপনার নাম (Your Name / Designation) *
                  </label>
                  <input
                    type="text"
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    placeholder="আপনার নাম লিখুন"
                    className="w-full cmms-input px-3.5 py-2.5 text-xs min-h-[42px]"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    রিকোয়েস্টের ধরন (Request Category) *
                  </label>
                  <select
                    value={requestType}
                    onChange={(e) => setRequestType(e.target.value)}
                    className="w-full cmms-input px-3.5 py-2.5 text-xs min-h-[42px]"
                  >
                    {REQUEST_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                      Target Module
                    </label>
                    <select
                      value={targetModule}
                      onChange={(e) => setTargetModule(e.target.value)}
                      className="w-full cmms-input px-3.5 py-2.5 text-xs min-h-[42px]"
                    >
                      {TARGET_MODULES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                      Priority
                    </label>
                    <select
                      value={priority}
                      onChange={(e) => setPriority(e.target.value)}
                      className="w-full cmms-input px-3.5 py-2.5 text-xs min-h-[42px]"
                    >
                      {REQUEST_PRIORITIES.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="px-5 py-2.5 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold min-h-[42px] cursor-pointer"
                  >
                    Next: Write Details &rarr;
                  </button>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    বিষয় / শিরোনাম (Subject / Feature or Issue Title) *
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="যেমন: মেশিন ব্রেকডাউন রিপোর্টে PDF এক্সপোর্ট অপশন যুক্ত করা প্রয়োজন"
                    className="w-full cmms-input px-3.5 py-2.5 text-xs min-h-[42px]"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[var(--text-secondary)] mb-1.5">
                    বিস্তারিত বর্ণনা (Detailed Description) *
                  </label>
                  <textarea
                    rows={5}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="কী ধরনের অসুবিধা হচ্ছে অথবা নতুন কী ফিচার কীভাবে কাজ করলে আপনার ফ্যাক্টরির জন্য সুবিধা হবে—তা এখানে বিস্তারিতভাবে লিখুন..."
                    className="w-full cmms-input px-3.5 py-2.5 text-xs leading-relaxed"
                  />
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setStep(0)}
                    className="px-4 py-2.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] min-h-[42px] cursor-pointer"
                  >
                    &larr; Back
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2.5 rounded-lg bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2 min-h-[42px] cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>{submitting ? 'পাঠানো হচ্ছে...' : 'Send Request For An Update'}</span>
                  </button>
                </div>
              </>
            )}
          </form>
        </div>

        {/* Submitted Requests History */}
        <div className="lg:col-span-5 cmms-card overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[var(--border-color)] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-heading)]">
                Submitted Requests ({companyRequests.length})
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Track status &amp; admin responses for {currentCompanyCode}
              </p>
            </div>
          </div>

          {companyRequests.length === 0 ? (
            <EmptyState
              icon={<Clock className="w-6 h-6" />}
              title="No update requests sent yet"
              description="Submit a feature idea or issue report using the form to track progress here."
            />
          ) : (
            <div className="divide-y divide-[var(--border-color)] max-h-[540px] overflow-y-auto">
              {companyRequests.map((req) => {
                const tone =
                  req.status === 'Completed / Live' || req.status === 'Approved'
                    ? 'success'
                    : req.status === 'Rejected'
                    ? 'critical'
                    : req.status === 'In Progress' || req.status === 'Under Development'
                    ? 'info'
                    : 'warning';
                return (
                  <div key={req.id || req.requestCode} className="p-4 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono-tech text-[11px] font-bold text-[var(--accent-text)]">
                        {req.requestCode}
                      </span>
                      <StatusBadge tone={tone}>{req.status}</StatusBadge>
                    </div>
                    <div className="font-bold text-[var(--text-heading)]">{req.title}</div>
                    <p className="text-[var(--text-secondary)] leading-relaxed">{req.description}</p>
                    <div className="text-[11px] font-mono-tech text-[var(--text-muted)]">
                      {req.targetModule} &middot; {new Date(req.createdAt).toLocaleDateString()}
                    </div>
                    {req.superAdminReply && (
                      <div className="p-2.5 rounded-lg cmms-badge-success text-[11px]">
                        <strong>Admin Reply:</strong> {req.superAdminReply}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
