import { TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { RouterTestingModule } from '@angular/router/testing';
import { AccountDeletedComponent } from './account-deleted.component';

describe('AccountDeletedComponent', () => {
  it('confirms the deletion and links home', () => {
    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      declarations: [AccountDeletedComponent],
      schemas: [NO_ERRORS_SCHEMA],
    });
    const fixture = TestBed.createComponent(AccountDeletedComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h2').textContent).toContain('Your account has been deleted');
    expect(el.querySelector('a.button').getAttribute('href')).toBe('/');
  });
});
