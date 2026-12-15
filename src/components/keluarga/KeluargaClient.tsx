'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import {
  createInvitationAction,
  deleteMyAccountAction,
  leaveHouseholdAction,
  revokeInvitationAction,
  signOutAction,
  transferOwnershipAction,
  updateHouseholdNameAction,
} from '@/lib/actions/household';
import { checkCanLeaveOrDelete, type HouseholdRole } from '@/lib/actions/household-rules';

export interface HouseholdMemberItem {
  id: string;
  userId: string;
  role: HouseholdRole;
  displayName: string | null;
  joinedAt: string;
}

export interface ActiveInvitationItem {
  id: string;
  token: string;
  expiresAt: string;
  createdAt: string;
}

interface KeluargaClientProps {
  householdId: string;
  householdName: string;
  currentUserId: string;
  currentRole: HouseholdRole;
  members: HouseholdMemberItem[];
  invitations: ActiveInvitationItem[];
}

function getInitials(name: string | null, fallbackIndex: number): string {
  if (!name || !name.trim()) {
    return `A${fallbackIndex + 1}`;
  }
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

function formatDateWib(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return '-';
  }
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(parsed);
}

type ActiveModal = 'none' | 'transfer' | 'leave' | 'delete';

const emptySubscribe = () => () => {};

