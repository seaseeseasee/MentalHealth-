// The only profile values the app accepts, shared by the web form and the API.
// Sex options are the ones the app already offered (ชาย / หญิง / ไม่ระบุ).

export const AGE_RANGES = [
  { id: 'under20', label: 'ต่ำกว่า 20 ปี' },
  { id: '20-29', label: '20 – 29 ปี' },
  { id: '30-39', label: '30 – 39 ปี' },
  { id: '40-49', label: '40 – 49 ปี' },
  { id: '50-59', label: '50 – 59 ปี' },
  { id: '60plus', label: '60 ปีขึ้นไป' }
] as const;

export const GENDERS = [
  { id: 'female', label: 'หญิง' },
  { id: 'male', label: 'ชาย' },
  { id: 'unspecified', label: 'ไม่ระบุ' }
] as const;

export type AgeRange = (typeof AGE_RANGES)[number]['id'];
export type Gender = (typeof GENDERS)[number]['id'];

export const isAgeRange = (v: unknown): v is AgeRange => AGE_RANGES.some((a) => a.id === v);
export const isGender = (v: unknown): v is Gender => GENDERS.some((g) => g.id === v);
