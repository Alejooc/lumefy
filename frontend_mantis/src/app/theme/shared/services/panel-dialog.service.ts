import { Injectable, TemplateRef, inject } from '@angular/core';
import { NgbModal, NgbModalOptions, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';

/** Shared defaults for short panel dialogs. NgbModal manages focus and the backdrop. */
@Injectable({ providedIn: 'root' })
export class PanelDialogService {
  private readonly modal = inject(NgbModal);

  open(content: TemplateRef<unknown>, options: NgbModalOptions & { ariaLabelledBy: string }): NgbModalRef | null {
    if (this.modal.hasOpenModals()) return null;
    return this.modal.open(content, { centered: true, scrollable: true, keyboard: true, windowClass: 'panel-dialog', ...options });
  }

  dismissAll() { this.modal.dismissAll(); }
}
