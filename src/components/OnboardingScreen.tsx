import React, { useEffect, useId, useRef, useState } from 'react';
import {
  CUSTOM_ROLE_SENTINEL,
  ONBOARDING_ROLES,
  ONBOARDING_SHIFTS,
  OnboardingRole,
  OnboardingShift,
  PresetPlantRole,
  UpdateRequestItem,
} from '../types.ts';
import { CompanyLookupMatch } from '../lib/firestoreStore.ts';
import { AppLanguage, ONBOARDING_COPY } from '../lib/onboardingI18n.ts';

interface OnboardingScreenProps {
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  companyCode: string;
  onChangeCompanyCode: (value: string) => void;
  role: OnboardingRole;
  onChangeRole: (value: OnboardingRole) => void;
  shift: OnboardingShift;
  onChangeShift: (value: OnboardingShift) => void;
  submitting: boolean;
  inlineError: string | null;
  companyCodeError: string | null;
  roleError?: string | null;
  onClearErrors: () => void;
  onSubmitGoogle: () => void;
  // Help & Code Recovery modal callbacks
  forgotCompanyName: string;
  onChangeForgotCompanyName: (val: string) => void;
  forgotNote: string;
  onChangeForgotNote: (val: string) => void;
  forgotMatchedCompany: CompanyLookupMatch | null;
  forgotLookupError: string | null;
  forgotSuccessMsg: string | null;
  forgotChecking: boolean;
  forgotSubmitting: boolean;
  myForgotRequests: UpdateRequestItem[];
  onCheckCompanyForRecovery: () => void;
  onSubmitRecoveryRequest: () => void;
  onResetRecoveryState: () => void;
}

