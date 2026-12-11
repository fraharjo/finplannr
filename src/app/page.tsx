export default function Home() {
  return (
    <div className="min-h-screen bg-canvas text-text-primary">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 py-3">
          <span className="text-lg font-bold tracking-tight text-text-primary">
            FinPlannr
          </span>
          <span className="text-xs font-medium text-text-secondary">
            Keuangan Keluarga
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-md px-4 py-6">
        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5">
          <h1 className="text-xl font-bold text-text-primary">
            Siap merapikan keuangan keluarga
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-text-secondary">
            Pondasi aplikasi FinPlannr telah terpasang. Masuk dengan Google dan
            alur rumah tangga akan tersedia pada tahap berikutnya.
          </p>
        </section>
      </main>
    </div>
  );
}
