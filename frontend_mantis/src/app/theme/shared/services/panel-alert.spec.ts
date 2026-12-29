import Swal from 'sweetalert2';
import { describe, expect, it, vi } from 'vitest';
import panelAlert from './panel-alert';

describe('panel alerts', () => {
  it('uses safe confirmation defaults and preserves explicit options', async () => {
    const fire = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: false } as never);
    await panelAlert.fire({ title: '¿Eliminar?', showCancelButton: true, confirmButtonText: 'Eliminar' });
    expect(fire).toHaveBeenCalledWith(expect.objectContaining({
      focusCancel: true, reverseButtons: true, returnFocus: true,
      customClass: { popup: 'panel-alert panel-alert-danger' }
    }));
    await panelAlert.fire({ title: 'Confirmar', showCancelButton: true, focusCancel: false,
      customClass: { confirmButton: 'custom-confirm' } });
    expect(fire).toHaveBeenLastCalledWith(expect.objectContaining({
      focusCancel: false, customClass: { popup: 'panel-alert', confirmButton: 'custom-confirm' }
    }));
    fire.mockRestore();
  });

  it('supports the positional alert syntax', async () => {
    const fire = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: true } as never);
    await panelAlert.fire('Guardado', 'Registro actualizado', 'success');
    expect(fire).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Guardado', html: 'Registro actualizado', icon: 'success'
    }));
    fire.mockRestore();
  });
});