const FOCUS_RING_CLASS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5A524]';

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({
  language,
  onChangeLanguage,
  companyCode,
  onChangeCompanyCode,
  role,
  onChangeRole,
  shift,
  onChangeShift,
  submitting,
  inlineError,
  companyCodeError,
  roleError,
  onClearErrors,
  onSubmitGoogle,
  forgotCompanyName,
  onChangeForgotCompanyName,
  forgotNote,
  onChangeForgotNote,
  forgotMatchedCompany,
  forgotLookupError,
  forgotSuccessMsg,
  forgotChecking,
  forgotSubmitting,
  myForgotRequests,
  onCheckCompanyForRecovery,
  onSubmitRecoveryRequest,
  onResetRecoveryState,
}) => {
  const copy = ONBOARDING_COPY[language];
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [helpTab, setHelpTab] = useState<'recovery' | 'guide'>('recovery');
  const isPresetRole = (ONBOARDING_ROLES as readonly string[]).includes(role);
  const [customRoleMode, setCustomRoleMode] = useState<boolean>(
    () => !isPresetRole && role !== ''
  );

  const companyCodeId = useId();
  const companyCodeHelperId = useId();
  const companyCodeErrorId = useId();
  const roleSelectId = useId();
  const customRoleInputId = useId();
  const customRoleHelperId = useId();
  const customRoleErrorId = useId();
  const shiftSelectId = useId();
  const modalTitleId = useId();
  const recoveryCompanyId = useId();
  const recoveryNoteId = useId();

  const helpTriggerRef = useRef<HTMLButtonElement>(null);
  const modalCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!helpModalOpen) return;
    modalCloseRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setHelpModalOpen(false);
        helpTriggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [helpModalOpen]);

  const handleCloseHelp = () => {
    setHelpModalOpen(false);
    setTimeout(() => {
      helpTriggerRef.current?.focus();
    }, 0);
  };

  const describedByIds = [
    companyCodeHelperId,
    companyCodeError ? companyCodeErrorId : null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className="min-h-screen grid grid-cols-1 lg:grid-cols-[40%_60%]"
      style={{
        fontFamily: 'var(--font-body)',
        fontSize: 'var(--text-base)',
        lineHeight: 'var(--leading-body)',
      }}
    >
      {/* ===================================================================
          LEFT 40% — DARK CONTROL ROOM PANEL
          =================================================================== */}
      <aside
        data-theme="dark"
        className="flex flex-col justify-center px-6 py-8 sm:px-10 sm:py-12 lg:px-12 lg:py-12 border-b lg:border-b-0 lg:border-r"
        style={{
          backgroundColor: 'var(--bg)',
          color: 'var(--text)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="max-w-md space-y-6">
          <div
            className="font-bold tracking-tight"
            style={{
              fontFamily: 'var(--font-heading)',
              fontSize: 'var(--text-h1)',
              lineHeight: 'var(--leading-heading)',
              color: 'var(--text)',
            }}
          >
            {copy.brandWordmark}
          </div>

          <p
            className="max-w-sm"
            style={{
              fontSize: 'var(--text-base)',
              lineHeight: 'var(--leading-body)',
              color: 'var(--text-muted)',
            }}
          >
            {copy.socialProof}
          </p>
        </div>
      </aside>

      {/* ===================================================================
          RIGHT 60% — LIGHT PLANT FLOOR SURFACE
          =================================================================== */}
      <main
        data-theme="light"
        className="flex flex-col min-h-full px-5 py-6 sm:px-10 sm:py-8"
        style={{
          backgroundColor: 'var(--bg)',
          color: 'var(--text)',
        }}
      >
        {/* Top-Right Language Toggle */}
        <div className="flex justify-end w-full">
          <div
            role="group"
            aria-label={copy.languageToggleLabel}
            className="inline-flex items-center p-1 rounded-[6px] border"
            style={{
              backgroundColor: 'var(--surface-elevated)',
              borderColor: 'var(--border)',
            }}
          >
            <button
              type="button"
              aria-pressed={language === 'bn'}
              onClick={() => onChangeLanguage('bn')}
              className={`min-h-[44px] px-3.5 rounded-[4px] font-medium transition-colors cursor-pointer whitespace-nowrap ${FOCUS_RING_CLASS}`}
              style={{
                fontSize: 'var(--text-sm)',
                backgroundColor: language === 'bn' ? 'var(--surface)' : 'transparent',
                color: language === 'bn' ? 'var(--text)' : 'var(--text-muted)',
                border:
                  language === 'bn'
                    ? '1px solid var(--border)'
                    : '1px solid transparent',
              }}
            >
              বাংলা
            </button>
            <button
              type="button"
              aria-pressed={language === 'en'}
              onClick={() => onChangeLanguage('en')}
              className={`min-h-[44px] px-3.5 rounded-[4px] font-medium transition-colors cursor-pointer whitespace-nowrap ${FOCUS_RING_CLASS}`}
              style={{
                fontSize: 'var(--text-sm)',
                backgroundColor: language === 'en' ? 'var(--surface)' : 'transparent',
                color: language === 'en' ? 'var(--text)' : 'var(--text-muted)',
                border:
                  language === 'en'
                    ? '1px solid var(--border)'
                    : '1px solid transparent',
              }}
            >
              English
            </button>
          </div>
        </div>

        {/* Centered Sign-In Surface Card */}
        <div className="flex-1 flex items-center justify-center py-8 sm:py-12">
          <div className="w-full max-w-[440px]">
            <section
              aria-labelledby="maintex-onboarding-heading"
              className="rounded-[6px] border p-6 sm:p-8"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
                boxShadow: 'none',
              }}
            >
              <header className="mb-6 space-y-2">
                <h1
                  id="maintex-onboarding-heading"
                  className="font-bold tracking-tight"
                  style={{
                    fontFamily: 'var(--font-heading)',
                    fontSize: 'var(--text-h2)',
                    lineHeight: 'var(--leading-heading)',
                    color: 'var(--text)',
                  }}
                >
                  {copy.heading}
                </h1>
                <p
                  style={{
                    fontSize: 'var(--text-sm)',
                    lineHeight: 'var(--leading-body)',
                    color: 'var(--text-muted)',
                  }}
                >
                  {copy.subheading}
                </p>
              </header>

              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  onSubmitGoogle();
                }}
                className="space-y-5"
              >
                {/* Field 1: Company code (optional) */}
                <div>
                  <div className="flex items-baseline justify-between gap-2 mb-2">
                    <label
                      htmlFor={companyCodeId}
                      className="font-semibold"
                      style={{
                        fontSize: 'var(--text-label)',
                        color: 'var(--text)',
                      }}
                    >
                      {copy.companyCodeLabel}
                    </label>
                    <span
                      style={{
                        fontSize: 'var(--text-label)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {copy.companyCodeOptional}
                    </span>
                  </div>
                  <input
                    id={companyCodeId}
                    type="text"
                    autoComplete="organization"
                    value={companyCode}
                    onChange={(e) => {
                      onChangeCompanyCode(e.target.value);
                      onClearErrors();
                    }}
                    placeholder={copy.companyCodePlaceholder}
                    aria-describedby={describedByIds}
                    aria-invalid={Boolean(companyCodeError)}
                    className={`mono w-full min-h-[44px] px-3 rounded-[6px] border transition-colors ${FOCUS_RING_CLASS}`}
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: companyCodeError ? 'var(--critical)' : 'var(--border)',
                      color: 'var(--text)',
                      fontSize: 'var(--text-sm)',
                    }}
                  />
                  <p
                    id={companyCodeHelperId}
                    className="mt-1.5"
                    style={{
                      fontSize: 'var(--text-label)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {copy.companyCodeHelper}
                  </p>
                  {companyCodeError && (
                    <p
                      id={companyCodeErrorId}
                      role="alert"
                      className="mt-1.5 font-medium"
                      style={{
                        fontSize: 'var(--text-label)',
                        color: 'var(--critical)',
                      }}
                    >
                      {companyCodeError}
                    </p>
                  )}
                </div>

                {/* Field 2: Role (+ optional custom industry role input) + Shift */}
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor={roleSelectId}
                        className="block font-semibold mb-2"
                        style={{
                          fontSize: 'var(--text-label)',
                          color: 'var(--text)',
                        }}
                      >
                        {copy.roleLabel}
                      </label>
                      <select
                        id={roleSelectId}
                        value={customRoleMode || !isPresetRole ? CUSTOM_ROLE_SENTINEL : role}
                        onChange={(e) => {
                          const picked = e.target.value;
                          if (picked === CUSTOM_ROLE_SENTINEL) {
                            setCustomRoleMode(true);
                            onChangeRole(isPresetRole ? '' : role);
                          } else {
                            setCustomRoleMode(false);
                            onChangeRole(picked);
                          }
                          onClearErrors();
                        }}
                        className={`w-full min-h-[44px] px-3 rounded-[6px] border transition-colors cursor-pointer ${FOCUS_RING_CLASS}`}
                        style={{
                          backgroundColor: 'var(--surface)',
                          borderColor: 'var(--border)',
                          color: 'var(--text)',
                          fontSize: 'var(--text-sm)',
                        }}
                      >
                        {ONBOARDING_ROLES.map((roleOpt: PresetPlantRole) => (
                          <option key={roleOpt} value={roleOpt}>
                            {copy.roles[roleOpt]}
                          </option>
                        ))}
                        <option value={CUSTOM_ROLE_SENTINEL}>{copy.customRoleOption}</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor={shiftSelectId}
                        className="block font-semibold mb-2"
                        style={{
                          fontSize: 'var(--text-label)',
                          color: 'var(--text)',
                        }}
                      >
                        {copy.shiftLabel}
                      </label>
                      <select
                        id={shiftSelectId}
                        value={shift}
                        onChange={(e) => {
                          onChangeShift(e.target.value as OnboardingShift);
                          onClearErrors();
                        }}
                        className={`w-full min-h-[44px] px-3 rounded-[6px] border transition-colors cursor-pointer ${FOCUS_RING_CLASS}`}
                        style={{
                          backgroundColor: 'var(--surface)',
                          borderColor: 'var(--border)',
                          color: 'var(--text)',
                          fontSize: 'var(--text-sm)',
                        }}
                      >
                        {ONBOARDING_SHIFTS.map((shiftOpt) => (
                          <option key={shiftOpt} value={shiftOpt}>
                            {copy.shifts[shiftOpt]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {(customRoleMode || !isPresetRole) && (
                    <div>
                      <label
                        htmlFor={customRoleInputId}
                        className="block font-semibold mb-2"
                        style={{
                          fontSize: 'var(--text-label)',
                          color: 'var(--text)',
                        }}
                      >
                        {copy.customRoleLabel}
                      </label>
                      <input
                        id={customRoleInputId}
                        type="text"
                        maxLength={80}
                        value={isPresetRole ? '' : role}
                        onChange={(e) => {
                          onChangeRole(e.target.value);
                          onClearErrors();
                        }}
                        placeholder={copy.customRolePlaceholder}
                        aria-describedby={[
                          customRoleHelperId,
                          roleError ? customRoleErrorId : null,
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        aria-invalid={Boolean(roleError)}
                        className={`w-full min-h-[44px] px-3 rounded-[6px] border transition-colors ${FOCUS_RING_CLASS}`}
                        style={{
                          backgroundColor: 'var(--surface)',
                          borderColor: roleError ? 'var(--critical)' : 'var(--border)',
                          color: 'var(--text)',
                          fontSize: 'var(--text-sm)',
                        }}
                      />
                      <p
                        id={customRoleHelperId}
                        className="mt-1.5"
                        style={{
                          fontSize: 'var(--text-label)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {copy.customRoleHelper}
                      </p>
                      {roleError && (
                        <p
                          id={customRoleErrorId}
                          role="alert"
                          className="mt-1.5 font-medium"
                          style={{
                            fontSize: 'var(--text-label)',
                            color: 'var(--critical)',
                          }}
                        >
                          {roleError}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Field 3: Primary Google Action */}
                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={submitting}
                    className={`w-full min-h-[44px] px-4 rounded-[6px] font-semibold flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${FOCUS_RING_CLASS}`}
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: '#FFFFFF',
                      fontSize: 'var(--text-base)',
                    }}
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      className="shrink-0"
                    >
                      <path
                        fill="currentColor"
                        d="M21.35 11.1H12v2.98h5.35c-.47 2.48-2.61 3.92-5.35 3.92a6 6 0 1 1 0-12c1.49 0 2.84.55 3.88 1.46l2.19-2.19A9 9 0 1 0 12 21c4.97 0 9-3.58 9-9c0-.3-.03-.6-.07-.9Z"
                      />
                    </svg>
                    <span>
                      {submitting ? copy.signingIn : copy.continueWithGoogle}
                    </span>
                  </button>

                  {inlineError && (
                    <div
                      role="alert"
                      className="mt-3 p-3 rounded-[6px] border font-medium"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--critical)',
                        color: 'var(--critical)',
                        fontSize: 'var(--text-sm)',
                      }}
                    >
                      {inlineError}
                    </div>
                  )}
                </div>
              </form>
            </section>

            {/* Below Form: Need help signing in? */}
            <div className="mt-4 text-center">
              <button
                ref={helpTriggerRef}
                type="button"
                onClick={() => {
                  onResetRecoveryState();
                  setHelpTab('recovery');
                  setHelpModalOpen(true);
                }}
                className={`inline-flex items-center justify-center min-h-[44px] px-2 font-medium underline underline-offset-4 cursor-pointer rounded-[6px] ${FOCUS_RING_CLASS}`}
                style={{
                  color: 'var(--text-muted)',
                  fontSize: 'var(--text-sm)',
                }}
              >
                {copy.needHelpLink}
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* ===================================================================
          COMPACT HELP & CODE RECOVERY MODAL
          =================================================================== */}
      {helpModalOpen && (
        <div
          data-theme="light"
          role="dialog"
          aria-modal="true"
          aria-labelledby={modalTitleId}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(10, 11, 13, 0.72)' }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              handleCloseHelp();
            }
          }}
        >
          <div
            className="w-full max-w-[480px] rounded-[6px] border overflow-hidden flex flex-col max-h-[90vh]"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
              boxShadow: 'none',
            }}
          >
            <div
              className="px-5 py-4 border-b flex items-center justify-between gap-3"
              style={{ borderColor: 'var(--border)' }}
            >
              <h2
                id={modalTitleId}
                className="font-bold"
                style={{
                  fontFamily: 'var(--font-heading)',
                  fontSize: '20px',
                  lineHeight: 'var(--leading-heading)',
                  color: 'var(--text)',
                }}
              >
                {copy.helpModal.title}
              </h2>
              <button
                ref={modalCloseRef}
                type="button"
                onClick={handleCloseHelp}
                aria-label={copy.helpModal.closeLabel}
                className={`min-h-[44px] min-w-[44px] px-3 rounded-[6px] border font-medium cursor-pointer ${FOCUS_RING_CLASS}`}
                style={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  fontSize: 'var(--text-sm)',
                }}
              >
                {copy.helpModal.closeLabel}
              </button>
            </div>

            <div
              className="px-5 pt-3 border-b flex gap-2"
              style={{ borderColor: 'var(--border)' }}
              role="tablist"
            >
              <button
                type="button"
                role="tab"
                aria-selected={helpTab === 'recovery'}
                onClick={() => setHelpTab('recovery')}
                className={`min-h-[44px] px-3 pb-2 font-semibold border-b-2 transition-colors cursor-pointer ${FOCUS_RING_CLASS}`}
                style={{
                  borderColor:
                    helpTab === 'recovery' ? 'var(--accent)' : 'transparent',
                  color:
                    helpTab === 'recovery' ? 'var(--text)' : 'var(--text-muted)',
                  fontSize: 'var(--text-sm)',
                }}
              >
                {copy.helpModal.tabRecovery}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={helpTab === 'guide'}
                onClick={() => setHelpTab('guide')}
                className={`min-h-[44px] px-3 pb-2 font-semibold border-b-2 transition-colors cursor-pointer ${FOCUS_RING_CLASS}`}
                style={{
                  borderColor:
                    helpTab === 'guide' ? 'var(--accent)' : 'transparent',
                  color:
                    helpTab === 'guide' ? 'var(--text)' : 'var(--text-muted)',
                  fontSize: 'var(--text-sm)',
                }}
              >
                {copy.helpModal.tabGuide}
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {helpTab === 'recovery' ? (
                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor={recoveryCompanyId}
                      className="block font-semibold mb-1.5"
                      style={{
                        fontSize: 'var(--text-label)',
                        color: 'var(--text)',
                      }}
                    >
                      {copy.helpModal.companyNameLabel}
                    </label>
                    <input
                      id={recoveryCompanyId}
                      type="text"
                      value={forgotCompanyName}
                      onChange={(e) => onChangeForgotCompanyName(e.target.value)}
                      placeholder={copy.helpModal.companyNamePlaceholder}
                      className={`w-full min-h-[44px] px-3 rounded-[6px] border ${FOCUS_RING_CLASS}`}
                      style={{
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--border)',
                        color: 'var(--text)',
                        fontSize: 'var(--text-sm)',
                      }}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={recoveryNoteId}
                      className="block font-semibold mb-1.5"
                      style={{
                        fontSize: 'var(--text-label)',
                        color: 'var(--text)',
                      }}
                    >
                      {copy.helpModal.noteLabel}
                    </label>
                    <textarea
                      id={recoveryNoteId}
                      rows={2}
                      value={forgotNote}
                      onChange={(e) => onChangeForgotNote(e.target.value)}
                      placeholder={copy.helpModal.notePlaceholder}
                      className={`w-full px-3 py-2.5 rounded-[6px] border ${FOCUS_RING_CLASS}`}
                      style={{
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--border)',
                        color: 'var(--text)',
                        fontSize: 'var(--text-sm)',
                      }}
                    />
                  </div>

                  <button
                    type="button"
                    disabled={forgotChecking}
                    onClick={onCheckCompanyForRecovery}
                    className={`w-full min-h-[44px] px-4 rounded-[6px] font-semibold cursor-pointer disabled:opacity-60 ${FOCUS_RING_CLASS}`}
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: '#FFFFFF',
                      fontSize: 'var(--text-sm)',
                    }}
                  >
                    {forgotChecking
                      ? copy.helpModal.checkingCompany
                      : copy.helpModal.checkCompanyButton}
                  </button>

                  {forgotLookupError && (
                    <div
                      role="alert"
                      className="p-3 rounded-[6px] border"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--warning)',
                        color: 'var(--warning)',
                        fontSize: 'var(--text-sm)',
                      }}
                    >
                      {forgotLookupError}
                    </div>
                  )}

                  {forgotMatchedCompany && (
                    <div
                      className="p-4 rounded-[6px] border space-y-3"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--ok)',
                      }}
                    >
                      <div>
                        <div
                          className="font-semibold"
                          style={{
                            fontSize: 'var(--text-label)',
                            color: 'var(--ok)',
                          }}
                        >
                          {copy.helpModal.companyFoundTitle}
                        </div>
                        <div
                          className="font-bold mt-0.5"
                          style={{
                            fontSize: 'var(--text-base)',
                            color: 'var(--text)',
                          }}
                        >
                          {forgotMatchedCompany.companyName}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={forgotSubmitting}
                        onClick={onSubmitRecoveryRequest}
                        className={`w-full min-h-[44px] px-4 rounded-[6px] font-semibold cursor-pointer disabled:opacity-60 ${FOCUS_RING_CLASS}`}
                        style={{
                          backgroundColor: 'var(--ok)',
                          color: '#FFFFFF',
                          fontSize: 'var(--text-sm)',
                        }}
                      >
                        {forgotSubmitting
                          ? copy.helpModal.submittingRequest
                          : copy.helpModal.submitRequestButton}
                      </button>
                    </div>
                  )}

                  {forgotSuccessMsg && (
                    <div
                      role="status"
                      className="p-3 rounded-[6px] border font-medium"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--ok)',
                        color: 'var(--ok)',
                        fontSize: 'var(--text-sm)',
                      }}
                    >
                      {forgotSuccessMsg}
                    </div>
                  )}

                  {myForgotRequests.length > 0 && (
                    <div className="space-y-2 pt-2">
                      <div
                        className="font-semibold"
                        style={{
                          fontSize: 'var(--text-label)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {copy.helpModal.recentRequestsTitle}
                      </div>
                      <div className="space-y-2 max-h-40 overflow-y-auto">
                        {myForgotRequests.map((req) => (
                          <div
                            key={req.requestCode}
                            className="p-3 rounded-[6px] border space-y-1"
                            style={{
                              backgroundColor: 'var(--surface-elevated)',
                              borderColor: 'var(--border)',
                              fontSize: 'var(--text-label)',
                            }}
                          >
                            <div className="flex items-center justify-between gap-2 font-semibold">
                              <span className="truncate">{req.companyName}</span>
                              <span style={{ color: 'var(--accent)' }}>
                                {req.status}
                              </span>
                            </div>
                            <div
                              className="mono"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {req.requestCode}
                            </div>
                            {req.superAdminReply && (
                              <div
                                className="pt-1 font-medium"
                                style={{ color: 'var(--ok)' }}
                              >
                                {req.superAdminReply}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {copy.helpModal.guideItems.map((item) => (
                    <div
                      key={item.title}
                      className="p-3.5 rounded-[6px] border space-y-1"
                      style={{
                        backgroundColor: 'var(--surface-elevated)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <div
                        className="font-semibold"
                        style={{
                          fontSize: 'var(--text-sm)',
                          color: 'var(--text)',
                        }}
                      >
                        {item.title}
                      </div>
                      <p
                        style={{
                          fontSize: 'var(--text-label)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {item.body}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
