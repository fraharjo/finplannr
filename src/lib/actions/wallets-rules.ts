export type WalletType = 'cash' | 'bank' | 'ewallet';
export type OwnershipScope = 'shared' | 'personal';

export const WALLET_SCOPE_LABELS: Record<OwnershipScope, string> = {
  shared: 'Bersama',
  personal: 'Pribadi',
};

export const WALLET_SCOPE_HINTS: Record<OwnershipScope, string> = {
  shared: 'Untuk kebutuhan bersama. Tetap terlihat oleh anggota keluarga.',
  personal: 'Ditandai milik pribadi. Tetap terlihat oleh anggota keluarga.',
};

export interface WalletDTO {
  id: string;
  householdId: string;
  name: string;
  type: WalletType;
  balance: number;
  version: number;
  updatedAt: string;
  scope?: OwnershipScope;
  ownerUserId?: string | null;
}

export const WALLET_TYPE_LABELS: Record<WalletType, string> = {
  cash: 'Kas Tunai',
  bank: 'Rekening Bank',
  ewallet: 'E-Wallet',
};

export function isValidWalletType(value: string): value is WalletType {
  return value === 'cash' || value === 'bank' || value === 'ewallet';
}

export function cleanWalletName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export function normalizeWalletName(name: string): string {
  return cleanWalletName(name).toLocaleLowerCase('id-ID');
}

export function hasDuplicateWalletName(
  wallets: ReadonlyArray<{ id: string; name: string }>,
  candidateName: string,
  excludeWalletId?: string,
): boolean {
  const target = normalizeWalletName(candidateName);
  if (!target) {
    return false;
  }
  return wallets.some((wallet) => {
    if (excludeWalletId && wallet.id === excludeWalletId) {
      return false;
    }
    return normalizeWalletName(wallet.name) === target;
  });
}
