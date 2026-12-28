import { AppLanguage } from './onboardingI18n.ts';

export type ShellNavKey = 'dashboard' | 'assets' | 'energy' | 'store' | 'alerts' | 'reports' | 'settings';

export interface DashboardShellCopy {
  sidebar: {
    collapse: string;
    expand: string;
    openMenu: string;
    closeMenu: string;
    items: Record<ShellNavKey, string>;
    signOutFacility: string;
  };
  topBar: {
    searchPlaceholder: string;
    searchAriaLabel: string;
    clearSearch: string;
    noSearchResults: string;
    facilitySelectorTitle: string;
    switchToLight: string;
    switchToDark: string;
    languageToggleAria: string;
    alertsButtonAria: string;
    alertsHeading: string;
    noActiveAlerts: string;
    viewAllAlerts: string;
    accountMenuAria: string;
    lastUpdatedLabel: string;
    refreshLabel: string;
    demoReadOnlyBadge: string;
    signInToEdit: string;
    exitDemo: string;
  };
  kpis: {
    machinesRunning: string;
    machinesRunningOf: string;
    machinesRunningOk: string;
    machinesRunningAttention: string;
    dueWithin50h: string;
    dueWithin50hSub: string;
    dueWithin50hBadge: string;
    dueWithin50hClear: string;
    overdueTasks: string;
    overdueTasksSub: string;
    overdueTasksCritical: string;
    overdueTasksClear: string;
    discontinuedParts: string;
    discontinuedPartsSub: string;
    discontinuedPartsFlag: string;
    discontinuedPartsClear: string;
  };
  countdown: {
    heading: string;
    subheading: string;
    manageLink: string;
    addCounterBtn: string;
    editCounterBtn: string;
    hoursSuffix: string;
    ofInterval: string;
    overdueLabel: string;
    dueSoonLabel: string;
    onScheduleLabel: string;
    emptyTitle: string;
    emptyDescription: string;
    modalAddTitle: string;
    modalEditTitle: string;
    machineLabel: string;
    counterNameLabel: string;
    counterNamePlaceholder: string;
    counterRhLabel: string;
    dueTimeLabel: string;
    dueTimeHelper: string;
    elapsedPreview: string;
    targetMeterLabel: string;
    saveButton: string;
    savingButton: string;
    cancelButton: string;
    emptyNameError: string;
    invalidIntervalError: string;
    invalidDueTimeError: string;
    noMachineError: string;
  };
  attentionTable: {
    heading: string;
    subheading: string;
    filterAll: string;
    filterOverdue: string;
    filterDueSoon: string;
    filterParts: string;
    columns: {
      asset: string;
      item: string;
      status: string;
      hoursRemaining: string;
      assignedTo: string;
      action: string;
    };
    statuses: {
      overdue: string;
      dueSoon: string;
      breakdown: string;
      lowStock: string;
      discontinued: string;
    };
    actions: {
      logPm: string;
      resolve: string;
      restock: string;
      replace: string;
    };
    unassigned: string;
    plantStore: string;
    emptyTitle: string;
    emptyDescription: string;
    emptyAction: string;
  };
  alertsScreen: {
    title: string;
    subtitle: string;
    tabs: {
      all: string;
      maintenance: string;
      complaints: string;
    };
    summaryOverdue: string;
    summaryDueSoon: string;
    summaryBreakdowns: string;
    summaryLowStock: string;
    openModule: string;
    noAlertsTitle: string;
    noAlertsBody: string;
  };
  settingsScreen: {
    title: string;
    subtitle: string;
    tabs: {
      facility: string;
      crew: string;
      logs: string;
      docs: string;
      support: string;
      instructions: string;
      superAdmin: string;
    };
    facilityCardTitle: string;
    companyNameLabel: string;
    companyCodeLabel: string;
    activeRoleLabel: string;
    activeShiftLabel: string;
    switchFacilityBtn: string;
    syncCloudBtn: string;
    accessCardBtn: string;
    logoutFacilityBtn: string;
  };
  subBar: {
    sparePartsInventory: string;
    procurement: string;
    reportsAnalytics: string;
    activityLog: string;
    documents: string;
  };
}

