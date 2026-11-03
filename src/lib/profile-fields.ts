/** 年龄区间选项（onboarding / profile 共用） */
export const AGE_OPTIONS = ["18-24", "25-34", "35-44", "45+"] as const;

export type AgeRange = (typeof AGE_OPTIONS)[number];

export type ProfileEditField = "name" | "work" | "age";
