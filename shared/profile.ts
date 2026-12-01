// The only demographic values the app accepts, shared by the web form and the API.

export const AGE_RANGES = [
  { id: 'under_20', label: 'ต่ำกว่า 20 ปี' },
  { id: '20_29', label: '20 – 29 ปี' },
  { id: '30_39', label: '30 – 39 ปี' },
  { id: '40_49', label: '40 – 49 ปี' },
  { id: '50_59', label: '50 – 59 ปี' },
  { id: '60_plus', label: '60 ปีขึ้นไป' }
] as const;

export const GENDERS = [
  { id: 'male', label: 'ชาย' },
  { id: 'female', label: 'หญิง' },
  { id: 'other', label: 'อื่น ๆ' },
  { id: 'prefer_not_to_say', label: 'ไม่ประสงค์ระบุ' }
] as const;

export type AgeRange = (typeof AGE_RANGES)[number]['id'];
export type Gender = (typeof GENDERS)[number]['id'];

export const isAgeRange = (v: unknown): v is AgeRange => AGE_RANGES.some((a) => a.id === v);
export const isGender = (v: unknown): v is Gender => GENDERS.some((g) => g.id === v);
