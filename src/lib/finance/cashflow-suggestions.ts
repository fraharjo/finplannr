import {
  isOneTimeEntryName,
  normalizeEntryName,
} from '@/lib/actions/entries-rules';

export interface PosTemplateItem {
  name: string;
  isMortgage?: boolean;
  isOneTime?: boolean;
}

export interface CategoryPosSpec {
  defaultItems: readonly PosTemplateItem[];
  frequentChips: readonly PosTemplateItem[];
  searchPool: readonly PosTemplateItem[];
}

export type HouseholdSubGroup =
  | 'Dapur'
  | 'Tagihan'
  | 'Transportasi'
  | 'Lainnya';

export const CHILDREN_PETS_STARTERS: Record<'anak' | 'hewan', readonly PosTemplateItem[]> = {
  anak: [
    { name: 'Uang Sekolah' },
    { name: 'Jajan' },
    { name: 'Kesehatan' },
  ],
  hewan: [
    { name: 'Makanan Hewan' },
    { name: 'Dokter Hewan' },
    { name: 'Grooming & Pasir' },
  ],
};

const CATEGORY_POS_SPECS: Record<string, CategoryPosSpec> = {
  income: {
    defaultItems: [
      { name: 'Gaji Utama' },
      { name: 'Penghasilan Tambahan' },
    ],
    frequentChips: [
      { name: 'Bonus', isOneTime: true },
      { name: 'THR', isOneTime: true },
      { name: 'Freelance' },
      { name: 'Usaha' },
    ],
    searchPool: [
      { name: 'Bonus', isOneTime: true },
      { name: 'THR', isOneTime: true },
      { name: 'Freelance' },
      { name: 'Usaha' },
      { name: 'Sewa Properti' },
      { name: 'Dividen' },
      { name: 'Gaji Utama' },
      { name: 'Penghasilan Tambahan' },
    ],
  },
  household: {
    defaultItems: [
      { name: 'Makan & Belanja Dapur' },
      { name: 'Transportasi' },
      { name: 'Listrik' },
      { name: 'Air' },
      { name: 'Internet & Pulsa' },
    ],
    frequentChips: [
      { name: 'Gas' },
      { name: 'Laundry' },
      { name: 'Iuran Kebersihan/Keamanan' },
      { name: 'ART' },
    ],
    searchPool: [
      { name: 'Makan & Belanja Dapur' },
      { name: 'Transportasi' },
      { name: 'Listrik' },
      { name: 'Air/PAM' },
      { name: 'Internet & Pulsa' },
      { name: 'Gas' },
      { name: 'Laundry' },
      { name: 'Iuran Kebersihan/Keamanan' },
      { name: 'ART' },
      { name: 'Bensin' },
      { name: 'Tol' },
      { name: 'Parkir' },
      { name: 'Kendaraan Umum' },
      { name: 'Perawatan Kendaraan' },
    ],
  },
  savings: {
    defaultItems: [
      { name: 'Dana Darurat' },
      { name: 'Tabungan/Investasi' },
    ],
    frequentChips: [
      { name: 'Deposito' },
      { name: 'Saham' },
      { name: 'Pendidikan Anak' },
      { name: 'Rumah/Kendaraan' },
    ],
    searchPool: [
      { name: 'Dana Darurat' },
      { name: 'Tabungan' },
      { name: 'Reksadana' },
      { name: 'Deposito' },
      { name: 'Saham' },
      { name: 'Pendidikan Anak' },
      { name: 'Rumah/Kendaraan' },
      { name: 'Emas' },
      { name: 'Obligasi/SBN' },
    ],
  },
  insurance: {
    defaultItems: [
      { name: 'BPJS/Asuransi Kesehatan' },
    ],
    frequentChips: [
      { name: 'Asuransi Jiwa' },
      { name: 'Asuransi Kendaraan' },
      { name: 'Asuransi Rumah' },
      { name: 'Asuransi Kecelakaan' },
    ],
    searchPool: [
      { name: 'BPJS Kesehatan' },
      { name: 'Asuransi Kesehatan' },
      { name: 'Asuransi Jiwa' },
      { name: 'Asuransi Kendaraan' },
      { name: 'Asuransi Rumah' },
      { name: 'Asuransi Kecelakaan' },
    ],
  },
  children_pets: {
    defaultItems: [],
    frequentChips: [
      { name: 'Uang Sekolah' },
      { name: 'Jajan' },
      { name: 'Les' },
      { name: 'Antar Jemput' },
      { name: 'Pakaian' },
    ],
    searchPool: [
      { name: 'Uang Sekolah' },
      { name: 'Jajan' },
      { name: 'Kesehatan' },
      { name: 'Les' },
      { name: 'Antar Jemput' },
      { name: 'Pakaian' },
      { name: 'Susu' },
      { name: 'Pampers' },
    ],
  },
  pets: {
    defaultItems: [],
    frequentChips: [
      { name: 'Makanan Hewan' },
      { name: 'Dokter Hewan' },
      { name: 'Grooming & Pasir' },
    ],
    searchPool: [
      { name: 'Makanan Hewan' },
      { name: 'Dokter Hewan' },
      { name: 'Grooming & Pasir' },
      { name: 'Vitamin & Vaksin' },
    ],
  },
  social: {
    defaultItems: [
      { name: 'Bantuan Orang Tua' },
      { name: 'Zakat/Sedekah' },
    ],
    frequentChips: [
      { name: 'Bantuan Saudara' },
      { name: 'Arisan' },
      { name: 'Hadiah' },
    ],
    searchPool: [
      { name: 'Bantuan Orang Tua' },
      { name: 'Sedekah/Zakat/Perpuluhan' },
      { name: 'Bantuan Saudara' },
      { name: 'Arisan' },
      { name: 'Hadiah' },
    ],
  },
  lifestyle: {
    defaultItems: [
      { name: 'Hiburan & Langganan' },
    ],
    frequentChips: [
      { name: 'Fashion' },
      { name: 'Gym' },
      { name: 'Skincare' },
      { name: 'Salon' },
    ],
    searchPool: [
      { name: 'Handphone' },
      { name: 'Hiburan & Langganan' },
      { name: 'Hobi' },
      { name: 'Fashion' },
      { name: 'Gym' },
      { name: 'Skincare' },
      { name: 'Salon' },
      { name: 'Liburan' },
    ],
  },
  debt_installment: {
    defaultItems: [
      { name: 'Sewa/Kos atau KPR', isMortgage: true },
      { name: 'Cicilan Kendaraan' },
      { name: 'Kartu Kredit/Paylater' },
    ],
    frequentChips: [
      { name: 'KTA' },
      { name: 'Gadget' },
      { name: 'Pendidikan' },
    ],
    searchPool: [
      { name: 'Rumah/Apartemen (KPR)', isMortgage: true },
      { name: 'Kendaraan' },
      { name: 'Kartu Kredit/Paylater' },
      { name: 'KTA' },
      { name: 'Gadget' },
      { name: 'Pendidikan' },
      { name: 'Renovasi Rumah' },
      { name: 'Pinjaman Online' },
    ],
  },
  asset_liquid: {
    defaultItems: [
      { name: 'Kas Tunai' },
      { name: 'Rekening Bank' },
      { name: 'E-Wallet' },
    ],
    frequentChips: [
      { name: 'Dana Darurat' },
      { name: 'Deposito Jangka Pendek' },
    ],
    searchPool: [
      { name: 'Kas Tunai' },
      { name: 'Rekening Bank' },
      { name: 'E-Wallet' },
      { name: 'Dana Darurat' },
      { name: 'Deposito Jangka Pendek' },
    ],
  },
  asset_invest: {
    defaultItems: [
      { name: 'Reksadana' },
      { name: 'Saham' },
      { name: 'Emas' },
      { name: 'Deposito' },
    ],
    frequentChips: [
      { name: 'Obligasi/SBN' },
      { name: 'Kripto' },
      { name: 'P2P' },
      { name: 'Unit Link' },
    ],
    searchPool: [
      { name: 'Reksadana' },
      { name: 'Saham' },
      { name: 'Emas' },
      { name: 'Deposito' },
      { name: 'Obligasi/SBN' },
      { name: 'Kripto' },
      { name: 'P2P' },
      { name: 'Unit Link' },
    ],
  },
  asset_nonliquid: {
    defaultItems: [
      { name: 'Rumah/Apartemen' },
      { name: 'Kendaraan' },
    ],
    frequentChips: [
      { name: 'Tanah' },
      { name: 'Perhiasan' },
      { name: 'Elektronik' },
      { name: 'BPJS JHT' },
      { name: 'DPLK' },
    ],
    searchPool: [
      { name: 'Rumah/Apartemen' },
      { name: 'Kendaraan' },
      { name: 'Tanah' },
      { name: 'Perhiasan' },
      { name: 'Elektronik' },
      { name: 'BPJS JHT' },
      { name: 'DPLK' },
    ],
  },
  debt_short: {
    defaultItems: [
      { name: 'Kartu Kredit' },
      { name: 'Paylater' },
    ],
    frequentChips: [
      { name: 'Pinjaman Online' },
      { name: 'Pinjaman Teman/Keluarga' },
    ],
    searchPool: [
      { name: 'Kartu Kredit' },
      { name: 'Paylater' },
      { name: 'Pinjaman Online' },
      { name: 'Pinjaman Teman/Keluarga' },
    ],
  },
  debt_long: {
    defaultItems: [
      { name: 'KPR' },
      { name: 'Kredit Kendaraan' },
    ],
    frequentChips: [
      { name: 'KTA' },
      { name: 'Pinjaman Pendidikan' },
    ],
    searchPool: [
      { name: 'KPR' },
      { name: 'Kredit Kendaraan' },
      { name: 'KTA' },
      { name: 'Pinjaman Pendidikan' },
    ],
  },
};

