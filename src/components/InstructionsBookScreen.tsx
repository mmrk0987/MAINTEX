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
import { BreadcrumbBar, EmptyState, PageHeader, StatusBadge } from './ui/CmmsPrimitives.tsx';

interface InstructionsBookProps {
  companyName?: string;
  companyCode?: string;
  onNavigate?: (section: NavSectionId) => void;
}

interface GuideSectionItem {
  id: NavSectionId;
  numberBn: string;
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
    numberBn: '১',
    title: 'Dashboard (ড্যাশবোর্ড)',
    icon: LayoutDashboard,
    summary: 'পুরো ফ্যাক্টরির সার্বিক অবস্থা এক নজরে দেখার কমান্ড সেন্টার।',
    whatItShows:
      'বর্তমানে কয়টি মেশিনে ব্রেকডাউন চলছে (Open Breakdowns), কয়টি পার্টসের স্টক কমে গেছে (Low Stock Items), কয়টি ক্রয়ের আবেদন পেন্ডিং আছে (Pending Requisitions), এবং প্রতিটি মেশিনের হেলথ স্কোর।',
  },
  {
    id: 'assets',
    numberBn: '২',
    title: 'Asset Management (অ্যাসেট ম্যানেজমেন্ট)',
    icon: Cpu,
    intro: 'ফ্যাক্টরি সেটআপ শুরু করার জন্য সবার আগে এই ফোল্ডার হায়ারার্কি ব্যবহার করবেন:',
    bullets: [
      {
        label: 'Sections (+ Add Section)',
        desc: 'ফ্যাক্টরির ফ্লোর বা জোন তৈরি করা (যেমন: CNC Bay, Packaging Floor)।',
      },
      {
        label: 'Machines (+ Register Machine)',
        desc: 'কোন সেকশনে কোন মেশিন আছে তার নাম, মডেল ও সিরিয়াল নাম্বার যুক্ত করা।',
      },
      {
        label: 'Components (+ Add Component)',
        desc: 'প্রতিটি মেশিনের ভেতরের মূল অংশ (যেমন: Motor, Spindle, Hydraulic Valve, PLC) যুক্ত করা।',
      },
      {
        label: 'Spare Parts (+ Catalog Part)',
        desc: 'মেশিনের জন্য প্রয়োজনীয় খুচরা যন্ত্রাংশের নাম, দাম, মিনিমাম স্টক লেভেল ও শেলফ/বিন লোকেশন (Bin Location) তালিকাভুক্ত করা।',
      },
    ],
  },
  {
    id: 'maintenance',
    numberBn: '৩',
    title: 'Maintenance (মেইনটেন্যান্স)',
    icon: Wrench,
    intro: 'মেশিনের মেরামত ও নিয়মিত রক্ষণাবেক্ষণের জন্য ৪টি সাব-ট্যাব রয়েছে:',
    bullets: [
      {
        label: 'Breakdown Logs (+ Log Breakdown)',
        desc: 'কোনো মেশিন হঠাৎ নষ্ট হলে এখানে টিকেট খোলা হয়। মেরামত শেষ হলে স্ট্যাটাস Resolved করে দিলে মেশিনটি আবার সচল (Running) হয়ে যাবে এবং স্বয়ংক্রিয়ভাবে হিস্ট্রিতে জমা হবে।',
      },
      {
        label: 'Daily Maintenance (+ Daily Inspection)',
        desc: 'প্রতি শিফটে অপারেটরদের দৈনিক চেকলিস্ট (লুব্রিকেশন, প্রেশার, তাপমাত্রা, ভাইব্রেশন) রেকর্ড করার জায়গা।',
      },
      {
        label: 'Preventive Schedules (+ New PM Schedule)',
        desc: 'সাপ্তাহিক, মাসিক বা বাৎসরিক নির্ধারিত মেইনটেন্যান্সের শিডিউল তৈরি করা।',
      },
      {
        label: 'Machine History',
        desc: 'কোন মেশিনে কবে কী মেরামত হয়েছে এবং কী পার্টস বদলানো হয়েছে তার সম্পূর্ণ রেকর্ড এখানে অটোমেটিক জমা থাকে।',
      },
    ],
  },
  {
    id: 'store',
    numberBn: '৪',
    title: 'Store & Inventory (স্টোর ও ইনভেন্টরি)',
    icon: Boxes,
    intro: 'স্পেয়ার পার্টসের স্টক হিসাব রাখার জন্য ৪টি অংশ রয়েছে:',
    bullets: [
      {
        label: 'Spare Stock',
        desc: 'কোন পার্টস কোন র‍্যাক/বিনে (Bin Location) কতগুলো মজুদ আছে তা দেখায়। পার্টসে ক্লিক করলেই সেটির পূর্ণাঙ্গ ফোল্ডার ও লেজার দেখা যায়।',
      },
      {
        label: 'Stock Issues (+ Issue Stock)',
        desc: 'মেরামতের কাজের জন্য স্টোর থেকে ইঞ্জিনিয়ারকে পার্টস ইস্যু করলে স্টক অটোমেটিক কমে যাবে।',
      },
      {
        label: 'Stock Receives (+ Receive GRN)',
        desc: 'সাপ্লায়ারের কাছ থেকে নতুন পার্টস স্টোরে ঢুকলে এখানে এন্ট্রি দিলে স্টক অটোমেটিক বেড়ে যাবে।',
      },
      {
        label: 'Low Stock Alerts',
        desc: 'কোনো পার্টসের সংখ্যা নির্ধারিত সীমার (Min Stock Level) নিচে নামলে এখানে স্বয়ংক্রিয়ভাবে সতর্কবার্তা (Critical / Warning) দেখাবে।',
      },
    ],
  },
  {
    id: 'procurement',
    numberBn: '৫',
    title: 'Procurement (ক্রয় ও অনুমোদন)',
    icon: ClipboardList,
    intro: 'স্টোরের মালামাল কেনার জন্য ৩টি ধাপ রয়েছে:',
    bullets: [
      {
        label: 'Requisitions (+ New Requisition)',
        desc: 'নতুন পার্টস বা মালামাল কেনার জন্য চাহিদাপত্র (PR) তৈরি করা।',
      },
      {
        label: 'Approvals',
        desc: 'পেন্ডিং রিকুইজিশনগুলো অ্যাডমিন বা ম্যানেজার Approve বা Reject করতে পারবেন। অনুমোদনের সময় সাপ্লায়ারের নাম দিলে স্বয়ংক্রিয়ভাবে Purchase Order (PO) তৈরি হয়ে যাবে।',
      },
      {
        label: 'Purchase History',
        desc: 'অনুমোদিত সব Purchase Order এবং ডেলিভারি স্ট্যাটাসের তালিকা।',
      },
    ],
  },
  {
    id: 'users',
    numberBn: '৬',
    title: 'Users & Roles (ইউজার ও রোল ম্যানেজমেন্ট)',
    icon: Users,
    summary:
      'ফ্যাক্টরির ডিপার্টমেন্ট তৈরি করা এবং যেসব ইউজার Gmail দিয়ে লগইন করেছেন তাদের পদবি (Plant Admin, Maintenance Engineer, Store Keeper, Production Supervisor), শিফট এবং RLS সিকিউরিটি পলিসি নির্ধারণ করা।',
  },
  {
    id: 'activity',
    numberBn: '৭',
    title: 'Activity Log (অ্যাক্টিভিটি লগ)',
    icon: Activity,
    summary:
      'অ্যাপের ভেতরে কে, কখন, কোন Gmail দিয়ে কোন তথ্য যোগ বা পরিবর্তন করেছেন তার সম্পূর্ণ অডিট ট্রেইল এখানে স্বয়ংক্রিয়ভাবে রেকর্ড হয়।',
  },
  {
    id: 'reports',
    numberBn: '৮',
    title: 'Reports & Analytics (রিপোর্ট ও অ্যানালিটিক্স)',
    icon: BarChart3,
    summary:
      'ফ্যাক্টরির MTTR (গড় মেরামত সময়), মেশিনের গড় হেলথ, মোট ডাউনটাইম, স্টোরের মোট আর্থিক মূল্য এবং প্রকিউরমেন্ট খরচের রিপোর্ট দেখায়।',
  },
  {
    id: 'documents',
    numberBn: '৯',
    title: 'Documents (ডকুমেন্টস)',
    icon: FileText,
    summary:
      'মেশিনের ম্যানুয়াল, ইলেকট্রিক্যাল/হাইড্রোলিক ডায়াগ্রাম, SOP এবং ISO সার্টিফিকেটের ভার্সন ও অ্যাক্সেস পারমিশন সংরক্ষণ করা (+ Register Document)।',
  },
];

