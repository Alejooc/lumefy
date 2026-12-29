import { CanDeactivateFn } from '@angular/router';
import Swal from 'src/app/theme/shared/services/panel-alert';

export interface PanelEditable {
  hasUnsavedChanges(): boolean;
  isSaving?: boolean;
}

export const panelUnsavedGuard: CanDeactivateFn<PanelEditable> = async component => {
  if (component.isSaving) return false;
  if (!component.hasUnsavedChanges()) return true;
  const result = await Swal.fire({
    title: '¿Salir sin guardar?',
    text: 'Los cambios de este formulario se perderán.',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'Salir sin guardar',
    cancelButtonText: 'Seguir editando',
    focusCancel: true
  });
  return result.isConfirmed;
};