export const DASHBOARD_COPY: Record<AppLanguage, DashboardShellCopy> = {
  en: {
    sidebar: {
      collapse: 'Collapse sidebar',
      expand: 'Expand sidebar',
      openMenu: 'Open navigation menu',
      closeMenu: 'Close navigation menu',
      items: {
        dashboard: 'Dashboard',
        assets: 'Assets',
        energy: 'Energy Reports',
        store: 'Spare Parts',
        alerts: 'Alerts',
        reports: 'Reports',
        settings: 'Settings',
      },
      signOutFacility: 'Leave facility',
    },
    topBar: {
      searchPlaceholder: 'Search assets, parts, or counters...',
      searchAriaLabel: 'Global search',
      clearSearch: 'Clear search',
      noSearchResults: 'No matching assets, parts, or work items.',
      facilitySelectorTitle: 'Switch facility',
      switchToLight: 'Switch to light mode',
      switchToDark: 'Switch to dark mode',
      languageToggleAria: 'Language toggle',
      alertsButtonAria: 'Open alerts',
      alertsHeading: 'Active plant alerts',
      noActiveAlerts: 'No active alerts across machines or store bins.',
      viewAllAlerts: 'View all alerts',
      accountMenuAria: 'User account and facility profile',
      lastUpdatedLabel: 'Last updated',
      refreshLabel: 'Refresh',
      demoReadOnlyBadge: 'DEMO READ-ONLY',
      signInToEdit: 'Sign in to edit',
      exitDemo: 'Exit demo',
    },
    kpis: {
      machinesRunning: 'Machines Running',
      machinesRunningOf: 'total registered',
      machinesRunningOk: 'Operational',
      machinesRunningAttention: 'Offline units',
      dueWithin50h: 'Due Within 300h',
      dueWithin50hSub: 'PM counters approaching limit',
      dueWithin50hBadge: 'Schedule soon',
      dueWithin50hClear: 'No pending',
      overdueTasks: 'Overdue Tasks',
      overdueTasksSub: 'Past due counters & faults',
      overdueTasksCritical: 'Action needed',
      overdueTasksClear: 'All on track',
      discontinuedParts: 'Discontinued Parts in Use',
      discontinuedPartsSub: 'Obsolete SKUs installed on assets',
      discontinuedPartsFlag: 'Source alternative',
      discontinuedPartsClear: 'All active',
    },
    countdown: {
      heading: 'Maintenance Countdown',
      subheading: 'Custom preventive counters ordered by urgency — rename or adjust Due Time anytime',
      manageLink: 'Manage counters',
      addCounterBtn: 'Add counter',
      editCounterBtn: 'Edit',
      hoursSuffix: 'h',
      ofInterval: 'cycle',
      overdueLabel: 'OVERDUE',
      dueSoonLabel: 'DUE SOON',
      onScheduleLabel: 'ON SCHEDULE',
      emptyTitle: 'No maintenance counters added yet',
      emptyDescription:
        'Add a custom-named counter with any Running Hours (RH) interval and set its initial Due Time.',
      modalAddTitle: 'Add maintenance counter',
      modalEditTitle: 'Edit counter & due time',
      machineLabel: 'Machine / Engine',
      counterNameLabel: 'Counter name',
      counterNamePlaceholder: 'e.g. Oil Filter Change, Bearing Inspection',
      counterRhLabel: 'Counter RH (Interval hours)',
      dueTimeLabel: 'Due time (Remaining RH)',
      dueTimeHelper:
        'Defaults to Counter RH, or edit if hours already passed (e.g. 1500 on a 2000 hr counter). Counts down to minus when overdue.',
      elapsedPreview: 'Already passed',
      targetMeterLabel: 'Due at meter',
      saveButton: 'Save counter',
      savingButton: 'Saving...',
      cancelButton: 'Cancel',
      emptyNameError: 'Enter a counter name.',
      invalidIntervalError: 'Counter RH must be greater than 0.',
      invalidDueTimeError: 'Enter a valid numeric Due Time (RH).',
      noMachineError: 'Add a Machine or Engine in Assets before creating a counter.',
    },
    attentionTable: {
      heading: 'Attention Required',
      subheading: 'Overdue intervals, approaching PM limits, active breakdowns, and part exceptions',
      filterAll: 'All',
      filterOverdue: 'Overdue',
      filterDueSoon: 'Due <= 300h',
      filterParts: 'Parts & Stock',
      columns: {
        asset: 'Asset',
        item: 'Item',
        status: 'Status',
        hoursRemaining: 'Hours Remaining',
        assignedTo: 'Assigned To',
        action: 'Action',
      },
      statuses: {
        overdue: 'OVERDUE',
        dueSoon: 'DUE SOON',
        breakdown: 'BREAKDOWN',
        lowStock: 'LOW STOCK',
        discontinued: 'DISCONTINUED',
      },
      actions: {
        logPm: 'Service',
        resolve: 'Resolve',
        restock: 'Restock',
        replace: 'Replace',
      },
      unassigned: 'Unassigned',
      plantStore: 'Central Store',
      emptyTitle: 'No items require immediate attention',
      emptyDescription: 'All maintenance counters, machines, and spare part levels are within limits.',
      emptyAction: 'View Assets',
    },
    alertsScreen: {
      title: 'Alerts & Maintenance Queue',
      subtitle: 'Central queue for overdue PM counters, floor breakdowns, complaints, and low stock',
      tabs: {
        all: 'All Active Alerts',
        maintenance: 'PM & Breakdowns',
        complaints: 'Complaints',
      },
      summaryOverdue: 'Overdue Counters',
      summaryDueSoon: 'Due Within 300h',
      summaryBreakdowns: 'Open Breakdowns',
      summaryLowStock: 'Stock & Part Alerts',
      openModule: 'Open',
      noAlertsTitle: 'All plant alerts cleared',
      noAlertsBody: 'There are no overdue counters, open breakdowns, or stock alerts at this time.',
    },
    settingsScreen: {
      title: 'Plant Settings & Administration',
      subtitle: 'Manage active facility, crew roles, audit logs, documents, and instructions',
      tabs: {
        facility: 'Facility Profile',
        crew: 'Crew & Roles',
        logs: 'Activity Log',
        docs: 'Documents',
        support: 'Update Requests',
        instructions: 'Instructions',
        superAdmin: 'Super Admin',
      },
      facilityCardTitle: 'Active Facility Workspace',
      companyNameLabel: 'Facility Name',
      companyCodeLabel: 'Company Code',
      activeRoleLabel: 'Current Role',
      activeShiftLabel: 'Current Shift',
      switchFacilityBtn: 'Switch Facility',
      syncCloudBtn: 'Sync Cloud Data',
      accessCardBtn: 'Access Card',
      logoutFacilityBtn: 'Leave Facility',
    },
    subBar: {
      sparePartsInventory: 'Inventory & Bins',
      procurement: 'Procurement',
      reportsAnalytics: 'Reports & Analytics',
      activityLog: 'Activity Log',
      documents: 'Documents',
    },
  },
  bn: {
    sidebar: {
      collapse: 'সাইডবার ছোট করুন',
      expand: 'সাইডবার বড় করুন',
      openMenu: 'নেভিগেশন মেনু খুলুন',
      closeMenu: 'নেভিগেশন মেনু বন্ধ করুন',
      items: {
        dashboard: 'ড্যাশবোর্ড',
        assets: 'যন্ত্রপাতি',
        energy: 'এনার্জি রিপোর্ট',
        store: 'খুচরা যন্ত্রাংশ',
        alerts: 'সতর্কতা',
        reports: 'রিপোর্ট',
        settings: 'সেটিংস',
      },
      signOutFacility: 'ফ্যাসিলিটি ছাড়ুন',
    },
    topBar: {
      searchPlaceholder: 'যন্ত্র, পার্টস বা কাউন্টার খুঁজুন...',
      searchAriaLabel: 'সার্চ করুন',
      clearSearch: 'সার্চ মুছুন',
      noSearchResults: 'কোনো যন্ত্র, পার্টস বা কাজের তথ্য পাওয়া যায়নি।',
      facilitySelectorTitle: 'ফ্যাসিলিটি পরিবর্তন করুন',
      switchToLight: 'লাইট মোডে যান',
      switchToDark: 'ডার্ক মোডে যান',
      languageToggleAria: 'ভাষা পরিবর্তন',
      alertsButtonAria: 'সতর্কতা দেখুন',
      alertsHeading: 'চলমান প্ল্যান্ট সতর্কতা',
      noActiveAlerts: 'এই মুহূর্তে কোনো সক্রিয় সতর্কতা নেই।',
      viewAllAlerts: 'সব সতর্কতা দেখুন',
      accountMenuAria: 'ব্যবহারকারী ও ফ্যাসিলিটি প্রোফাইল',
      lastUpdatedLabel: 'সর্বশেষ আপডেট',
      refreshLabel: 'রিফ্রেশ',
      demoReadOnlyBadge: 'ডেমো রিড-অনলি',
      signInToEdit: 'সম্পাদনা করতে সাইন ইন করুন',
      exitDemo: 'ডেমো থেকে বের হন',
    },
    kpis: {
      machinesRunning: 'চলমান মেশিন',
      machinesRunningOf: 'মোট নিবন্ধিত',
      machinesRunningOk: 'সচল রয়েছে',
      machinesRunningAttention: 'বন্ধ মেশিন',
      dueWithin50h: '৩০০ ঘণ্টার মধ্যে নির্ধারিত',
      dueWithin50hSub: 'পিএম কাউন্টার সীমার কাছাকাছি',
      dueWithin50hBadge: 'শীঘ্রই সার্ভিস',
      dueWithin50hClear: 'কোনো বাকি নেই',
      overdueTasks: 'মেয়াদোত্তীর্ণ কাজ',
      overdueTasksSub: 'সময় অতিক্রান্ত কাউন্টার ও ত্রুটি',
      overdueTasksCritical: 'জরুরি পদক্ষেপ',
      overdueTasksClear: 'সব সময়মতো চলছে',
      discontinuedParts: 'ব্যবহৃত বন্ধ যন্ত্রাংশ',
      discontinuedPartsSub: 'মেশিনে সচল অপ্রচলিত পার্টস',
      discontinuedPartsFlag: 'বিকল্প সংগ্রহ করুন',
      discontinuedPartsClear: 'সব সক্রিয় আছে',
    },
    countdown: {
      heading: 'মেইনটেন্যান্স কাউন্টডাউন',
      subheading: 'কাস্টম প্রিভেন্টিভ কাউন্টারসমূহ — যেকোনো সময় নাম পরিবর্তন বা ডিউ টাইম সম্পাদনা করুন',
      manageLink: 'কাউন্টার পরিচালনা',
      addCounterBtn: 'কাউন্টার যোগ করুন',
      editCounterBtn: 'সম্পাদনা',
      hoursSuffix: 'ঘণ্টা',
      ofInterval: 'চক্র',
      overdueLabel: 'মেয়াদোত্তীর্ণ',
      dueSoonLabel: 'শীঘ্রই নির্ধারিত',
      onScheduleLabel: 'সময়সূচি অনুযায়ী',
      emptyTitle: 'এখনও কোনো মেইনটেন্যান্স কাউন্টার যোগ করা হয়নি',
      emptyDescription:
        'যেকোনো নাম ও রানিং আওয়ার (RH) দিয়ে একটি নতুন কাউন্টার যোগ করুন এবং প্রয়োজনমতো ডিউ টাইম নির্ধারণ করুন।',
      modalAddTitle: 'নতুন মেইনটেন্যান্স কাউন্টার যোগ করুন',
      modalEditTitle: 'কাউন্টার ও ডিউ টাইম সম্পাদনা',
      machineLabel: 'মেশিন / ইঞ্জিন',
      counterNameLabel: 'কাউন্টারের নাম',
      counterNamePlaceholder: 'যেমন: অয়েল ফিল্টার পরিবর্তন, বিয়ারিং চেক',
      counterRhLabel: 'কাউন্টার RH (মোট চক্র ঘণ্টা)',
      dueTimeLabel: 'ডিউ টাইম (অবশিষ্ট RH)',
      dueTimeHelper:
        'শুরুতে মোট কাউন্টার RH থাকে; পূর্বে কিছু ঘণ্টা চললে কমিয়ে লিখুন (যেমন ২০০০ ঘণ্টা চক্রে ১৫০০)। ০-এর নিচে নামলে মাইনাস দেখাবে।',
      elapsedPreview: 'ইতিমধ্যে অতিক্রান্ত',
      targetMeterLabel: 'পরবর্তী সার্ভিস মিটার',
      saveButton: 'সংরক্ষণ করুন',
      savingButton: 'সংরক্ষণ হচ্ছে...',
      cancelButton: 'বাতিল',
      emptyNameError: 'কাউন্টারের একটি নাম লিখুন।',
      invalidIntervalError: 'কাউন্টার RH ০-এর বেশি হতে হবে।',
      invalidDueTimeError: 'সঠিক সংখ্যায় ডিউ টাইম লিখুন।',
      noMachineError: 'কাউন্টার তৈরি করতে প্রথমে অ্যাসেটস থেকে একটি মেশিন বা ইঞ্জিন যোগ করুন।',
    },
    attentionTable: {
      heading: 'মনোযোগ প্রয়োজন',
      subheading: 'মেয়াদোত্তীর্ণ কাউন্টার, আসন্ন সার্ভিস, ব্রেকডাউন এবং যন্ত্রাংশের সতর্কতা',
      filterAll: 'সবগুলো',
      filterOverdue: 'মেয়াদোত্তীর্ণ',
      filterDueSoon: '৩০০ ঘণ্টার মধ্যে',
      filterParts: 'পার্টস ও স্টক',
      columns: {
        asset: 'যন্ত্র / অ্যাসেট',
        item: 'বিষয়',
        status: 'অবস্থা',
        hoursRemaining: 'অবশিষ্ট ঘণ্টা',
        assignedTo: 'দায়িত্বপ্রাপ্ত',
        action: 'পদক্ষেপ',
      },
      statuses: {
        overdue: 'মেয়াদোত্তীর্ণ',
        dueSoon: 'শীঘ্রই নির্ধারিত',
        breakdown: 'ব্রেকডাউন',
        lowStock: 'স্বল্প স্টক',
        discontinued: 'বন্ধ পার্টস',
      },
      actions: {
        logPm: 'সার্ভিস',
        resolve: 'সমাধান',
        restock: 'রিস্টক',
        replace: 'বিকল্প দেখুন',
      },
      unassigned: 'নির্ধারিত নয়',
      plantStore: 'কেন্দ্রীয় স্টোর',
      emptyTitle: 'তাত্ক্ষণিক মনোযোগের কোনো বিষয় নেই',
      emptyDescription: 'সব মেইনটেন্যান্স কাউন্টার, মেশিন এবং স্টক স্বাভাবিক সীমার মধ্যে রয়েছে।',
      emptyAction: 'যন্ত্রপাতি দেখুন',
    },
    alertsScreen: {
      title: 'সতর্কতা ও মেইনটেন্যান্স কিউ',
      subtitle: 'মেয়াদোত্তীর্ণ কাউন্টার, ব্রেকডাউন, অভিযোগ এবং স্বল্প স্টকের তালিকা',
      tabs: {
        all: 'সকল সক্রিয় সতর্কতা',
        maintenance: 'পিএম ও ব্রেকডাউন',
        complaints: 'অভিযোগসমূহ',
      },
      summaryOverdue: 'মেয়াদোত্তীর্ণ কাউন্টার',
      summaryDueSoon: '৫০ ঘণ্টার মধ্যে নির্ধারিত',
      summaryBreakdowns: 'চলমান ব্রেকডাউন',
      summaryLowStock: 'স্টক ও পার্টস সতর্কতা',
      openModule: 'খুলুন',
      noAlertsTitle: 'কোনো সক্রিয় সতর্কতা নেই',
      noAlertsBody: 'বর্তমানে কোনো মেয়াদোত্তীর্ণ কাউন্টার, ব্রেকডাউন বা স্টক সতর্কতা নেই।',
    },
    settingsScreen: {
      title: 'প্ল্যান্ট সেটিংস ও প্রশাসন',
      subtitle: 'ফ্যাসিলিটি প্রোফাইল, জনবল, অ্যাক্টিভিটি লগ, ডকুমেন্ট ও নির্দেশিকা পরিচালনা করুন',
      tabs: {
        facility: 'ফ্যাসিলিটি প্রোফাইল',
        crew: 'জনবল ও পদবী',
        logs: 'অ্যাক্টিভিটি লগ',
        docs: 'ডকুমেন্টস',
        support: 'আপডেট অনুরোধ',
        instructions: 'নির্দেশিকা',
        superAdmin: 'সুপার অ্যাডমিন',
      },
      facilityCardTitle: 'সক্রিয় ফ্যাসিলিটি ওয়ার্কস্পেস',
      companyNameLabel: 'ফ্যাসিলিটির নাম',
      companyCodeLabel: 'কোম্পানি কোড',
      activeRoleLabel: 'বর্তমান পদবী',
      activeShiftLabel: 'বর্তমান শিফট',
      switchFacilityBtn: 'ফ্যাসিলিটি পরিবর্তন',
      syncCloudBtn: 'ক্লাউড সিঙ্ক',
      accessCardBtn: 'অ্যাক্সেস কার্ড',
      logoutFacilityBtn: 'ফ্যাসিলিটি ছাড়ুন',
    },
    subBar: {
      sparePartsInventory: 'ইনভেন্টরি ও বিন',
      procurement: 'প্রকিউরমেন্ট',
      reportsAnalytics: 'রিপোর্ট ও অ্যানালিটিক্স',
      activityLog: 'অ্যাক্টিভিটি লগ',
      documents: 'ডকুমেন্টস',
    },
  },
};
