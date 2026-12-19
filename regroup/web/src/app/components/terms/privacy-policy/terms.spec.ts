import { async, ComponentFixture, TestBed } from "@angular/core/testing";
import { NO_ERRORS_SCHEMA, PLATFORM_ID } from "@angular/core";
import { TermsComponent } from "./terms.component";

describe("TermsComponent", () => {
  let component: TermsComponent;
  let fixture: ComponentFixture<TermsComponent>;

  beforeEach(async(() => {
    TestBed.configureTestingModule({
      declarations: [TermsComponent],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(TermsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  it("shows the terms text in the browser", () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector("#terms .legal-doc h1")).not.toBeNull();
  });
});

// The server render is what crawlers and store reviewers fetch: it must carry
// the terms, and must not touch window.
describe("TermsComponent on the server", () => {
  it("renders the terms text without scrolling", async () => {
    const scrollTo = spyOn(window, "scrollTo");
    await TestBed.configureTestingModule({
      declarations: [TermsComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [{ provide: PLATFORM_ID, useValue: "server" }],
    }).compileComponents();
    const fixture = TestBed.createComponent(TermsComponent);
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector("#terms .legal-doc h1")).not.toBeNull();
    expect(el.querySelector("#terms").textContent.length).toBeGreaterThan(1000);
    expect(el.querySelector('#terms a[href="mailto:admin@regroup-app.com"]')).not.toBeNull();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