export function getCategoryPosSpec(groupKey: string): CategoryPosSpec {
  return (
    CATEGORY_POS_SPECS[groupKey] ?? {
      defaultItems: [],
      frequentChips: [],
      searchPool: [],
    }
  );
}

/**
 * Matches query against the beginning of any word in candidate name (case-insensitive),
 * including words inside parentheses or separated by slashes like "(KPR)".
 */
export function matchesWordPrefix(candidateName: string, rawQuery: string): boolean {
  const query = normalizeEntryName(rawQuery);
  if (query.length < 2) {
    return false;
  }

  const tokens = normalizeEntryName(candidateName)
    .split(/[\s/(),.&-]+/)
    .filter(Boolean);

  return tokens.some((token) => token.startsWith(query));
}

export interface SearchPosResult {
  suggestions: PosTemplateItem[];
  canCreateCustom: boolean;
}

/**
 * Computes search suggestions (>= 2 chars, word-prefix match, excluding existing pos)
 * and whether "+ Buat pos" should be offered.
 */
export function searchPosSuggestions(params: {
  groupKey: string;
  query: string;
  existingNames: ReadonlyArray<string>;
  historicalNames?: ReadonlyArray<string>;
}): SearchPosResult {
  const trimmed = params.query.trim();
  if (trimmed.length < 2) {
    return { suggestions: [], canCreateCustom: false };
  }

  const existingSet = new Set(params.existingNames.map(normalizeEntryName));
  const spec = getCategoryPosSpec(params.groupKey);

  const combinedPool: PosTemplateItem[] = [...spec.searchPool];
  const seenInPool = new Set(combinedPool.map((item) => normalizeEntryName(item.name)));

  for (const hist of params.historicalNames ?? []) {
    const norm = normalizeEntryName(hist);
    if (!norm || seenInPool.has(norm)) continue;
    seenInPool.add(norm);
    combinedPool.push({
      name: hist,
      isOneTime: isOneTimeEntryName(hist),
    });
  }

  const suggestions = combinedPool.filter(
    (item) =>
      !existingSet.has(normalizeEntryName(item.name)) &&
      matchesWordPrefix(item.name, trimmed),
  );

  const normalizedQuery = normalizeEntryName(trimmed);
  const exactExistsInActive = existingSet.has(normalizedQuery);
  const exactExistsInSuggestions = suggestions.some(
    (item) => normalizeEntryName(item.name) === normalizedQuery,
  );

  return {
    suggestions,
    canCreateCustom: !exactExistsInActive && !exactExistsInSuggestions,
  };
}

