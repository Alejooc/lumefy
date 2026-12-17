import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SkeletonComponent } from './skeleton.component';

describe('SkeletonComponent', () => {
  it('announces the loading state and hides decorative placeholders', async () => {
    await TestBed.configureTestingModule({ imports: [SkeletonComponent] }).compileComponents();
    const fixture = TestBed.createComponent(SkeletonComponent);
    fixture.componentRef.setInput('label', 'Cargando productos…');
    fixture.detectChanges();

    const status: HTMLElement = fixture.nativeElement.querySelector('[role="status"]');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(status.getAttribute('aria-label')).toBe('Cargando productos…');
    expect(status.querySelector('.visually-hidden')?.textContent).toContain('Cargando productos…');
    expect(status.querySelector('[aria-hidden="true"] .skeleton-table-row')).not.toBeNull();
  });

  it.each(['card', 'list'] as const)('preserves the %s placeholder layout', async (type) => {
    await TestBed.configureTestingModule({ imports: [SkeletonComponent] }).compileComponents();
    const fixture = TestBed.createComponent(SkeletonComponent);
    fixture.componentRef.setInput('type', type);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector(`[aria-hidden="true"] .skeleton-${type}`)).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[role="status"]')).not.toBeNull();
  });
});
