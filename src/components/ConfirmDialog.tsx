'use client';

import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import { Trash2, AlertTriangle, X, RotateCcw } from 'lucide-react';

export interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'default';
}

export interface PromptOptions extends ConfirmOptions {
  placeholder?: string;
  inputLabel?: string;
}

interface DialogState {
  mode: 'confirm' | 'prompt';
  options: PromptOptions;
  resolve: (value: boolean | string | null) => void;
}

interface ConfirmContextValue {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  prompt: (options: PromptOptions) => Promise<string | null>;
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

export function useConfirm(): ConfirmContextValue {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error('useConfirm must be used inside <ConfirmProvider>');
  }
  return ctx;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DialogState | null>(null);
  const [inputValue, setInputValue] = useState('');

  const close = useCallback((result: boolean | string | null) => {
    setState((prev) => {
      if (prev) prev.resolve(result);
      return null;
    });
    setInputValue('');
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setState({
        mode: 'confirm',
        options,
        resolve: (val) => resolve(Boolean(val)),
      });
    });
  }, []);

  const prompt = useCallback((options: PromptOptions) => {
    setInputValue('');
    return new Promise<string | null>((resolve) => {
      setState({
        mode: 'prompt',
        options,
        resolve: (val) => resolve(typeof val === 'string' ? val : null),
      });
    });
  }, []);

  useEffect(() => {
    if (!state) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') close(state?.mode === 'prompt' ? null : false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, close]);

  const tone = state?.options.tone ?? 'danger';
  const Icon = tone === 'danger' ? Trash2 : tone === 'warning' ? RotateCcw : AlertTriangle;
  const iconBg =
    tone === 'danger'
      ? 'bg-rose-50 text-rose-600 border-rose-200'
      : tone === 'warning'
      ? 'bg-amber-50 text-amber-600 border-amber-200'
      : 'bg-flasho-50 text-flasho-600 border-flasho-200';
  const btnCls =
    tone === 'danger'
      ? 'bg-rose-600 hover:bg-rose-700 text-white'
      : tone === 'warning'
      ? 'bg-amber-600 hover:bg-amber-700 text-white'
      : 'bg-flasho-600 hover:bg-flasho-700 text-white';

  return (
    <ConfirmContext.Provider value={{ confirm, prompt }}>
      {children}

      {state && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[#1a1a2e]/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="flasho-confirm-title"
          onClick={() => close(state.mode === 'prompt' ? null : false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${iconBg}`}
              >
                <Icon className="h-5 w-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <h3
                    id="flasho-confirm-title"
                    className="text-base font-semibold text-[#1a1a2e] leading-snug"
                  >
                    {state.options.title}
                  </h3>
                  <button
                    type="button"
                    onClick={() => close(state.mode === 'prompt' ? null : false)}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 -mt-1 -mr-1"
                    aria-label="Close dialog"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  {state.options.description}
                </p>

                {state.mode === 'prompt' && (
                  <div className="mt-3.5">
                    {state.options.inputLabel && (
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {state.options.inputLabel}
                      </label>
                    )}
                    <input
                      type="text"
                      autoFocus
                      value={inputValue}
                      onChange={(e) => setInputValue(e.target.value)}
                      placeholder={state.options.placeholder ?? 'Enter reason…'}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && inputValue.trim()) {
                          close(inputValue.trim());
                        }
                      }}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-[#1a1a2e]"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => close(state.mode === 'prompt' ? null : false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                {state.options.cancelLabel ?? 'Cancel'}
              </button>
              <button
                type="button"
                disabled={state.mode === 'prompt' && !inputValue.trim()}
                onClick={() => close(state.mode === 'prompt' ? inputValue.trim() : true)}
                className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 ${btnCls}`}
              >
                {state.options.confirmLabel ?? 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
