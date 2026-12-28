import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Home,
  Plus,
  X,
} from 'lucide-react';

export interface BreadcrumbSegment {
  id: string;
  label: string;
  onClick?: () => void;
}

interface BreadcrumbBarProps {
  companyLabel?: string;
  segments: BreadcrumbSegment[];
  onHome?: () => void;
  onBack?: () => void;
  rightSlot?: React.ReactNode;
  flat?: boolean;
}

export const BreadcrumbBar: React.FC<BreadcrumbBarProps> = ({
  companyLabel,
  segments,
  onHome,
  onBack,
  rightSlot,
  flat = false,
}) => {
  return (
    <div
      className={
        flat
          ? 'flex flex-wrap items-center justify-between gap-2 min-h-[40px]'
          : 'flex flex-wrap items-center justify-between gap-2 py-2 px-3 sm:px-4 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-color)]'
      }
    >
      <nav aria-label="Breadcrumb" className="flex items-center gap-1 min-w-0 overflow-x-auto no-scrollbar">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border border-[var(--border-color)] bg-[var(--bg-surface)] hover:bg-[var(--bg-secondary)] hover:border-[var(--accent-color)] text-[var(--text-primary)] hover:text-[var(--accent-text)] text-xs font-semibold shrink-0 min-h-[34px] transition-colors cursor-pointer mr-1.5"
            title="Go back"
            aria-label="Go back"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" strokeWidth={2.25} />
            <span>Back</span>
          </button>
        )}

        <button
          type="button"
          onClick={onHome}
          disabled={!onHome}
          title={companyLabel || 'Facility'}
          className={`inline-flex items-center gap-1.5 px-1.5 py-1 rounded-[4px] text-xs font-semibold shrink-0 min-h-[32px] transition-colors ${
            onHome
              ? 'text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-secondary)] cursor-pointer'
              : 'text-[var(--text-primary)] cursor-default'
          }`}
        >
          <Home className="w-3.5 h-3.5 text-[var(--accent-color)] shrink-0" />
          <span className="truncate max-w-[160px] sm:max-w-[220px]">
            {companyLabel || 'Home'}
          </span>
        </button>

        {segments.map((seg, idx) => {
          const isLast = idx === segments.length - 1;
          return (
            <React.Fragment key={seg.id}>
              <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 opacity-70" />
              {seg.onClick ? (
                <button
                  type="button"
                  onClick={seg.onClick}
                  title={seg.label}
                  className={`px-1.5 py-1 rounded-[4px] text-xs truncate max-w-[180px] sm:max-w-[260px] min-h-[32px] transition-colors cursor-pointer shrink-0 ${
                    isLast
                      ? 'font-semibold text-[var(--text-primary)]'
                      : 'font-medium text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-secondary)]'
                  }`}
                >
                  {seg.label}
                </button>
              ) : (
                <span
                  title={seg.label}
                  className={`px-1.5 py-1 rounded-[4px] text-xs truncate max-w-[180px] sm:max-w-[260px] shrink-0 ${
                    isLast
                      ? 'font-semibold text-[var(--text-primary)]'
                      : 'font-medium text-[var(--text-secondary)]'
                  }`}
                >
                  {seg.label}
                </span>
              )}
            </React.Fragment>
          );
        })}
      </nav>

      {rightSlot && <div className="flex items-center gap-2.5 shrink-0">{rightSlot}</div>}
    </div>
  );
};

