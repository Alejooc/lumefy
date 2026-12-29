import Swal from 'sweetalert2';
import { describe, expect, it, vi } from 'vitest';
import { panelUnsavedGuard } from './panel-unsaved.guard';

describe('panelUnsavedGuard', () => {
  it('blocks navigation during saving and confirms only dirty forms', async () => {
    const alert = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: false } as never);
    const run = (dirty: boolean, isSaving = false) =>
      panelUnsavedGuard({ hasUnsavedChanges: () => dirty, isSaving }, {} as never, {} as never, {} as never);
    try {
      expect(await run(false)).toBe(true);
      expect(await run(true, true)).toBe(false);
      expect(alert).not.toHaveBeenCalled();
      expect(await run(true)).toBe(false);
      alert.mockResolvedValueOnce({ isConfirmed: true } as never);
      expect(await run(true)).toBe(true);
    } finally { alert.mockRestore(); }
  });
});
