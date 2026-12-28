import { OnboardingShift, PresetPlantRole } from '../types.ts';

export type AppLanguage = 'en' | 'bn';

const LANG_STORAGE_KEY = 'maintex_lang_v1';

export function detectInitialLanguage(): AppLanguage {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'bn') {
      return saved;
    }
  } catch {
    // ignore storage read error
  }

  return 'en';
}

export function persistLanguage(lang: AppLanguage): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignore storage write error
  }
}

export interface OnboardingCopy {
  brandWordmark: string;
  socialProof: string;
  languageToggleLabel: string;
  heading: string;
  subheading: string;
  companyCodeLabel: string;
  companyCodeOptional: string;
  companyCodePlaceholder: string;
  companyCodeHelper: string;
  roleLabel: string;
  customRoleOption: string;
  customRoleLabel: string;
  customRolePlaceholder: string;
  customRoleHelper: string;
  shiftLabel: string;
  continueWithGoogle: string;
  signingIn: string;
  needHelpLink: string;
  viewDemoFacility: string;
  viewDemoHelper: string;
  inviteBannerTitle: string;
  inviteBannerSectionLabel: string;
  inviteBannerLockedNote: string;
  inviteLeaveLink: string;
  companyInviteBannerTitle: string;
  companyInviteScopeLabel: string;
  companyInviteScopeValue: string;
  companyInviteRoleLabel: string;
  companyInviteLockedNote: string;
  roles: Record<string, string>;
  shifts: Record<OnboardingShift, string>;
  validation: {
    invalidCompanyCode: string;
    reservedCompanyCode: string;
    emptyCustomRole: string;
    signInCancelled: string;
  };
  helpModal: {
    title: string;
    closeLabel: string;
    tabRecovery: string;
    tabGuide: string;
    companyNameLabel: string;
    companyNamePlaceholder: string;
    noteLabel: string;
    notePlaceholder: string;
    checkCompanyButton: string;
    checkingCompany: string;
    submitRequestButton: string;
    submittingRequest: string;
    companyFoundTitle: string;
    emptyCompanyNameError: string;
    noCompanyFoundError: string;
    requestSubmittedPrefix: string;
    recentRequestsTitle: string;
    guideItems: {
      title: string;
      body: string;
    }[];
  };
}

