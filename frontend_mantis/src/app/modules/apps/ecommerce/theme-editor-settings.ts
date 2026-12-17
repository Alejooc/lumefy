export type SectionDesignWidth = 'theme' | 'narrow' | 'wide' | 'full';
export type SectionDesignBackground = 'theme' | 'surface' | 'primary' | 'accent' | 'custom';
export type SectionDesignText = 'theme' | 'inverse' | 'custom';
export type SectionDesignShadow = 'none' | 'soft' | 'lifted';
export type CustomEmbedMaxWidth = 'narrow' | 'content' | 'wide' | 'full';
export type CustomEmbedAlignment = 'left' | 'center' | 'right';

export function designWidth(value: unknown): SectionDesignWidth {
  return value === 'narrow' || value === 'wide' || value === 'full' ? value : 'theme';
}

export function designBackground(value: unknown): SectionDesignBackground {
  return value === 'surface' || value === 'primary' || value === 'accent' || value === 'custom' ? value : 'theme';
}

export function designText(value: unknown): SectionDesignText {
  return value === 'inverse' || value === 'custom' ? value : 'theme';
}

export function designShadow(value: unknown): SectionDesignShadow {
  return value === 'soft' || value === 'lifted' ? value : 'none';
}

export function designColor(value: unknown, fallback: string, uppercase = false): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? (uppercase ? value.toUpperCase() : value) : fallback;
}

export function designRadius(value: unknown): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(0, Math.min(64, numeric)) : 16;
}

export function embedHeight(value: unknown): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(240, Math.min(900, numeric)) : 420;
}

export function embedWidth(value: unknown): CustomEmbedMaxWidth {
  return value === 'narrow' || value === 'wide' || value === 'full' ? value : 'content';
}

export function embedAlignment(value: unknown): CustomEmbedAlignment {
  return value === 'left' || value === 'right' ? value : 'center';
}
