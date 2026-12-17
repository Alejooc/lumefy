import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { PurchaseService, PurchaseOrder } from '../../../core/services/purchase.service';
import { InvoiceService } from '../../../core/services/invoice.service';
import Swal from 'sweetalert2';
import { PermissionService } from '../../../core/services/permission.service';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';
import { PurchaseReceiptAttempts } from '../../../core/services/purchase-receipt-attempts';

@Component({
    selector: 'app-purchase-view',
    standalone: true,
    imports: [CommonModule, RouterModule, FormsModule, RequestFeedbackComponent],
    templateUrl: './purchase-view.component.html',
    styleUrls: ['./purchase-view.component.scss']
})
export class PurchaseViewComponent implements OnInit {
    private cdr = inject(ChangeDetectorRef);

    purchase: PurchaseOrder | null = null;
    loading = false;
    loadError: string | null = null;
    receiveMode = false;
    receiveQuantities: { [itemId: string]: number } = {};
    receiveDetails: { [itemId: string]: { lot_number: string; expiry_date: string; serial_numbers: string } } = {};

    private route = inject(ActivatedRoute);
    private router = inject(Router);
    private purchaseService = inject(PurchaseService);
    private invoiceService = inject(InvoiceService);
    private permissions = inject(PermissionService);
    private readonly receiptAttempts = new PurchaseReceiptAttempts();
    get pendingReceipt(): boolean { return !!this.receiptAttempts.get(this.currentPurchaseId); }
    currentPurchaseId = '';
    private loadGeneration = 0;

