import { TestBed } from '@angular/core/testing';
import { TemplateRef } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { describe, expect, it, vi } from 'vitest';
import { PanelDialogService } from './panel-dialog.service';

describe('PanelDialogService', () => {
  it('uses accessible scrolling defaults and prevents stacked dialogs', () => {
    const modal = { hasOpenModals: vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true), open: vi.fn(), dismissAll: vi.fn() };
    TestBed.configureTestingModule({ providers: [{ provide: NgbModal, useValue: modal }] });
    const service = TestBed.inject(PanelDialogService);
    const content = {} as TemplateRef<unknown>;
    service.open(content, { ariaLabelledBy: 'dialog-title' });
    expect(modal.open).toHaveBeenCalledWith(content, { centered: true, scrollable: true, keyboard: true, windowClass: 'panel-dialog', ariaLabelledBy: 'dialog-title' });
    expect(service.open(content, { ariaLabelledBy: 'other-title' })).toBeNull();
    expect(modal.open).toHaveBeenCalledTimes(1);
  });
});
