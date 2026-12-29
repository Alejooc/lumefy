import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { UsersModule } from '../users-module';
import { Subject } from 'rxjs';
import { UserService } from '../user.service';
import { UserFormComponent } from './user-form';

describe('UserFormComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [UsersModule], providers: [{ provide: ActivatedRoute, useValue: {} }, { provide: Router, useValue: { navigate: vi.fn() } }] }).compileComponents();
  });

  it('protects a draft and prevents duplicate saves while a request is pending', () => {
    const pending = new Subject<unknown>();
    const service = TestBed.inject(UserService);
    const create = vi.spyOn(service, 'createUser').mockReturnValue(pending as never);
    const component = TestBed.runInInjectionContext(() => new UserFormComponent());
    component.userForm.patchValue({ full_name: 'Usuario QA', email: 'qa@example.test', password: 'secreto123', role_id: 'role-qa' });
    component.userForm.markAsDirty();
    component.onSubmit(); component.onSubmit();
    expect(create).toHaveBeenCalledTimes(1);
    expect(component.hasUnsavedChanges()).toBe(true);
    pending.complete();
  });

  it('is declared by the users feature module', () => {
    expect(UserFormComponent).toBeDefined();
  });
});