export const ONBOARDING_COPY: Record<AppLanguage, OnboardingCopy> = {
  en: {
    brandWordmark: 'MAINTEX',
    socialProof: 'Used by maintenance teams in power, manufacturing, and utilities',
    languageToggleLabel: 'Language selection',
    heading: 'Sign in to your plant',
    subheading: 'Access equipment status, work orders, and spare parts.',
    companyCodeLabel: 'Company code',
    companyCodeOptional: 'Optional',
    companyCodePlaceholder: 'e.g. DHAKA-UNIT-01',
    companyCodeHelper: 'Provided by your plant administrator',
    roleLabel: 'Role',
    customRoleOption: 'Custom (Type your role)',
    customRoleLabel: 'Your industry role',
    customRolePlaceholder: 'e.g. Shift In-Charge, Electrical Foreman',
    customRoleHelper: 'Enter your job title or role in your plant',
    shiftLabel: 'Shift',
    continueWithGoogle: 'Continue with Google',
    signingIn: 'Signing in...',
    needHelpLink: 'Need help signing in?',
    viewDemoFacility: 'View demo facility',
    viewDemoHelper: 'Read-only preview — Unit 4 Thermal Power Plant',
    inviteBannerTitle: 'Joining via Section Invite Link',
    inviteBannerSectionLabel: 'Assigned section',
    inviteBannerLockedNote: 'Company code is locked so you join the existing workspace instead of creating a duplicate.',
    inviteLeaveLink: 'Use another company',
    companyInviteBannerTitle: 'Joining via Company Invite Link',
    companyInviteScopeLabel: 'Access scope',
    companyInviteScopeValue: 'Company-wide (All Sections)',
    companyInviteRoleLabel: 'Assigned role',
    companyInviteLockedNote: 'Company code and role are locked to match this invitation link.',
    roles: {
      'Plant Manager': 'Plant Manager',
      'Department Head': 'Department Head',
      'Maintenance Officer': 'Maintenance Officer',
      Technician: 'Technician',
      'Store Keeper': 'Store Keeper',
      'Sub Assistant Engineer': 'Sub Assistant Engineer',
      'Asst. Engineer': 'Asst. Engineer',
      'Asst Manager': 'Asst Manager',
      AGM: 'AGM',
      'Deputy Manager': 'Deputy Manager',
      DGM: 'DGM',
      GM: 'GM',
    },
    shifts: {
      A: 'A',
      B: 'B',
      C: 'C',
      General: 'General',
    },
    validation: {
      invalidCompanyCode:
        'Use only English letters, numbers, hyphens (-), or underscores (_), up to 128 characters.',
      reservedCompanyCode:
        'That code is reserved. Enter your facility code or leave it blank to open a starter workspace.',
      emptyCustomRole: 'Enter your role title or select one of the listed roles.',
      signInCancelled: 'Google sign-in was not completed. Please try again.',
    },
    helpModal: {
      title: 'Sign-in help & code recovery',
      closeLabel: 'Close',
      tabRecovery: 'Recover company code',
      tabGuide: 'Sign-in tips',
      companyNameLabel: 'Company or plant name',
      companyNamePlaceholder: 'e.g. Apex Power Plant',
      noteLabel: 'Department or note',
      notePlaceholder: 'Optional details for your plant administrator',
      checkCompanyButton: 'Look up company',
      checkingCompany: 'Checking...',
      submitRequestButton: 'Request company code',
      submittingRequest: 'Sending request...',
      companyFoundTitle: 'Registered facility found',
      emptyCompanyNameError: 'Enter your company or plant name first.',
      noCompanyFoundError:
        'No registered facility matched that name. Check spelling or leave the company code blank on the sign-in form to open a starter workspace.',
      requestSubmittedPrefix: 'Recovery request submitted:',
      recentRequestsTitle: 'Your recent requests',
      guideItems: [
        {
          title: 'Do not have a company code yet?',
          body: 'Leave the Company code field blank and click Continue with Google to open a starter plant workspace automatically.',
        },
        {
          title: 'Joining an existing plant?',
          body: 'Ask your plant administrator or engineering lead for the facility code, then enter it before signing in.',
        },
        {
          title: 'Sign-in window did not open?',
          body: 'Allow pop-ups for this site in your browser settings and try Continue with Google again.',
        },
      ],
    },
  },
  bn: {
    brandWordmark: 'MAINTEX',
    socialProof: 'বিদ্যুৎ, উৎপাদন এবং ইউটিলিটি প্ল্যান্টের রক্ষণাবেক্ষণ দলগুলোর ব্যবহৃত প্ল্যাটফর্ম',
    languageToggleLabel: 'ভাষা নির্বাচন',
    heading: 'আপনার প্ল্যান্টে সাইন ইন করুন',
    subheading: 'যন্ত্রপাতির অবস্থা, কাজের আদেশ এবং খুচরা যন্ত্রাংশ পরিচালনা করুন।',
    companyCodeLabel: 'কোম্পানি কোড',
    companyCodeOptional: 'ঐচ্ছিক',
    companyCodePlaceholder: 'যেমন: DHAKA-UNIT-01',
    companyCodeHelper: 'আপনার প্ল্যান্ট অ্যাডমিনিস্ট্রেটরের কাছ থেকে প্রাপ্ত',
    roleLabel: 'পদবী',
    customRoleOption: 'অন্যান্য (নিজে লিখুন)',
    customRoleLabel: 'আপনার শিল্প পদবী লিখুন',
    customRolePlaceholder: 'যেমন: শিফট ইন-চার্জ, ইলেকট্রিক্যাল ফোরম্যান',
    customRoleHelper: 'আপনার প্ল্যান্ট বা কারখানার পদবী লিখুন',
    shiftLabel: 'শিফট',
    continueWithGoogle: 'গুগল দিয়ে এগিয়ে যান',
    signingIn: 'সাইন ইন হচ্ছে...',
    needHelpLink: 'সাইন ইন করতে সমস্যা হচ্ছে?',
    viewDemoFacility: 'ডেমো ফ্যাসিলিটি দেখুন',
    viewDemoHelper: 'রিড-অনলি প্রিভিউ — ইউনিট ৪ থার্মাল পাওয়ার প্ল্যান্ট',
    inviteBannerTitle: 'সেকশন ইনভাইট লিংকের মাধ্যমে যোগদান',
    inviteBannerSectionLabel: 'নির্ধারিত সেকশন',
    inviteBannerLockedNote: 'ডুপ্লিকেট কোম্পানি তৈরি রোধ করতে কোম্পানি কোড লক করা হয়েছে।',
    inviteLeaveLink: 'অন্য কোম্পানি ব্যবহার করুন',
    companyInviteBannerTitle: 'কোম্পানি ইনভাইট লিংকের মাধ্যমে যোগদান',
    companyInviteScopeLabel: 'প্রবেশাধিকার',
    companyInviteScopeValue: 'সম্পূর্ণ কোম্পানি (সকল সেকশন)',
    companyInviteRoleLabel: 'নির্ধারিত পদবী',
    companyInviteLockedNote: 'এই ইনভাইটেশন লিংক অনুযায়ী কোম্পানি কোড ও পদবী লক করা হয়েছে।',
    roles: {
      'Plant Manager': 'প্ল্যান্ট ম্যানেজার',
      'Department Head': 'ডিপার্টমেন্ট হেড',
      'Maintenance Officer': 'মেইনটেন্যান্স অফিসার',
      Technician: 'টেকনিশিয়ান',
      'Store Keeper': 'স্টোর কিপার',
      'Sub Assistant Engineer': 'সাব-অ্যাসিস্ট্যান্ট ইঞ্জিনিয়ার',
      'Asst. Engineer': 'অ্যাসিস্ট্যান্ট ইঞ্জিনিয়ার',
      'Asst Manager': 'অ্যাসিস্ট্যান্ট ম্যানেজার',
      AGM: 'এজিএম (AGM)',
      'Deputy Manager': 'ডেপুটি ম্যানেজার',
      DGM: 'ডিজিএম (DGM)',
      GM: 'জিএম (GM)',
    },
    shifts: {
      A: 'এ',
      B: 'বি',
      C: 'সি',
      General: 'জেনারেল',
    },
    validation: {
      invalidCompanyCode:
        'শুধুমাত্র ইংরেজি অক্ষর, সংখ্যা, হাইফেন (-) বা আন্ডারস্কোর (_) ব্যবহার করুন (সর্বোচ্চ ১২৮ অক্ষর)।',
      reservedCompanyCode:
        'এই কোডটি সংরক্ষিত। আপনার ফ্যাসিলিটি কোড লিখুন অথবা স্টার্টার ওয়ার্কস্পেসের জন্য ঘরটি খালি রাখুন।',
      emptyCustomRole: 'অনুগ্রহ করে আপনার পদবী লিখুন অথবা তালিকা থেকে একটি পদবী বেছে নিন।',
      signInCancelled: 'গুগল সাইন-ইন সম্পন্ন হয়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
    },
    helpModal: {
      title: 'সাইন-ইন সহায়তা ও কোড পুনরুদ্ধার',
      closeLabel: 'বন্ধ করুন',
      tabRecovery: 'কোড পুনরুদ্ধার',
      tabGuide: 'সাইন-ইন নির্দেশিকা',
      companyNameLabel: 'কোম্পানি বা প্ল্যান্টের নাম',
      companyNamePlaceholder: 'যেমন: অ্যাপেক্স পাওয়ার প্ল্যান্ট',
      noteLabel: 'বিভাগ বা মন্তব্য',
      notePlaceholder: 'প্ল্যান্ট অ্যাডমিনিস্ট্রেটরের জন্য অতিরিক্ত তথ্য (ঐচ্ছিক)',
      checkCompanyButton: 'কোম্পানি খুঁজুন',
      checkingCompany: 'খোঁজা হচ্ছে...',
      submitRequestButton: 'কোড পুনরুদ্ধারের অনুরোধ পাঠান',
      submittingRequest: 'অনুরোধ পাঠানো হচ্ছে...',
      companyFoundTitle: 'নিবন্ধিত ফ্যাসিলিটি পাওয়া গেছে',
      emptyCompanyNameError: 'অনুগ্রহ করে প্রথমে কোম্পানি বা প্ল্যান্টের নাম লিখুন।',
      noCompanyFoundError:
        'এই নামে কোনো নিবন্ধিত ফ্যাসিলিটি পাওয়া যায়নি। বানান যাচাই করুন অথবা স্টার্টার ওয়ার্কস্পেস খুলতে সাইন-ইন ফর্মে কোম্পানি কোড খালি রাখুন।',
      requestSubmittedPrefix: 'পুনরুদ্ধার অনুরোধ জমা হয়েছে:',
      recentRequestsTitle: 'আপনার সাম্প্রতিক অনুরোধসমূহ',
      guideItems: [
        {
          title: 'এখনও কোনো কোম্পানি কোড নেই?',
          body: 'কোম্পানি কোডের ঘরটি খালি রেখে "গুগল দিয়ে এগিয়ে যান" বাটনে ক্লিক করলে স্বয়ংক্রিয়ভাবে একটি স্টার্টার প্ল্যান্ট ওয়ার্কস্পেস চালু হবে।',
        },
        {
          title: 'বিদ্যমান কোনো প্ল্যান্টে যোগ দিতে চান?',
          body: 'আপনার প্ল্যান্ট অ্যাডমিনিস্ট্রেটর বা ইঞ্জিনিয়ারিং প্রধানের কাছ থেকে ফ্যাসিলিটি কোড সংগ্রহ করে সাইন-ইনের আগে লিখুন।',
        },
        {
          title: 'সাইন-ইন পপ-আপ না খুললে?',
          body: 'ব্রাউজার সেটিংস থেকে এই সাইটের জন্য পপ-আপ চালু করুন এবং আবার চেষ্টা করুন।',
        },
      ],
    },
  },
};
