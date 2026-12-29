import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AdminService } from './admin.service';

describe('AdminService user search', () => {
  it('encodes special characters in the search parameter', () => {
    const get = vi.fn().mockReturnValue(of([]));
    TestBed.configureTestingModule({ providers: [AdminService, { provide: HttpClient, useValue: { get } }] });
    TestBed.inject(AdminService).getUsers('ana+ventas & soporte', true).subscribe();
    const options = (get.mock.calls as unknown as [string, { params: HttpParams; headers: HttpHeaders }][])[0][1];
    expect(options.params.get('search')).toBe('ana+ventas & soporte');
    expect(options.params.toString()).toContain('%2B');
    expect(options.params.toString()).toContain('%26');
    expect(options.headers.get('X-Suppress-Error')).toBe('true');
  });
});