export const InstructionsBookScreen: React.FC<InstructionsBookProps> = ({
  companyName,
  companyCode,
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
      <BreadcrumbBar
        companyLabel={companyName || companyCode || 'Workspace'}
        onHome={onNavigate ? () => onNavigate('dashboard') : undefined}
        segments={[{ id: 'instructions', label: 'Instructions Book' }]}
        onBack={onNavigate ? () => onNavigate('dashboard') : undefined}
        rightSlot={
          <StatusBadge tone="info" icon={<BookOpen className="w-3 h-3" />}>
            User Guide
          </StatusBadge>
        }
      />

      <PageHeader
        title="MAINTEX Instructions Book (ব্যবহারবিধি ও নির্দেশিকা)"
        description="ফ্যাক্টরির ইঞ্জিনিয়ার, সুপারভাইজার, স্টোর কিপার এবং অ্যাডমিনদের জন্য প্রতিটি মডিউলের ধাপে ধাপে ব্যবহারবিধি।"
        icon={<BookOpen className="w-5 h-5" />}
        actions={
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="নির্দেশিকা খুঁজুন (যেমন: Store, Asset)..."
              className="cmms-input !pl-9 !pr-8 text-xs"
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
        <div className="px-5 py-3.5 border-b border-[var(--border-color)] bg-[var(--accent-soft)] flex items-center gap-2">
          <Lightbulb className="w-4 h-4 text-amber-500 shrink-0" />
          <h3 className="text-xs sm:text-sm font-bold text-[var(--accent-text)]">
            নতুন ফ্যাক্টরির কাজ শুরু করার সঠিক ক্রম (Quick Start Order)
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--border-color)]">
          <div className="p-4 flex items-start gap-3">
            <span className="w-6 h-6 rounded-lg bg-[var(--accent-color)] text-white font-mono-tech text-xs font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <p className="text-xs text-[var(--text-primary)] leading-relaxed">
              প্রথমে <strong className="text-[var(--accent-text)]">Users &amp; Roles</strong> থেকে ডিপার্টমেন্ট এবং{' '}
              <strong className="text-[var(--accent-text)]">Asset Management &rarr; Sections</strong> থেকে ফ্লোর সেকশন তৈরি করুন।
            </p>
          </div>
          <div className="p-4 flex items-start gap-3">
            <span className="w-6 h-6 rounded-lg bg-[var(--accent-color)] text-white font-mono-tech text-xs font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <p className="text-xs text-[var(--text-primary)] leading-relaxed">
              এরপর প্রতিটি সেকশন ফোল্ডারের ভেতরে <strong className="text-[var(--accent-text)]">Machines</strong>,{' '}
              <strong className="text-[var(--accent-text)]">Components</strong> ও{' '}
              <strong className="text-[var(--accent-text)]">Spare Parts</strong> যুক্ত করুন।
            </p>
          </div>
          <div className="p-4 flex items-start gap-3">
            <span className="w-6 h-6 rounded-lg bg-[var(--accent-color)] text-white font-mono-tech text-xs font-bold flex items-center justify-center shrink-0">
              3
            </span>
            <p className="text-xs text-[var(--text-primary)] leading-relaxed">
              এরপর নিয়মিত <strong className="text-[var(--accent-text)]">Maintenance</strong>,{' '}
              <strong className="text-[var(--accent-text)]">Complaints</strong>,{' '}
              <strong className="text-[var(--accent-text)]">Store</strong> এবং{' '}
              <strong className="text-[var(--accent-text)]">Procurement</strong> পরিচালনা করুন।
            </p>
          </div>
        </div>
      </div>

      {/* Header & Auth Summary */}
      <div className="cmms-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border-color)] flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[var(--text-heading)]">
            ১. লগইন ও ক্লাউড সিঙ্ক সেটিংস (Auth &amp; Cloud Sync)
          </h3>
          <StatusBadge tone="success">Live Cloud Sync</StatusBadge>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--border-color)]">
          <div className="p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--accent-text)]">
              <Mail className="w-4 h-4 shrink-0" />
              <span>Sign In / Switch Gmail (বাম সাইডবার ও উপরের মেনু)</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              আপনার ডিভাইসের যেকোনো Gmail দিয়ে লগইন করতে বা একাধিক Gmail ও কোম্পানি প্রোফাইলের মধ্যে পরিবর্তন (Switch) করতে এটি ব্যবহার করা হয়।
            </p>
          </div>
          <div className="p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">
              <CloudUpload className="w-4 h-4 shrink-0" />
              <span>Cloud Sync (উপরে ডান পাশে)</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              অ্যাপটি রিয়েল-টাইম Firebase Firestore-এর সাথে স্বয়ংক্রিয়ভাবে সিঙ্ক হয়। প্রয়োজন হলে ম্যানুয়ালি সাথে সাথে ক্লাউড সিঙ্ক করতে Sync বাটনে ক্লিক করুন।
            </p>
          </div>
        </div>
      </div>

      {/* Module Guides */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--text-heading)]">
            ২. মূল সেকশনসমূহের কাজ ও ব্যবহারবিধি
          </h3>
          <span className="text-xs font-mono-tech text-[var(--text-secondary)] tabular-nums">
            মোট সেকশন: {filteredSections.length}টি
          </span>
        </div>

        {filteredSections.length === 0 ? (
          <div className="cmms-card">
            <EmptyState
              icon={<BookOpen className="w-6 h-6" />}
              title="কোনো নির্দেশিকা পাওয়া যায়নি"
              description="অন্য কোনো শব্দ দিয়ে সার্চ করুন অথবা ফিল্টার পরিষ্কার করুন।"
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
                      <div className="w-9 h-9 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-mono-tech uppercase text-[var(--accent-text)] font-semibold">
                          সেকশন {sec.numberBn}
                        </span>
                        <h4 className="text-sm font-bold text-[var(--text-heading)] truncate">
                          {sec.title}
                        </h4>
                      </div>
                    </div>

                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate(sec.id)}
                        className="px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--accent-color)] text-[var(--accent-text)] hover:text-white border border-[var(--border-color)] text-xs font-semibold flex items-center gap-1 transition-colors shrink-0 min-h-[36px] cursor-pointer"
                      >
                        <span>ওপেন করুন</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="p-5 space-y-3 flex-1">
                    {sec.summary && (
                      <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                        <span className="font-semibold text-[var(--accent-text)]">কাজ: </span>
                        {sec.summary}
                      </p>
                    )}

                    {sec.whatItShows && (
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed pt-2 border-t border-[var(--border-color)]">
                        <span className="font-semibold text-[var(--text-primary)]">কী দেখায়: </span>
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
