import type { Metadata } from "next";
import Link from "next/link";
import ProbabilityLab from "@/features/simulation/ProbabilityLab";

export const metadata: Metadata = { title: "Conditional Probability Lab | LearnDNA AI" };

export default function ProbabilityLabPage() {
  return (
    <main id="main-content" className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
      <header className="max-w-3xl space-y-2">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">Conditional Probability Lab</h1>
        <p className="text-lg text-slate-800">
          See why P(A | B) only counts the outcomes where B happens, and why it differs from P(B | A).
        </p>
      </header>
      <ProbabilityLab titleAs="h2" />
      <p>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center text-blue-800 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        >
          Back to the start page
        </Link>
      </p>
    </main>
  );
}