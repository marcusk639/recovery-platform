import { async, ComponentFixture, TestBed } from "@angular/core/testing";
import { NO_ERRORS_SCHEMA } from "@angular/core";
import { FormGroup, FormControl, Validators } from "@angular/forms";

import {
  SubscribeComponent,
  INVALID_EMAIL_MESSAGE,
  RATE_LIMITED_MESSAGE,
  SUBSCRIBE_FAILED_MESSAGE,
  SUBSCRIBED_MESSAGE,
} from "./subscribe.component";
import { SubscriptionService } from "src/app/services/subscriptions/subscription.service";
import { CloudFunctionService } from "src/app/services/functions/cloud-function.service";

describe("SubscribeComponent", () => {
  let component: SubscribeComponent;
  let fixture: ComponentFixture<SubscribeComponent>;
  let subscribeToNewsletter: jasmine.Spy;

  beforeEach(async(() => {
    subscribeToNewsletter = jasmine.createSpy("subscribeToNewsletter").and.resolveTo({ ok: true });
    TestBed.configureTestingModule({
      declarations: [SubscribeComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        {
          provide: SubscriptionService,
          useValue: {
            buildForm: () =>
              new FormGroup({ email: new FormControl("", [Validators.required, Validators.email]) }),
          },
        },
        { provide: CloudFunctionService, useValue: { subscribeToNewsletter } },
      ],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(SubscribeComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.formGroup.get("email").setValue("reader@example.com");
    fixture.detectChanges();
  });

  const text = (testId: string): string | null => {
    const el = (fixture.nativeElement as HTMLElement).querySelector(`[data-testid="${testId}"]`);
    return el ? el.textContent.trim() : null;
  };

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  // OD-11: the signup goes through the callable, never a Firestore write.
  it("shows success only when subscribeToNewsletter answers ok", async () => {
    await component.submit();
    fixture.detectChanges();

    expect(subscribeToNewsletter).toHaveBeenCalledWith("reader@example.com");
    expect(text("subscribe-success")).toBe(SUBSCRIBED_MESSAGE);
    expect(text("subscribe-error")).toBeNull();
  });

  it("does not claim success for an answer without ok", async () => {
    subscribeToNewsletter.and.resolveTo({});
    await component.submit();
    fixture.detectChanges();

    expect(text("subscribe-success")).toBeNull();
    expect(text("subscribe-error")).toBe(SUBSCRIBE_FAILED_MESSAGE);
  });

  it("asks for a valid email when the server refuses it (invalid-argument)", async () => {
    spyOn(console, "error");
    subscribeToNewsletter.and.rejectWith({ code: "invalid-argument", message: "invalid-argument" });
    await component.submit();
    fixture.detectChanges();

    expect(text("subscribe-success")).toBeNull();
    expect(text("subscribe-error")).toBe(INVALID_EMAIL_MESSAGE);
  });

  it("says to try later when rate limited (resource-exhausted)", async () => {
    spyOn(console, "error");
    subscribeToNewsletter.and.rejectWith({ code: "functions/resource-exhausted", message: "x" });
    await component.submit();
    fixture.detectChanges();

    expect(text("subscribe-success")).toBeNull();
    expect(text("subscribe-error")).toBe(RATE_LIMITED_MESSAGE);
  });

  it("shows a generic error for any other failure, and logs the code only", async () => {
    const logged = spyOn(console, "error");
    subscribeToNewsletter.and.rejectWith({ code: "internal", message: "reader@example.com broke" });
    await component.submit();
    fixture.detectChanges();

    expect(text("subscribe-success")).toBeNull();
    expect(text("subscribe-error")).toBe(SUBSCRIBE_FAILED_MESSAGE);
    expect(logged).toHaveBeenCalledWith("Newsletter signup failed", "internal");
  });

  it("sends one request for a double submit and disables the button while it runs", async () => {
    let answer: (value: { ok: true }) => void;
    subscribeToNewsletter.and.returnValue(new Promise((resolve) => (answer = resolve)));

    const first = component.submit();
    const second = component.submit();
    fixture.detectChanges();
    const button = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid="subscribe-submit"]',
    ) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    answer({ ok: true });
    await Promise.all([first, second]);
    fixture.detectChanges();

    expect(subscribeToNewsletter).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(false);
    expect(text("subscribe-success")).toBe(SUBSCRIBED_MESSAGE);
  });
});