/**
 * Returns "Sering dipakai" chips excluding any pos already active in the category.
 */
export function getFrequentChips(
  groupKey: string,
  existingNames: ReadonlyArray<string>,
): PosTemplateItem[] {
  const existingSet = new Set(existingNames.map(normalizeEntryName));
  return getCategoryPosSpec(groupKey).frequentChips.filter(
    (item) => !existingSet.has(normalizeEntryName(item.name)),
  );
}

/**
 * Groups Household items into Dapur, Tagihan, Transportasi, or Lainnya when > 8 pos exist.
 */
export function classifyHouseholdSubGroup(name: string): HouseholdSubGroup {
  const n = normalizeEntryName(name);
  if (
    n.includes('makan') ||
    n.includes('dapur') ||
    n.includes('minum') ||
    n.includes('gas') ||
    n.includes('belanja')
  ) {
    return 'Dapur';
  }
  if (
    n.includes('listrik') ||
    n.includes('air') ||
    n.includes('pam') ||
    n.includes('internet') ||
    n.includes('pulsa') ||
    n.includes('wifi') ||
    n.includes('tv') ||
    n.includes('telepon') ||
    n.includes('iuran')
  ) {
    return 'Tagihan';
  }
  if (
    n.includes('transport') ||
    n.includes('bensin') ||
    n.includes('tol') ||
    n.includes('parkir') ||
    n.includes('kendaraan')
  ) {
    return 'Transportasi';
  }
  return 'Lainnya';
}
