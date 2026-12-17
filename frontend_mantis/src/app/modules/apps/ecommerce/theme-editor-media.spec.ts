import { describe, expect, it, vi } from 'vitest';
import {
  applyVisualMediaTarget, brandingMediaPreviewUrl, VisualMediaTarget, VisualMediaTargetHandlers
} from './theme-editor-media';

describe('applyVisualMediaTarget', () => {
  const targetNames: Array<[VisualMediaTarget, keyof VisualMediaTargetHandlers, number?]> = [
    ['branding_logo', 'brandingLogo'],
    ['branding_mobile_logo', 'brandingMobileLogo'],
    ['branding_favicon', 'brandingFavicon'],
    ['hero', 'hero'],
    ['hero_promo', 'heroPromo'],
    ['hero_slide:2', 'heroSlide', 2],
    ['feature:3', 'feature', 3],
    ['banner:4', 'banner', 4],
    ['countdown_background', 'countdownBackground'],
    ['countdown_product', 'countdownProduct'],
    ['newsletter_background', 'newsletterBackground'],
    ['testimonial:5', 'testimonial', 5],
  ];

  it.each(targetNames)('routes $0 to $1', (target, handlerName, index) => {
    const handlers = Object.fromEntries(
      Object.keys({
        brandingLogo: 0,
        brandingMobileLogo: 0,
        brandingFavicon: 0,
        hero: 0,
        heroPromo: 0,
        heroSlide: 0,
        feature: 0,
        banner: 0,
        countdownBackground: 0,
        countdownProduct: 0,
        newsletterBackground: 0,
        testimonial: 0,
      }).map((key) => [key, vi.fn()]),
    ) as unknown as VisualMediaTargetHandlers;

    applyVisualMediaTarget(target, 'https://cdn.example.test/image.jpg', handlers);

    const handler = handlers[handlerName] as ReturnType<typeof vi.fn>;
    expect(handler).toHaveBeenCalledWith(...(index === undefined ? ['https://cdn.example.test/image.jpg'] : [index, 'https://cdn.example.test/image.jpg']));
    for (const name of Object.keys(handlers) as Array<keyof VisualMediaTargetHandlers>) {
      if (name !== handlerName) expect(handlers[name]).not.toHaveBeenCalled();
    }
  });
});

describe('brandingMediaPreviewUrl', () => {
  const assets = [
    { id: 'local-1', url: ' /private/media/brand.png ' },
  ];

  it('uses the authenticated preview for a local asset and does not expose its stored path', () => {
    const previewAsset = vi.fn(() => 'blob:authenticated-preview');

    expect(brandingMediaPreviewUrl('/private/media/brand.png', assets, previewAsset))
      .toBe('blob:authenticated-preview');
    expect(previewAsset).toHaveBeenCalledWith(assets[0]);
  });

  it('keeps public URLs and image data previewable', () => {
    const previewAsset = vi.fn(() => 'blob:local');

    expect(brandingMediaPreviewUrl(' https://cdn.example.test/logo.svg ', assets, previewAsset))
      .toBe('https://cdn.example.test/logo.svg');
    expect(brandingMediaPreviewUrl('data:image/png;base64,abc', assets, previewAsset))
      .toBe('data:image/png;base64,abc');
    expect(previewAsset).not.toHaveBeenCalled();
  });

  it('hides empty and non-public unknown paths', () => {
    const previewAsset = vi.fn(() => 'blob:local');

    expect(brandingMediaPreviewUrl('  ', assets, previewAsset)).toBe('');
    expect(brandingMediaPreviewUrl('/legacy/private/path', assets, previewAsset)).toBe('');
  });
});
