import { Injectable } from '@angular/core';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { SweetAlertOptions, SweetAlertResult } from 'sweetalert2';

@Injectable({
    providedIn: 'root'
})
export class SweetAlertService {

    constructor() { }

    confirmDelete(subject?: string): Promise<boolean> {
        return Swal.fire({
            title: '¿Estás seguro?',
            text: subject ? `Se eliminará ${subject}. Esta acción no se puede revertir.` : "¡No podrás revertir esto!",
            icon: 'warning',
            showCancelButton: true,
            focusCancel: true,
            reverseButtons: true,
            confirmButtonText: 'Sí, eliminar',
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            return result.isConfirmed;
        });
    }

    confirm(title: string, text: string): Promise<SweetAlertResult> {
        return Swal.fire({
            title: title,
            text: text,
            icon: 'warning',
            showCancelButton: true,
            focusCancel: true,
            reverseButtons: true,
            confirmButtonText: 'Sí, continuar',
            cancelButtonText: 'Cancelar'
        });
    }

    success(title: string, text: string = '') {
        Swal.fire({
            icon: 'success',
            title: title,
            text: text,
            timer: 1500,
            showConfirmButton: false
        });
    }

    error(title: string, text: string = '') {
        Swal.fire({
            icon: 'error',
            title: title,
            text: text
        });
    }
    warning(title: string, text: string = '') {
        Swal.fire({
            icon: 'warning',
            title: title,
            text: text
        });
    }

    toast(title: string, icon: 'success' | 'error' | 'warning' | 'info' = 'success') {
        Swal.fire({
            toast: true,
            position: 'top-end',
            showConfirmButton: false,
            timer: 3000,
            timerProgressBar: true,
            icon: icon,
            title: title
        });
    }

    input(options: SweetAlertOptions): Promise<SweetAlertResult> {
        return Swal.fire({
            ...(options.showCancelButton ? { focusCancel: true, reverseButtons: true } : {}),
            ...options
        });
    }

    close() {
        Swal.close();
    }
}
