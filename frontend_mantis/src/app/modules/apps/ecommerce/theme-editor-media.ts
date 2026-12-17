export type VisualMediaTarget =
  | 'branding_logo'
  | 'branding_mobile_logo'
  | 'branding_favicon'
  | 'hero'
  | 'hero_promo'
  | `hero_slide:${number}`
  | `feature:${number}`
  | 'countdown_background'
  | 'countdown_product'
  | 'newsletter_background'
  | `banner:${number}`
  | `testimonial:${number}`;

export interface VisualMediaTargetHandlers {
  brandingLogo(url: string): void;
  brandingMobileLogo(url: string): void;
  brandingFavicon(url: string): void;
  hero(url: string): void;
  heroPromo(url: string): void;
  heroSlide(index: number, url: string): void;
  feature(index: number, url: string): void;
  banner(index: number, url: string): void;
  countdownBackground(url: string): void;
  countdownProduct(url: string): void;
  newsletterBackground(url: string): void;
  testimonial(index: number, url: string): void;
}

export interface PreviewableMediaAsset {
  id: string;
  url: string;
}

export function brandingMediaPreviewUrl<T extends PreviewableMediaAsset>(
  value: string | null | undefined,
  assets: T[],
  previewAsset: (asset: T) => string,
): string {
  const normalized = (value || '').trim();
  if (!normalized) return '';

  const matchingAsset = assets.find((asset) => asset.url.trim() === normalized);
  if (matchingAsset) return previewAsset(matchingAsset);

  if (/^(https?:\/\/|data:image\/)/i.test(normalized)) return normalized;
  return '';
}

export function applyVisualMediaTarget(
  target: VisualMediaTarget,
  url: string,
  handlers: VisualMediaTargetHandlers,
): void {
  if (target === 'branding_logo') {
    handlers.brandingLogo(url);
  } else if (target === 'branding_mobile_logo') {
    handlers.brandingMobileLogo(url);
  } else if (target === 'branding_favicon') {
    handlers.brandingFavicon(url);
  } else if (target === 'hero') {
    handlers.hero(url);
  } else if (target.startsWith('hero_slide:')) {
    handlers.heroSlide(Number(target.slice('hero_slide:'.length)), url);
  } else if (target === 'hero_promo') {
    handlers.heroPromo(url);
  } else if (target.startsWith('feature:')) {
    handlers.feature(Number(target.slice('feature:'.length)), url);
  } else if (target.startsWith('banner:')) {
    handlers.banner(Number(target.slice('banner:'.length)), url);
  } else if (target === 'countdown_background') {
    handlers.countdownBackground(url);
  } else if (target === 'countdown_product') {
    handlers.countdownProduct(url);
  } else if (target === 'newsletter_background') {
    handlers.newsletterBackground(url);
  } else if (target.startsWith('testimonial:')) {
    handlers.testimonial(Number(target.slice('testimonial:'.length)), url);
  }
}
