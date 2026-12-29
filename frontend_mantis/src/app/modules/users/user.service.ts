import { Injectable, inject } from '@angular/core';
import { ApiService } from '../../core/services/api.service';
import { Observable } from 'rxjs';
import { User, Role } from './user.model';

@Injectable({
    providedIn: 'root'
})
export class UserService {
    private api = inject(ApiService);


    getUsers(params: Record<string, string> = {}): Observable<User[]> {
        return this.api.get<User[]>('/users', params);
    }

    getUser(id: string, suppressError = false): Observable<User> {
        return this.api.get<User>(`/users/${id}`, undefined, suppressError);
    }

    createUser(user: Partial<User>): Observable<User> {
        return this.api.post<User>('/users', user);
    }

    updateUser(id: string, user: Partial<User>): Observable<User> {
        return this.api.put<User>(`/users/${id}`, user);
    }

    deleteUser(id: string): Observable<User> {
        return this.api.delete<User>(`/users/${id}`);
    }

    getRoles(suppressError = false): Observable<Role[]> {
        return this.api.get<Role[]>('/roles', undefined, suppressError);
    }

    createRole(role: Partial<Role>): Observable<Role> {
        return this.api.post<Role>('/roles', role);
    }

    updateRole(id: string, role: Partial<Role>): Observable<Role> {
        return this.api.put<Role>(`/roles/${id}`, role);
    }

    deleteRole(id: string): Observable<Role> {
        return this.api.delete<Role>(`/roles/${id}`);
    }

    sendRecoveryEmail(id: string): Observable<unknown> {
        return this.api.post<unknown>(`/users/${id}/recovery-email`, {});
    }
}
