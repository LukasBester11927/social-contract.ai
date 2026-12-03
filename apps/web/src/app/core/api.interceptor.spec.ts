import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from './api-base-url.token';
import { apiInterceptor } from './api.interceptor';

describe('apiInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '/api' },
      ],
    });

    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
  });

  afterEach(() => controller.verify());

  it('prefixes relative URLs and sends credentials', () => {
    http.get('/health').subscribe();

    const req = controller.expectOne('/api/health');
    expect(req.request.withCredentials).toBe(true);
  });

  it('leaves absolute URLs alone', () => {
    http.get('https://example.com/thing').subscribe();

    const req = controller.expectOne('https://example.com/thing');
    expect(req.request.withCredentials).toBe(false);
  });
});
