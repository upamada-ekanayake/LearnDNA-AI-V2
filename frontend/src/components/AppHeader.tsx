"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CloseIcon, HomeIcon, MenuIcon, UsersIcon } from "@/components/icons";
import { BrandMark, Wordmark } from "@/components/kit/Logo";
import Progress from "@/components/kit/Progress";
import { TAGLINE } from "@/lib/copy";

/** The current guided step (1-based), set by StepHeader so the shell can show where the learner is. */
const StepContext = createContext<{ step: number; setStep: (n: number) => void }>({ step: 0, setStep: () => {} });

export function AppShellProvider({ children }: { children: ReactNode }) {
  const [step, setStep] = useState(0);
  return <StepContext.Provider value={{ step, setStep }}>{children}</StepContext.Provider>;
}

/** Called by StepHeader. Clears the step when the learner leaves the guided flow. */
export function useReportStep(current: number) {
  const { setStep } = useContext(StepContext);
  useEffect(() => {
    setStep(current);
    return () => setStep(0);
  }, [current, setStep]);
}

const JOURNEY: Array<{ label: string; steps: number[] }> = [
  { label: "Material", steps: [1] },
  { label: "Knowledge map", steps: [2, 3] },
  { label: "Learn", steps: [4] },
  { label: "Diagnose", steps: [5, 6, 7] },
  { label: "My progress", steps: [8, 9] },
];
const TOTAL_STEPS = 9;

const LINK =
  "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 font-medium text-slate-800 transition-colors hover:bg-brand-50 hover:text-brand-900 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-700 aria-[current=page]:bg-brand-100 aria-[current=page]:font-semibold aria-[current=page]:text-brand-900";

export default function AppHeader() {
  const { step } = useContext(StepContext);
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [pathname]);
  const current = (href: string) => (pathname === href ? ({ "aria-current": "page" } as const) : {});
  const activeJourney = JOURNEY.find((j) => j.steps.includes(step));
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape" && open) {
      setOpen(false);
      buttonRef.current?.focus();
    }
  }
  return (
    <header
      onKeyDown={onKeyDown}
      className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur lg:fixed lg:inset-y-0 lg:left-0 lg:w-64 lg:overflow-y-auto lg:border-b-0 lg:border-r"
    >
      <div className="px-3 py-2 sm:px-5 lg:px-4 lg:py-5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-700"
            >
              <BrandMark />
              <Wordmark />
              <span className="sr-only"> home</span>
            </Link>
            <p className="m-0 hidden text-sm leading-snug text-slate-700 lg:block">{TAGLINE}</p>
          </div>
          <button
            ref={buttonRef}
            type="button"
            aria-expanded={open}
            aria-controls="site-menu"
            onClick={() => setOpen((o) => !o)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-slate-400 bg-white px-3 font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-700 lg:hidden"
          >
            {open ? <CloseIcon /> : <MenuIcon />}
            <span>Menu</span>
          </button>
        </div>
        <div id="site-menu" className={open ? "block" : "hidden lg:block"}>
          <nav aria-label="Main" className="mt-3 lg:mt-6">
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              <li>
                <Link href="/" {...current("/")} onClick={() => setOpen(false)} className={LINK}>
                  <HomeIcon />
                  Overview
                </Link>
              </li>
              <li>
                <Link href="/demo" {...current("/demo")} onClick={() => setOpen(false)} className={LINK}>
                  <UsersIcon />
                  Two-student demo
                </Link>
              </li>
            </ul>
          </nav>
          {step > 0 ? (
            <nav aria-label="Your journey" className="mt-4 rounded-xl border border-brand-200 bg-brand-50 p-3 lg:mt-6">
              <p className="m-0 text-sm font-semibold text-brand-900">Your journey</p>
              <p data-testid="current-activity" className="m-0 mt-1 text-base font-bold text-slate-900">
                {activeJourney?.label ?? ""}
              </p>
              <Progress value={step} max={TOTAL_STEPS} label="Journey progress" className="mt-2" />
              <ol className="m-0 mt-3 list-none space-y-1 p-0">
                {JOURNEY.map((j) => {
                  const here = j.steps.includes(step);
                  const done = j.steps.every((s) => s < step);
                  return (
                    <li
                      key={j.label}
                      {...(here ? { "aria-current": "step" as const } : {})}
                      className={`flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm ${
                        here ? "bg-brand-700 font-semibold text-white" : "text-slate-900"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          here ? "bg-white text-brand-800" : done ? "bg-success-700 text-white" : "border border-slate-500 text-slate-700"
                        }`}
                      >
                        {done ? "\u2713" : ""}
                      </span>
                      <span>{j.label}</span>
                      {done ? <span className="sr-only">(done)</span> : null}
                    </li>
                  );
                })}
              </ol>
            </nav>
          ) : null}
        </div>
      </div>
    </header>
  );
}
