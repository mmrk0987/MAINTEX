import React from 'react';
import { AssetType, sanitizeAssetType } from '../../types.ts';

export type AssetSymbolCategory = 'section' | 'engine' | 'machine' | 'component' | 'spare_part';

interface CategoryVisualSpec {
  label: string;
  shortLabel: string;
  containerClass: string;
  iconClass: string;
  labelClass: string;
  dividerClass: string;
  /** Unified card shell classes (soft tinted fill + deeper crisp border matching symbol) */
  cardClass: string;
  /** Interactive row hover highlight matching the category hue */
  rowHoverClass: string;
  /** Subtle matching action bar strip beneath cards */
  actionBarClass: string;
  /** Deep category accent ink for hover titles, codes, and chevrons */
  inkClass: string;
  groupHoverInkClass: string;
}

const CATEGORY_SPECS: Record<AssetSymbolCategory, CategoryVisualSpec> = {
  section: {
    label: 'Section',
    shortLabel: 'Section',
    containerClass:
      'bg-[var(--cat-section-symbol-bg)] border-[var(--cat-section-border)]',
    iconClass: 'text-[var(--cat-section-icon)]',
    labelClass: 'text-[var(--cat-section-ink)]',
    dividerClass: 'border-[var(--cat-section-divider)]',
    cardClass:
      'bg-[var(--cat-section-bg)] border border-[var(--cat-section-border)] rounded-[6px] transition-colors',
    rowHoverClass:
      'hover:bg-[var(--cat-section-symbol-bg)]/55 focus-visible:outline-2 focus-visible:outline-[var(--cat-section-border-strong)]',
    actionBarClass:
      'bg-[var(--cat-section-bar)] border-t border-[var(--cat-section-divider)]',
    inkClass: 'text-[var(--cat-section-ink)]',
    groupHoverInkClass: 'group-hover:text-[var(--cat-section-ink)]',
  },
  engine: {
    label: 'Engine',
    shortLabel: 'Engine',
    containerClass:
      'bg-[var(--cat-engine-symbol-bg)] border-[var(--cat-engine-border)]',
    iconClass: 'text-[var(--cat-engine-icon)]',
    labelClass: 'text-[var(--cat-engine-ink)]',
    dividerClass: 'border-[var(--cat-engine-divider)]',
    cardClass:
      'bg-[var(--cat-engine-bg)] border border-[var(--cat-engine-border)] rounded-[6px] transition-colors',
    rowHoverClass:
      'hover:bg-[var(--cat-engine-symbol-bg)]/55 focus-visible:outline-2 focus-visible:outline-[var(--cat-engine-border-strong)]',
    actionBarClass:
      'bg-[var(--cat-engine-bar)] border-t border-[var(--cat-engine-divider)]',
    inkClass: 'text-[var(--cat-engine-ink)]',
    groupHoverInkClass: 'group-hover:text-[var(--cat-engine-ink)]',
  },
  machine: {
    label: 'Machine',
    shortLabel: 'Machine',
    containerClass:
      'bg-[var(--cat-machine-symbol-bg)] border-[var(--cat-machine-border)]',
    iconClass: 'text-[var(--cat-machine-icon)]',
    labelClass: 'text-[var(--cat-machine-ink)]',
    dividerClass: 'border-[var(--cat-machine-divider)]',
    cardClass:
      'bg-[var(--cat-machine-bg)] border border-[var(--cat-machine-border)] rounded-[6px] transition-colors',
    rowHoverClass:
      'hover:bg-[var(--cat-machine-symbol-bg)]/55 focus-visible:outline-2 focus-visible:outline-[var(--cat-machine-border-strong)]',
    actionBarClass:
      'bg-[var(--cat-machine-bar)] border-t border-[var(--cat-machine-divider)]',
    inkClass: 'text-[var(--cat-machine-ink)]',
    groupHoverInkClass: 'group-hover:text-[var(--cat-machine-ink)]',
  },
  component: {
    label: 'Component',
    shortLabel: 'Component',
    containerClass:
      'bg-[var(--cat-component-symbol-bg)] border-[var(--cat-component-border)]',
    iconClass: 'text-[var(--cat-component-icon)]',
    labelClass: 'text-[var(--cat-component-ink)]',
    dividerClass: 'border-[var(--cat-component-divider)]',
    cardClass:
      'bg-[var(--cat-component-bg)] border border-[var(--cat-component-border)] rounded-[6px] transition-colors',
    rowHoverClass:
      'hover:bg-[var(--cat-component-symbol-bg)]/55 focus-visible:outline-2 focus-visible:outline-[var(--cat-component-border-strong)]',
    actionBarClass:
      'bg-[var(--cat-component-bar)] border-t border-[var(--cat-component-divider)]',
    inkClass: 'text-[var(--cat-component-ink)]',
    groupHoverInkClass: 'group-hover:text-[var(--cat-component-ink)]',
  },
  spare_part: {
    label: 'Spare Part',
    shortLabel: 'Spare Part',
    containerClass:
      'bg-[var(--cat-part-symbol-bg)] border-[var(--cat-part-border)]',
    iconClass: 'text-[var(--cat-part-icon)]',
    labelClass: 'text-[var(--cat-part-ink)]',
    dividerClass: 'border-[var(--cat-part-divider)]',
    cardClass:
      'bg-[var(--cat-part-bg)] border border-[var(--cat-part-border)] rounded-[6px] transition-colors',
    rowHoverClass:
      'hover:bg-[var(--cat-part-symbol-bg)]/55 focus-visible:outline-2 focus-visible:outline-[var(--cat-part-border-strong)]',
    actionBarClass:
      'bg-[var(--cat-part-bar)] border-t border-[var(--cat-part-divider)]',
    inkClass: 'text-[var(--cat-part-ink)]',
    groupHoverInkClass: 'group-hover:text-[var(--cat-part-ink)]',
  },
};

