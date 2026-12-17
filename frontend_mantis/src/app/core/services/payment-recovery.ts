import Swal from 'sweetalert2';

export async function choosePaymentRecovery(amount: number, currency: string): Promise<'retry' | 'discard' | 'cancel'> {
  const formatted = new Intl.NumberFormat('es', { style: 'currency', currency }).format(amount);
  const choice = await Swal.fire({
    title: 'Pago pendiente de confirmar',
    text: `El envío original fue de ${formatted}. Revisa el movimiento antes de iniciar otro pago.`,
    icon: 'warning',
    showCancelButton: true,
    showDenyButton: true,
    confirmButtonText: 'Reintentar el mismo pago',
    denyButtonText: 'Descartar intento',
    cancelButtonText: 'Cerrar'
  });
  if (choice.isConfirmed) return 'retry';
  if (!choice.isDenied) return 'cancel';
  const discard = await Swal.fire({
    title: '¿Ya revisaste los movimientos?',
    text: 'El pago anterior pudo haberse registrado. Descarta el intento solo después de revisar la cuenta.',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'Ya revisé los movimientos',
    cancelButtonText: 'Cancelar'
  });
  return discard.isConfirmed ? 'discard' : 'cancel';
}