    get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }

    ngOnInit() {
        this.route.paramMap.subscribe(params => {
            const id = params.get('id');
            if (id) this.loadPurchase(id);
        });
    }

    loadPurchase(id: string) {
        this.currentPurchaseId = id;
        const generation = ++this.loadGeneration;
        this.purchase = null;
        this.receiveMode = false;
        this.receiveQuantities = {};
        this.receiveDetails = {};
        this.loadError = null;
        this.loading = true;
        this.purchaseService.getPurchase(id).subscribe({
            next: (purchase) => {
                if (generation !== this.loadGeneration || id !== this.currentPurchaseId) return;
                this.purchase = purchase;
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: (err) => {
                if (generation !== this.loadGeneration || id !== this.currentPurchaseId) return;
                console.error(err);
                this.loading = false;
                this.loadError = 'No se pudo cargar la orden. Revisa tu conexión e inténtalo de nuevo.';
                this.cdr.detectChanges();
            }
        });
    }

    toggleReceiveMode() {
        if (!this.canManageInventory) return;
        this.receiveMode = !this.receiveMode;
        if (this.receiveMode && this.purchase?.items) {
            this.receiveQuantities = {};
            this.receiveDetails = {};
            for (const item of this.purchase.items) {
                const remaining = item.quantity - (item.received_qty || 0);
                this.receiveQuantities[item.id!] = remaining > 0 ? remaining : 0;
                this.receiveDetails[item.id!] = { lot_number: '', expiry_date: '', serial_numbers: '' };
            }
        }
    }

    confirmReceive() {
        if (!this.purchase || !this.canManageInventory) return;
        const purchaseId = this.purchase.id;
        if (this.receiptAttempts.get(purchaseId)) {
            Swal.fire('Recepción pendiente', 'Recupera el intento anterior antes de registrar otra recepción.', 'warning');
            return;
        }

        const items = Object.entries(this.receiveQuantities)
            .filter((entry) => entry[1] > 0)
            .map(([item_id, qty_received]) => {
                const details = this.receiveDetails[item_id];
                return {
                    item_id,
                    qty_received,
                    lot_number: details?.lot_number || undefined,
                    expiry_date: details?.expiry_date || undefined,
                    serial_numbers: details?.serial_numbers
                        ? details.serial_numbers.split(/[\n,]+/).map(serial => serial.trim()).filter(Boolean)
                        : undefined
                };
            });

        if (items.length === 0) {
            Swal.fire('Aviso', 'No hay cantidades para recibir', 'warning');
            return;
        }

        Swal.fire({
            title: '¿Confirmar Recepción?',
            text: `Se recibirán ${items.length} producto(s). Esto actualizará el inventario.`,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Sí, recibir',
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.receiptAttempts.start(purchaseId, items);
                this.retryReceipt(purchaseId);
            }
        });
    }

    retryReceipt(purchaseId: string): void {
        if (!this.canManageInventory || this.loading) return;
        const attempt = this.receiptAttempts.get(purchaseId);
        if (!attempt) return;
        this.loading = true;
        this.purchaseService.receivePurchase(purchaseId, attempt.items, attempt.key).subscribe({
            next: (updated) => {
                this.receiptAttempts.confirmed(purchaseId);
                if (this.currentPurchaseId !== purchaseId) return;
                this.purchase = updated;
                this.receiveMode = false;
                this.loading = false;
                this.cdr.detectChanges();
                Swal.fire('Recibido', 'La mercancía ha sido registrada exitosamente.', 'success');
            },
            error: (err) => {
                // Validation failures cannot have committed a receipt with this key.
                if ([400, 404, 422].includes(err.status)) this.receiptAttempts.confirmed(purchaseId);
                if (this.currentPurchaseId !== purchaseId) return;
                this.loading = false;
                this.cdr.detectChanges();
                Swal.fire('Error', err.error?.detail || 'No se pudo confirmar la recepción. Puedes reintentar el mismo envío.', 'error');
            }
        });
    }

    discardReceiptAttempt(purchaseId: string): void {
        if (!this.canManageInventory || this.loading) return;
        Swal.fire({
            title: '¿Descartar el intento guardado?',
            text: 'Revisa primero las cantidades recibidas. El envío anterior pudo haberse registrado.',
            icon: 'warning', showCancelButton: true,
            confirmButtonText: 'Ya revisé las cantidades', cancelButtonText: 'Cancelar'
        }).then(result => {
            if (!result.isConfirmed) return;
            this.receiptAttempts.confirmed(purchaseId);
            if (this.currentPurchaseId === purchaseId) this.loadPurchase(purchaseId);
        });
    }

    getRemainingQty(item: { quantity: number; received_qty?: number }): number {
        return item.quantity - (item.received_qty || 0);
    }

    getReceiveProgress(item: { quantity: number; received_qty?: number }): number {
        if (!item.quantity) return 0;
        return ((item.received_qty || 0) / item.quantity) * 100;
    }

    updateStatus(status: 'VALIDATION' | 'CONFIRMED' | 'CANCELLED') {
        if (!this.purchase || !this.canManageInventory) return;
        const purchaseId = this.purchase.id;

        let confirmText = '';
        let buttonText = '';

        switch (status) {
            case 'VALIDATION': confirmText = '¿Enviar a validación?'; buttonText = 'Sí, enviar'; break;
            case 'CONFIRMED': confirmText = '¿Aprobar y Confirmar Orden?'; buttonText = 'Sí, confirmar'; break;
            case 'CANCELLED': confirmText = '¿Cancelar esta orden?'; buttonText = 'Sí, cancelar'; break;
        }

        Swal.fire({
            title: '¿Estás seguro?',
            text: confirmText,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: buttonText,
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.loading = true;
                this.purchaseService.updateStatus(purchaseId, status).subscribe({
                    next: (updated) => {
                        if (this.currentPurchaseId !== purchaseId) return;
                        this.purchase = updated;
                        this.loading = false;
                        this.cdr.detectChanges();
                        Swal.fire('Actualizado', 'El estado de la orden ha sido actualizado.', 'success');
                    },
                    error: (err) => {
                        if (this.currentPurchaseId !== purchaseId) return;
                        this.loading = false;
                        this.cdr.detectChanges();
                        Swal.fire('Error', 'No se pudo actualizar el estado: ' + (err.error?.detail || err.message), 'error');
                    }
                });
            }
        });
    }

    createSupplierInvoice() {
        if (!this.canManageInventory) return;
        if (!this.purchase) return;
        const purchaseId = this.purchase.id;
        this.loading = true;
        this.invoiceService.createFromSource({ type: 'PURCHASE', purchase_id: purchaseId }).subscribe({
            next: (invoice) => {
                if (this.currentPurchaseId !== purchaseId) return;
                this.loading = false;
                this.cdr.detectChanges();
                Swal.fire('Factura de proveedor creada', `${invoice.number} quedó en borrador.`, 'success')
                    .then(() => {
                        if (this.currentPurchaseId === purchaseId) this.router.navigate(['/invoices']);
                    });
            },
            error: (error) => {
                if (this.currentPurchaseId !== purchaseId) return;
                this.loading = false;
                this.cdr.detectChanges();
                Swal.fire('No se pudo crear la factura', error?.error?.detail || 'Intenta de nuevo.', 'error');
            }
        });
    }
}