export function getCategoryVisualSpec(category: AssetSymbolCategory): CategoryVisualSpec {
  return CATEGORY_SPECS[category];
}

export function getCategoryFromAssetType(assetType?: AssetType | string | null): 'engine' | 'machine' {
  return sanitizeAssetType(assetType) === 'Engine' ? 'engine' : 'machine';
}

export function getAssetCategoryLabel(category: AssetSymbolCategory): string {
  return CATEGORY_SPECS[category].label;
}

const CategorySvg: React.FC<{ category: AssetSymbolCategory; className: string }> = React.memo(
  ({ category, className }) => {
    if (category === 'section') {
      return (
        <svg
          viewBox="0 0 36 36"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={className}
          aria-hidden="true"
        >
          <rect x="4" y="5.5" width="28" height="25" rx="2.5" stroke="currentColor" strokeWidth="2.5" />
          <path
            d="M16.5 5.5V30.5M4 18H16.5M16.5 21.5H32"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <rect x="8" y="9.5" width="4.5" height="4.5" rx="0.8" fill="currentColor" />
          <rect x="20.5" y="10" width="7.5" height="7" rx="1" stroke="currentColor" strokeWidth="2.2" />
          <path d="M8 24H12.5" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
        </svg>
      );
    }

    if (category === 'engine') {
      return (
        <svg
          viewBox="0 0 36 36"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={className}
          aria-hidden="true"
        >
          <circle cx="18" cy="18" r="14" stroke="currentColor" strokeWidth="2.5" />
          <circle cx="18" cy="18" r="8.5" stroke="currentColor" strokeWidth="2" strokeDasharray="3.2 2.4" />
          <circle cx="18" cy="18" r="3.4" fill="currentColor" />
          <path
            d="M18 18L24.8 11.2M18 4V8M18 28V32M4 18H8M28 18H32"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      );
    }

    if (category === 'machine') {
      return (
        <svg
          viewBox="0 0 36 36"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={className}
          aria-hidden="true"
        >
          <rect x="4.5" y="6.5" width="27" height="23" rx="3" stroke="currentColor" strokeWidth="2.5" />
          <path d="M4.5 13.5H31.5" stroke="currentColor" strokeWidth="2.2" />
          <circle cx="14.5" cy="21.5" r="4.5" stroke="currentColor" strokeWidth="2.3" />
          <circle cx="14.5" cy="21.5" r="1.8" fill="currentColor" />
          <path
            d="M23 18H27.5M23 21.8H27.5M23 25.5H26.5M9 10H13.5"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        </svg>
      );
    }

    if (category === 'component') {
      return (
        <svg
          viewBox="0 0 36 36"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M18 4L30 11V25L18 32L6 25V11L18 4Z"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <circle cx="18" cy="18" r="5.2" stroke="currentColor" strokeWidth="2.3" />
          <circle cx="18" cy="18" r="1.8" fill="currentColor" />
          <path
            d="M18 8.8V12.6M18 23.4V27.2M10 13.5L13.3 15.4M22.7 20.6L26 22.5M26 13.5L22.7 15.4M13.3 20.6L10 22.5"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      );
    }

    return (
      <svg
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M7.5 11L18 5L28.5 11V23L18 29L7.5 23V11Z"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M7.5 11L18 17L28.5 11M18 17V29"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <circle cx="27" cy="26" r="6" fill="var(--surface)" stroke="currentColor" strokeWidth="2.3" />
        <path d="M24.4 26H29.6M27 23.4V28.6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
);

CategorySvg.displayName = 'CategorySvg';

interface AssetCategorySymbolProps {
  category: AssetSymbolCategory;
  size?: 'row' | 'header' | 'form';
  className?: string;
}

export const AssetCategorySymbol: React.FC<AssetCategorySymbolProps> = React.memo(
  ({ category, size = 'row', className = '' }) => {
    const spec = CATEGORY_SPECS[category];
    const isHeader = size === 'header' || size === 'form';

    return (
      <div
        className={`inline-flex flex-col items-center justify-between rounded-[6px] border select-none shrink-0 overflow-hidden ${
          isHeader
            ? 'w-[96px] h-[90px] pt-2'
            : 'w-[86px] h-[56px] pt-1'
        } ${spec.containerClass} ${className}`}
        aria-label={`${spec.label} category symbol`}
        title={spec.label}
      >
        <div className="flex-1 flex items-center justify-center w-full px-1">
          <CategorySvg
            category={category}
            className={`${isHeader ? 'w-10 h-10' : 'w-6 h-6'} shrink-0 ${spec.iconClass}`}
          />
        </div>
        <span
          className={`w-full text-center font-sans text-xs font-medium leading-none whitespace-nowrap border-t ${
            spec.dividerClass
          } ${isHeader ? 'py-1.5' : 'py-1'} ${spec.labelClass}`}
        >
          {spec.shortLabel}
        </span>
      </div>
    );
  }
);

AssetCategorySymbol.displayName = 'AssetCategorySymbol';