interface PageHeaderProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  icon,
  actions,
}) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
      <div className="flex items-start gap-3 min-w-0">
        {icon && (
          <div className="w-10 h-10 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0 mt-0.5">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-semibold text-[var(--text-heading)] tracking-tight truncate">
            {title}
          </h2>
          {description && (
            <p className="text-[13px] text-[var(--text-muted)] mt-0.5 leading-relaxed">
              {description}
            </p>
          )}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
};

export type BadgeTone = 'critical' | 'warning' | 'success' | 'info' | 'neutral';

export const StatusBadge: React.FC<{
  tone?: BadgeTone;
  children: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}> = ({ tone = 'neutral', children, icon, className = '' }) => {
  const toneClass =
    tone === 'critical'
      ? 'cmms-badge-critical'
      : tone === 'warning'
      ? 'cmms-badge-warning'
      : tone === 'success'
      ? 'cmms-badge-success'
      : tone === 'info'
      ? 'cmms-badge-info'
      : 'cmms-badge-neutral';

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-xs font-medium whitespace-nowrap ${toneClass} ${className}`}
    >
      {icon}
      <span>{children}</span>
    </span>
  );
};

interface FolderCardProps {
  title: string;
  titleSize?: 'default' | 'large';
  code?: string;
  subtitle?: string;
  metaItems?: string[];
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  icon?: React.ReactNode;
  isOpen?: boolean;
  onClick: () => void;
}

export const FolderCard: React.FC<FolderCardProps> = ({
  title,
  titleSize = 'default',
  code,
  subtitle,
  metaItems = [],
  badge,
  actions,
  icon,
  isOpen,
  onClick,
}) => {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className="w-full text-left cmms-card p-4 hover:border-[var(--accent-color)] hover:bg-[var(--bg-secondary)]/40 transition-all group cursor-pointer flex flex-col justify-between gap-2.5 min-h-[104px] focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]"
    >
      <div className="flex items-start justify-between gap-3 w-full">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0 mt-0.5">
            {icon || (isOpen ? <FolderOpen className="w-4 h-4" /> : <Folder className="w-4 h-4" />)}
          </div>
          <div className="min-w-0 flex-1">
            {code && (
              <div className="text-xs font-mono-tech font-medium text-[var(--text-muted)] truncate">
                {code}
              </div>
            )}
            <div
              className={`${
                titleSize === 'large'
                  ? 'text-lg sm:text-[19px] leading-snug'
                  : 'text-[15px] sm:text-base leading-snug'
              } font-semibold text-[var(--text-heading)] group-hover:text-[var(--accent-text)] transition-colors line-clamp-2 break-words`}
            >
              {title}
            </div>
            {subtitle && (
              <div className="text-xs text-[var(--text-muted)] mt-0.5 line-clamp-2 break-words">
                {subtitle}
              </div>
            )}
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent-text)] group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
      </div>

      {(badge || actions) && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 w-full"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="flex flex-wrap items-center gap-1.5">{badge}</div>
          {actions && <div className="flex items-center gap-1 ml-auto">{actions}</div>}
        </div>
      )}

      {metaItems.length > 0 && (
        <div className="pt-2 border-t border-[var(--border-color)] flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono-tech text-[var(--text-muted)] tabular-nums w-full">
          {metaItems.map((item, i) => (
            <React.Fragment key={i}>
              {i > 0 && <span className="opacity-50">&middot;</span>}
              <span>{item}</span>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
};

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}) => {
  return (
    <div className="py-12 px-6 text-center flex flex-col items-center justify-center gap-3">
      <div className="w-12 h-12 rounded-[6px] bg-[var(--bg-secondary)] border border-[var(--border-color)] flex items-center justify-center text-[var(--text-muted)]">
        {icon || <FolderOpen className="w-6 h-6" />}
      </div>
      <div className="space-y-1 max-w-md">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{description}</p>
      </div>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-1 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[6px] bg-[var(--accent-color)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold min-h-[42px] transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{actionLabel}</span>
        </button>
      )}
    </div>
  );
};

interface ModalShellProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-lg',
  children,
  footer,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#111317]/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-t-[6px] sm:rounded-[6px] ${maxWidthClass} w-full flex flex-col max-h-[92vh] sm:max-h-[90vh] overflow-hidden`}
      >
        <div className="px-5 py-4 border-b border-[var(--border-color)] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-[var(--text-heading)] truncate">{title}</h3>
            {subtitle && (
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-2 rounded-[6px] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors shrink-0 min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4 overscroll-contain">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 border-t border-[var(--border-color)] bg-[var(--bg-surface)] shrink-0 flex flex-wrap items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

interface FormStepHeaderProps {
  steps: string[];
  currentStep: number;
  onStepClick?: (idx: number) => void;
}

export const FormStepHeader: React.FC<FormStepHeaderProps> = ({
  steps,
  currentStep,
  onStepClick,
}) => {
  return (
    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
      {steps.map((label, idx) => {
        const active = idx === currentStep;
        const completed = idx < currentStep;
        return (
          <React.Fragment key={label}>
            <button
              type="button"
              onClick={() => onStepClick && onStepClick(idx)}
              disabled={!onStepClick}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-[6px] text-xs font-semibold whitespace-nowrap transition-colors min-h-[34px] ${
                active
                  ? 'bg-[var(--accent-color)] text-[var(--on-accent)]'
                  : completed
                  ? 'cmms-badge-success'
                  : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]'
              } ${onStepClick ? 'cursor-pointer' : 'cursor-default'}`}
            >
              <span className="font-mono-tech text-xs font-medium">{idx + 1}.</span>
              <span>{label}</span>
            </button>
            {idx < steps.length - 1 && (
              <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};

export const CollapsibleFormSection: React.FC<{
  title: string;
  subtitle?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, subtitle, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border border-[var(--border-color)] rounded-[6px] overflow-hidden bg-[var(--bg-primary)]">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-secondary)] transition-colors cursor-pointer min-h-[44px]"
      >
        <div>
          <div className="text-xs font-semibold text-[var(--text-primary)]">{title}</div>
          {subtitle && <div className="text-xs text-[var(--text-secondary)]">{subtitle}</div>}
        </div>
        <ChevronDown
          className={`w-4 h-4 text-[var(--text-muted)] transition-transform shrink-0 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>
      {open && <div className="p-4 pt-3 border-t border-[var(--border-color)] space-y-3">{children}</div>}
    </div>
  );
};

interface ConfirmDeleteDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  title: string;
  description: string;
  confirmLabel?: string;
  loading?: boolean;
}

export const ConfirmDeleteDialog: React.FC<ConfirmDeleteDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Delete',
  loading = false,
}) => {
  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      maxWidthClass="max-w-md"
      footer={
        <>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="px-4 py-2 rounded-[6px] bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold min-h-[44px] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className="px-4 py-2 rounded-[6px] bg-[var(--critical)] hover:opacity-90 disabled:opacity-60 text-white text-xs font-semibold min-h-[44px] cursor-pointer"
          >
            {loading ? 'Deleting...' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="flex items-start gap-3 text-xs">
        <div className="w-10 h-10 rounded-[6px] cmms-badge-critical flex items-center justify-center shrink-0">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <div className="space-y-1.5">
          <p className="text-[var(--text-primary)] font-medium leading-relaxed">{description}</p>
          <p className="text-xs text-[var(--text-secondary)]">
            This action cannot be undone.
          </p>
        </div>
      </div>
    </ModalShell>
  );
};

export const SkeletonDashboard: React.FC = () => {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading plant telemetry">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="cmms-card p-4 space-y-3">
            <div className="cmms-skeleton h-3.5 w-28" />
            <div className="cmms-skeleton h-8 w-20" />
            <div className="cmms-skeleton h-3 w-36" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="cmms-card p-4 space-y-3">
            <div className="cmms-skeleton h-4 w-32" />
            <div className="cmms-skeleton h-8 w-24" />
            <div className="cmms-skeleton h-1.5 w-full" />
          </div>
        ))}
      </div>
      <div className="cmms-card p-4 space-y-2.5">
        <div className="cmms-skeleton h-5 w-44" />
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="cmms-skeleton h-10 w-full" />
        ))}
      </div>
    </div>
  );
};

export interface ToastNotice {
  id: string;
  tone: 'success' | 'error' | 'info';
  message: string;
}

export const ToastStack: React.FC<{
  toasts: ToastNotice[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div
      className="fixed bottom-16 md:bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)]"
      role="status"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const toneBorder =
          toast.tone === 'error'
            ? 'border-[var(--critical)] cmms-badge-critical'
            : toast.tone === 'success'
            ? 'border-[var(--ok)] cmms-badge-success'
            : 'border-[var(--info)] cmms-badge-info';
        return (
          <div
            key={toast.id}
            className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[6px] border ${toneBorder}`}
          >
            <span className="text-xs font-medium leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="p-1.5 rounded-[4px] hover:bg-black/10 min-w-[32px] min-h-[32px] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
