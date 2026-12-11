'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createHouseholdAction } from '@/lib/actions/household';

export function CreateHouseholdForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();

    if (trimmed.length < 2 || trimmed.length > 60) {
      setErrorMessage('Nama rumah tangga harus diisi antara 2 sampai 60 karakter.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    const result = await createHouseholdAction({ name: trimmed });
    if (!result.ok) {
      setErrorMessage(result.error ?? 'Gagal membuat rumah tangga.');
      setIsSubmitting(false);
      return;
    }

    router.replace('/');
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
      <div>
        <label
          htmlFor="household-name"
          className="block text-sm font-medium text-text-primary"
        >
          Nama Rumah Tangga
        </label>
        <input
          id="household-name"
          name="householdName"
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Contoh: Keluarga Budi & Sari"
          maxLength={60}
          required
          autoComplete="organization"
          className="mt-1.5 min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-secondary/70"
        />
        <p className="mt-1.5 text-xs text-text-secondary">
          Nama ini terlihat oleh pasangan atau anggota keluarga yang Anda undang.
        </p>
      </div>

      {errorMessage && (
        <p
          role="alert"
          className="rounded-[var(--radius-control)] border border-status-danger/30 bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#991B1B]"
        >
          {errorMessage}
        </p>
      )}

      <button
        type="submit"
        disabled={isSubmitting}
        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
      >
        {isSubmitting ? 'Menyiapkan rumah tangga...' : 'Buat Rumah Tangga'}
      </button>
    </form>
  );
}
