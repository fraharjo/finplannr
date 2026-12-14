'use client';

/**
 * Triggers browser print dialog so users can save the Resume page as a clean PDF.
 */
export function PrintResumeButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="print:hidden inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1E338C]"
    >
      Simpan PDF / Cetak
    </button>
  );
}
