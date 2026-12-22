import { async, ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA, PLATFORM_ID } from '@angular/core';

import { PrivacyPolicyComponent } from './privacy-policy.component';

describe('PrivacyPolicyComponent', () => {
  let component: PrivacyPolicyComponent;
  let fixture: ComponentFixture<PrivacyPolicyComponent>;

  beforeEach(async(() => {
    TestBed.configureTestingModule({
      declarations: [ PrivacyPolicyComponent ],
      schemas: [NO_ERRORS_SCHEMA],
    })
    .compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(PrivacyPolicyComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows the policy text in the browser', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('#policy .legal-doc h1').textContent).toBe('Privacy Policy');
  });
});

// The server render is what crawlers and store reviewers fetch: it must carry
// the policy, and must not touch window.
describe('PrivacyPolicyComponent on the server', () => {
  it('renders the policy text without scrolling', async () => {
    const scrollTo = spyOn(window, 'scrollTo');
    await TestBed.configureTestingModule({
      declarations: [PrivacyPolicyComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    }).compileComponents();
    const fixture = TestBed.createComponent(PrivacyPolicyComponent);
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('#policy .legal-doc h1').textContent).toBe('Privacy Policy');
    expect(el.querySelector('#policy').textContent).toContain('1. Introduction');
    expect(el.querySelector('#policy a[href="mailto:admin@regroup-app.com"]')).not.toBeNull();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