export function KeluargaClient({
  householdName,
  currentUserId,
  currentRole,
  members,
  invitations,
}: KeluargaClientProps) {
  const router = useRouter();
  const origin = useSyncExternalStore(
    emptySubscribe,
    () => window.location.origin,
    () => '',
  );
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  // Rename household state
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(householdName);
  const [isSavingName, setIsSavingName] = useState(false);

  // Invitation state
  const [isCreatingInvite, setIsCreatingInvite] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

  // Ownership transfer state
  const otherMembers = members.filter((m) => m.userId !== currentUserId);
  const [selectedNewOwnerId, setSelectedNewOwnerId] = useState<string>(
    otherMembers[0]?.userId ?? '',
  );
  const effectiveSelectedNewOwnerId = otherMembers.some(
    (m) => m.userId === selectedNewOwnerId,
  )
    ? selectedNewOwnerId
    : (otherMembers[0]?.userId ?? '');
  const [isTransferring, setIsTransferring] = useState(false);

  // Leave & Delete modal state
  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isLeaving, setIsLeaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (activeModal === 'none') {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setActiveModal('none');
        setDeleteConfirmText('');
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeModal]);

  const isOwner = currentRole === 'owner';
  const leaveGuard = checkCanLeaveOrDelete({
    role: currentRole,
    memberCount: members.length,
  });

  async function handleSaveHouseholdName(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSavingName(true);
    setFeedback(null);

    const result = await updateHouseholdNameAction({ name: draftName });
    setIsSavingName(false);

    if (!result.ok) {
      setFeedback({ tone: 'error', message: result.error ?? 'Gagal mengubah nama.' });
      return;
    }

    setIsEditingName(false);
    setFeedback({ tone: 'success', message: 'Nama rumah tangga diperbarui.' });
    router.refresh();
  }

  async function handleCreateInvite() {
    setIsCreatingInvite(true);
    setFeedback(null);

    const result = await createInvitationAction();
    setIsCreatingInvite(false);

    if (!result.ok) {
      setFeedback({ tone: 'error', message: result.error ?? 'Gagal membuat undangan.' });
      return;
    }

    setFeedback({
      tone: 'success',
      message: 'Tautan undangan baru siap dibagikan (berlaku 7 hari, 1 kali pakai).',
    });
    router.refresh();
  }

  async function handleCopyInvite(inviteId: string, token: string) {
    const url = origin ? `${origin}/invite/${token}` : `/invite/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInviteId(inviteId);
      setTimeout(() => {
        setCopiedInviteId((prev) => (prev === inviteId ? null : prev));
      }, 2500);
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Gagal menyalin otomatis. Salin tautan langsung dari kotak undangan.',
      });
    }
  }

  async function handleRevokeInvite(inviteId: string) {
    setRevokingId(inviteId);
    setFeedback(null);

    const result = await revokeInvitationAction(inviteId);
    setRevokingId(null);

    if (!result.ok) {
      setFeedback({ tone: 'error', message: result.error ?? 'Gagal membatalkan undangan.' });
      return;
    }

    setFeedback({ tone: 'success', message: 'Tautan undangan dibatalkan.' });
    router.refresh();
  }

  async function handleConfirmTransfer() {
    if (!effectiveSelectedNewOwnerId) {
      return;
    }
    setIsTransferring(true);
    setFeedback(null);

    const result = await transferOwnershipAction(effectiveSelectedNewOwnerId);
    setIsTransferring(false);
    setActiveModal('none');

    if (!result.ok) {
      setFeedback({ tone: 'error', message: result.error ?? 'Gagal memindahkan kepemilikan.' });
      return;
    }

    setFeedback({
      tone: 'success',
      message: 'Peran Pemilik (Owner) berhasil dipindahkan.',
    });
    router.refresh();
  }

  async function handleConfirmLeave() {
    setIsLeaving(true);
    setFeedback(null);

    const result = await leaveHouseholdAction();
    if (!result.ok) {
      setIsLeaving(false);
      setActiveModal('none');
      setFeedback({ tone: 'error', message: result.error ?? 'Gagal keluar dari rumah tangga.' });
      return;
    }

    router.replace(result.redirectTo ?? '/onboarding/create-household');
    router.refresh();
  }

  async function handleConfirmDeleteAccount() {
    if (deleteConfirmText.trim().toUpperCase() !== 'HAPUS') {
      return;
    }
    setIsDeleting(true);
    setFeedback(null);

    const result = await deleteMyAccountAction();
    if (!result.ok) {
      setIsDeleting(false);
      setActiveModal('none');
      setDeleteConfirmText('');
      setFeedback({ tone: 'error', message: result.error ?? 'Gagal menghapus akun.' });
      return;
    }

    router.replace(result.redirectTo ?? '/login?deleted=1');
    router.refresh();
  }

  const selectedNewOwner = otherMembers.find(
    (m) => m.userId === effectiveSelectedNewOwnerId,
  );

  return (
    <AppShell
      title="Akun & Profil"
      subtitle={`${householdName} · Mode patungan & pengaturan`}
      headerAction={
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-xs font-semibold text-text-secondary transition-colors hover:border-accent/40 hover:text-accent"
          >
            ← Kembali
          </Link>
          <form action={signOutAction}>
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-xs font-semibold text-text-secondary transition-colors hover:border-status-danger/40 hover:text-status-danger"
            >
              Keluar
            </button>
          </form>
        </div>
      }
    >
      <div className="space-y-4">
        {feedback && (
          <div
            role={feedback.tone === 'error' ? 'alert' : 'status'}
            className={
              feedback.tone === 'error'
                ? 'rounded-[var(--radius-card)] border border-status-danger/30 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]'
                : 'rounded-[var(--radius-card)] border border-status-safe/30 bg-[#ECFDF5] px-4 py-3 text-xs font-medium text-[#065F46]'
            }
          >
            {feedback.message}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-6">
          <div className="space-y-4 lg:col-span-7">
        {/* Section 1: Household Summary & Members */}
        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-text-secondary">Rumah Tangga</p>
              <h2 className="mt-0.5 break-words text-xl font-bold tracking-[-0.015em] text-text-primary">
                {householdName}
              </h2>
            </div>
            <span className="shrink-0 rounded-full border border-border bg-canvas px-3 py-1 text-xs font-semibold text-text-secondary tabular-nums">
              {members.length} anggota
            </span>
          </div>

          {isOwner && !isEditingName && (
            <div className="mt-3">
              <button
                type="button"
                onClick={() => {
                  setDraftName(householdName);
                  setIsEditingName(true);
                }}
                className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border border-border bg-surface px-3.5 text-xs font-semibold text-text-primary transition-colors hover:bg-canvas"
              >
                Ubah Nama Rumah Tangga
              </button>
            </div>
          )}

          {isOwner && isEditingName && (
            <form onSubmit={handleSaveHouseholdName} className="mt-3 space-y-2.5">
              <label
                htmlFor="edit-household-name"
                className="block text-xs font-medium text-text-secondary"
              >
                Nama Rumah Tangga Baru
              </label>
              <input
                id="edit-household-name"
                type="text"
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                maxLength={60}
                required
                className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3.5 py-2 text-sm text-text-primary"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={isSavingName}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
                >
                  {isSavingName ? 'Menyimpan...' : 'Simpan'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingName(false)}
                  disabled={isSavingName}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-4 text-xs font-semibold text-text-secondary transition-colors hover:bg-canvas"
                >
                  Batal
                </button>
              </div>
            </form>
          )}

          <div className="mt-5 border-t border-border pt-4">
            <h2 className="text-sm font-semibold text-text-primary">Daftar Anggota</h2>
            <ul className="mt-3 divide-y divide-border">
              {members.map((member, index) => {
                const isSelf = member.userId === currentUserId;
                return (
                  <li
                    key={member.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        aria-hidden="true"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-canvas text-xs font-bold text-text-primary"
                      >
                        {getInitials(member.displayName, index)}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-text-primary">
                          {member.displayName || 'Anggota Keluarga'}{' '}
                          {isSelf && (
                            <span className="text-xs font-normal text-text-secondary">
                              (Anda)
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-text-secondary tabular-nums">
                          Bergabung {formatDateWib(member.joinedAt)}
                        </p>
                      </div>
                    </div>

                    <span
                      className={
                        member.role === 'owner'
                          ? 'shrink-0 rounded-full border border-status-safe/30 bg-[#ECFDF5] px-2.5 py-1 text-xs font-semibold text-[#065F46]'
                          : 'shrink-0 rounded-full border border-border bg-canvas px-2.5 py-1 text-xs font-medium text-text-secondary'
                      }
                    >
                      {member.role === 'owner' ? 'Pemilik' : 'Anggota'}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* Section 2: Invite Partner */}
        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5">
          <h2 className="text-base font-semibold text-text-primary">Undang Pasangan</h2>
          <p className="mt-1 text-xs leading-relaxed text-text-secondary">
            Buat tautan undangan untuk pasangan atau anggota keluarga. Tautan berlaku 7 hari dan hanya bisa digunakan satu kali.
          </p>

          <button
            type="button"
            onClick={handleCreateInvite}
            disabled={isCreatingInvite}
            className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
          >
            {isCreatingInvite ? 'Membuat tautan...' : 'Buat Tautan Undangan'}
          </button>

          {invitations.length === 0 ? (
            <p className="mt-4 rounded-[var(--radius-control)] border border-border bg-canvas px-3.5 py-3 text-xs text-text-secondary">
              Belum ada tautan undangan aktif saat ini.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {invitations.map((invite) => {
                const invitePath = `/invite/${invite.token}`;
                const fullUrl = origin ? `${origin}${invitePath}` : invitePath;
                return (
                  <li
                    key={invite.id}
                    className="rounded-[var(--radius-control)] border border-border bg-canvas p-3.5"
                  >
                    <p className="break-all font-mono text-xs text-text-primary">
                      {fullUrl}
                    </p>
                    <p className="mt-1.5 text-xs text-text-secondary tabular-nums">
                      Berlaku hingga {formatDateWib(invite.expiresAt)} WIB
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(invite.id, invite.token)}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-3 text-xs font-semibold text-text-primary transition-colors hover:bg-canvas"
                      >
                        {copiedInviteId === invite.id ? 'Tautan disalin' : 'Salin Tautan'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRevokeInvite(invite.id)}
                        disabled={revokingId === invite.id}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-control)] border border-status-danger/30 bg-surface px-3.5 text-xs font-semibold text-[#991B1B] transition-colors hover:bg-[#FEF2F2] disabled:opacity-60"
                      >
                        {revokingId === invite.id ? 'Membatalkan...' : 'Batalkan'}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
          </div>

          <div className="space-y-4 lg:col-span-5">
        {/* Section 3: Owner Transfer (when owner and other members exist) */}
        {isOwner && otherMembers.length > 0 && (
          <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5">
            <h2 className="text-base font-semibold text-text-primary">
              Pindahkan Peran Pemilik
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">
              Pilih anggota lain sebagai Pemilik (Owner) baru. Anda akan tetap berada di rumah tangga sebagai Anggota.
            </p>

            <fieldset className="mt-3 space-y-2">
              <legend className="sr-only">Pilih Pemilik Baru</legend>
              {otherMembers.map((member) => (
                <label
                  key={member.userId}
                  className="flex min-h-[44px] items-center gap-3 rounded-[var(--radius-control)] border border-border bg-canvas px-3.5 py-2.5 text-sm font-medium text-text-primary"
                >
                  <input
                    type="radio"
                    name="newOwner"
                    value={member.userId}
                    checked={effectiveSelectedNewOwnerId === member.userId}
                    onChange={() => setSelectedNewOwnerId(member.userId)}
                    className="h-4 w-4 accent-[#1E40AF]"
                  />
                  <span className="truncate">
                    {member.displayName || 'Anggota Keluarga'}
                  </span>
                </label>
              ))}
            </fieldset>

            <button
              type="button"
              onClick={() => setActiveModal('transfer')}
              disabled={!effectiveSelectedNewOwnerId}
              className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-text-primary transition-colors hover:bg-canvas disabled:opacity-60"
            >
              Pindahkan Kepemilikan
            </button>
          </section>
        )}

        {/* Section 4: Leave Household & Delete Account (F7) */}
        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5">
          <h2 className="text-base font-semibold text-text-primary">
            Keluar &amp; Hapus Akun
          </h2>

          {!leaveGuard.allowed ? (
            <div
              role="note"
              className="mt-3 rounded-[var(--radius-control)] border border-[#D97706] bg-[#FEF3C7] p-3.5 text-xs leading-relaxed text-[#92400E]"
            >
              <p className="font-semibold">Perlu pindah kepemilikan terlebih dahulu</p>
              <p className="mt-1">{leaveGuard.error}</p>
            </div>
          ) : (
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">
              {leaveGuard.action === 'delete_household'
                ? 'Karena Anda satu-satunya anggota, keluar dari rumah tangga atau menghapus akun akan menghapus seluruh data rumah tangga ini.'
                : 'Anda dapat keluar dari rumah tangga atau menghapus akun Anda. Data keuangan rumah tangga tetap tersimpan untuk anggota yang tersisa.'}
            </p>
          )}

          <div className="mt-4 flex flex-col gap-2.5">
            <button
              type="button"
              disabled={!leaveGuard.allowed}
              aria-disabled={!leaveGuard.allowed}
              onClick={() => setActiveModal('leave')}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-text-primary transition-colors hover:bg-canvas disabled:opacity-50"
            >
              Keluar dari Rumah Tangga
            </button>

            <button
              type="button"
              disabled={!leaveGuard.allowed}
              aria-disabled={!leaveGuard.allowed}
              onClick={() => {
                setDeleteConfirmText('');
                setActiveModal('delete');
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] border border-status-danger/40 bg-[#FEF2F2] px-4 py-2.5 text-sm font-semibold text-[#991B1B] transition-colors hover:bg-[#FEE2E2] disabled:opacity-50"
            >
              Hapus Akun Saya
            </button>
          </div>
        </section>
          </div>
        </div>
      </div>

      {/* Confirmation Dialogs */}
      {activeModal !== 'none' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="keluarga-modal-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
        >
          <div className="w-full max-w-md rounded-[var(--radius-card)] border border-border bg-surface p-5">
            {activeModal === 'transfer' && (
              <>
                <h2 id="keluarga-modal-title" className="text-base font-bold text-text-primary">
                  Pindahkan peran Pemilik?
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-text-secondary">
                  Peran Pemilik (Owner) akan diberikan kepada{' '}
                  <span className="font-semibold text-text-primary">
                    {selectedNewOwner?.displayName || 'anggota terpilih'}
                  </span>
                  . Setelah dipindahkan, Anda menjadi Anggota biasa.
                </p>
                <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
                  <button
                    type="button"
                    onClick={handleConfirmTransfer}
                    disabled={isTransferring}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
                  >
                    {isTransferring ? 'Memindahkan...' : 'Ya, Pindahkan'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveModal('none')}
                    disabled={isTransferring}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-canvas"
                  >
                    Batal
                  </button>
                </div>
              </>
            )}

            {activeModal === 'leave' && (
              <>
                <h2 id="keluarga-modal-title" className="text-base font-bold text-text-primary">
                  Keluar dari rumah tangga?
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-text-secondary">
                  {leaveGuard.action === 'delete_household'
                    ? 'Anda adalah anggota terakhir. Keluar sekarang akan menghapus seluruh data Cashflow, Dompet, Neraca, dan Transaksi rumah tangga ini secara permanen.'
                    : 'Anda akan keluar dari rumah tangga ini dan diarahkan untuk membuat atau bergabung ke rumah tangga baru.'}
                </p>
                <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
                  <button
                    type="button"
                    onClick={handleConfirmLeave}
                    disabled={isLeaving}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[var(--radius-control)] bg-status-danger px-4 text-sm font-semibold text-white transition-colors hover:bg-[#B91C1C] disabled:opacity-60"
                  >
                    {isLeaving ? 'Memproses...' : 'Ya, Keluar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveModal('none')}
                    disabled={isLeaving}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-canvas"
                  >
                    Batal
                  </button>
                </div>
              </>
            )}

            {activeModal === 'delete' && (
              <>
                <h2 id="keluarga-modal-title" className="text-base font-bold text-[#991B1B]">
                  Hapus akun secara permanen?
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-text-secondary">
                  {leaveGuard.action === 'delete_household'
                    ? 'Tindakan ini akan menghapus akun Anda beserta seluruh data rumah tangga secara permanen dan tidak bisa dibatalkan.'
                    : 'Akun Anda akan keluar dari rumah tangga ini dan dihapus. Data keuangan rumah tangga tetap tersimpan untuk anggota lain.'}
                </p>

                <div className="mt-4">
                  <label
                    htmlFor="confirm-delete-input"
                    className="block text-xs font-semibold text-text-primary"
                  >
                    Ketik HAPUS untuk konfirmasi
                  </label>
                  <input
                    id="confirm-delete-input"
                    type="text"
                    maxLength={20}
                    value={deleteConfirmText}
                    onChange={(event) => setDeleteConfirmText(event.target.value)}
                    placeholder="HAPUS"
                    autoComplete="off"
                    className="mt-1.5 min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3.5 py-2 text-sm text-text-primary"
                  />
                </div>

                <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
                  <button
                    type="button"
                    onClick={handleConfirmDeleteAccount}
                    disabled={isDeleting || deleteConfirmText.trim().toUpperCase() !== 'HAPUS'}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[var(--radius-control)] bg-status-danger px-4 text-sm font-semibold text-white transition-colors hover:bg-[#B91C1C] disabled:opacity-50"
                  >
                    {isDeleting ? 'Menghapus...' : 'Hapus Akun Permanen'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModal('none');
                      setDeleteConfirmText('');
                    }}
                    disabled={isDeleting}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-4 text-sm font-medium text-text-primary transition-colors hover:bg-canvas"
                  >
                    Batal
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
