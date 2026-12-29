import Swal, { SweetAlertIcon, SweetAlertOptions } from 'sweetalert2';

/** Keep SweetAlert's API while applying safe defaults to panel confirmations. */
const fire = ((first?: string | SweetAlertOptions, html?: string, icon?: SweetAlertIcon) => {
  const supplied: SweetAlertOptions = typeof first === 'object' && first !== null
    ? first : { title: first, html, icon };
  const destructive = supplied.showCancelButton &&
    /eliminar|borrar|suspender|anular|salir sin guardar/i.test(supplied.confirmButtonText || '');
  const options: SweetAlertOptions = {
    ...(supplied.showCancelButton ? { focusCancel: true, reverseButtons: true } : {}),
    returnFocus: true,
    ...supplied,
    customClass: { popup: destructive ? 'panel-alert panel-alert-danger' : 'panel-alert', ...supplied.customClass }
  };
  return Swal.fire(options);
}) as typeof Swal.fire;

export default {
  fire,
  close: () => Swal.close(),
  showValidationMessage: (message: string) => Swal.showValidationMessage(message)
};
