import { async, ComponentFixture, TestBed } from "@angular/core/testing";
import { NO_ERRORS_SCHEMA } from "@angular/core";
import { FormGroup, FormControl } from "@angular/forms";
import { RouterTestingModule } from "@angular/router/testing";
import { ActivatedRoute, Router, convertToParamMap } from "@angular/router";
import { LoginComponent } from "./login.component";
import { AuthService } from "src/app/services/auth/auth-service.service";

describe("LoginComponent", () => {
  let component: LoginComponent;
  let fixture: ComponentFixture<LoginComponent>;

  beforeEach(async(() => {
    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      declarations: [LoginComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        {
          provide: AuthService,
          useValue: {
            buildAuthForm: () =>
              new FormGroup({
                email: new FormControl(""),
                password: new FormControl(""),
              }),
          },
        },
      ],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  // Launch P5 Task 11: from=app survives sign-in, so my-account can hand back.
  describe("after sign-in", () => {
    const signInWith = async (params: { [key: string]: string }) => {
      (TestBed.inject(ActivatedRoute) as any).snapshot = {
        queryParamMap: convertToParamMap(params),
      };
      (TestBed.inject(AuthService) as any).login = () => Promise.resolve();
      const navigate = spyOn(TestBed.inject(Router), "navigate").and.resolveTo(true);
      await component.onSubmit();
      return navigate;
    };
    const signIn = async (from: string | null) => {
      (TestBed.inject(ActivatedRoute) as any).snapshot = {
        queryParamMap: convertToParamMap(from ? { from } : {}),
      };
      (TestBed.inject(AuthService) as any).login = () => Promise.resolve();
      const navigate = spyOn(TestBed.inject(Router), "navigate").and.resolveTo(true);
      await component.onSubmit();
      return navigate;
    };

    it("keeps from=app on the way to my-account", async () => {
      const navigate = await signIn("app");
      expect(navigate).toHaveBeenCalledWith(["my-account"], { queryParams: { from: "app" } });
    });

    it("goes to my-account with no query otherwise", async () => {
      const navigate = await signIn(null);
      expect(navigate).toHaveBeenCalledWith(["my-account"]);
    });

    // AA-07: "Sign In" on /signup comes back to /signup with the plan, so an
    // existing account opened from the app's "View plans" checks out signed in.
    it("with next=signup, returns to /signup with the plan and from=app", async () => {
      const navigate = await signInWith({
        next: "signup",
        from: "app",
        houseType: "traditional",
        tier: "starter",
        period: "year",
      });
      expect(navigate).toHaveBeenCalledWith(["/signup"], {
        queryParams: { houseType: "traditional", tier: "starter", period: "year", from: "app" },
      });
    });

    it("with next=signup and no plan, returns to /signup with only what it was given", async () => {
      const navigate = await signInWith({ next: "signup", utm: "x" });
      expect(navigate).toHaveBeenCalledWith(["/signup"], { queryParams: {} });
    });

    // /delete-account sends a signed-out visitor here with next=delete-account
    // (the Play Console delete-account URL); nothing else in the query travels.
    it("with next=delete-account, returns to /delete-account and carries nothing", async () => {
      const navigate = await signInWith({ next: "delete-account", from: "app", tier: "pro" });
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith(["/delete-account"]);
    });

    it("ignores next=foo and goes to my-account", async () => {
      const navigate = await signInWith({ next: "foo" });
      expect(navigate).toHaveBeenCalledWith(["my-account"]);
    });

    it("ignores any other next value and goes to my-account", async () => {
      const navigate = await signInWith({ next: "https://evil.example", from: "app" });
      expect(navigate).toHaveBeenCalledWith(["my-account"], { queryParams: { from: "app" } });
    });

    // next is never a redirect target: only the literal "signup" and
    // "delete-account" are honoured (loginReturnTarget).
    for (const next of [
      "//evil.example",
      "/admin",
      "javascript:alert(1)",
      "%2F%2Fevil.example",
      "\\evil.example",
      "/signup",
      "Signup",
      "signup ",
      "/delete-account",
      "Delete-account",
      "delete-account ",
      "deleteAccount",
      "constructor",
      "__proto__",
    ]) {
      it(`ignores next=${next} and goes to my-account`, async () => {
        const navigate = await signInWith({ next, tier: "pro" });
        expect(navigate).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledWith(["my-account"]);
      });
    }
  });

  // A failed sign-in always says why, and never whether the email has an account.
  describe("when sign-in fails", () => {
    const failWith = async (error: any) => {
      (TestBed.inject(AuthService) as any).login = () => Promise.reject(error);
      const navigate = spyOn(TestBed.inject(Router), "navigate");
      spyOn(console, "error");
      await component.onSubmit();
      fixture.detectChanges();
      expect(navigate).not.toHaveBeenCalled();
      expect(component.loading).toBe(false);
      return component.error;
    };
    const INVALID = "Email or password is incorrect.";

    for (const code of [
      "auth/invalid-credential",
      "auth/invalid-login-credentials",
      "auth/wrong-password",
      "auth/user-not-found",
      "auth/invalid-email",
      "auth/user-disabled",
    ]) {
      it(`shows the same credentials message for ${code}`, async () => {
        expect(await failWith({ code })).toBe(INVALID);
      });
    }

    it("says to wait after too many attempts", async () => {
      const message = await failWith({ code: "auth/too-many-requests" });
      expect(message).toContain("Too many sign-in attempts");
      expect(message).not.toBe(INVALID);
    });

    it("says the connection failed on a network error", async () => {
      expect(await failWith({ code: "auth/network-request-failed" })).toContain("connection");
    });

    it("shows a generic message for an error with no code", async () => {
      expect(await failWith(new Error("boom"))).toBe("Sign-in failed. Please try again.");
    });

    it("shows a generic message for any other code", async () => {
      expect(await failWith({ code: "auth/internal-error" })).toBe("Sign-in failed. Please try again.");
    });

    it("renders the message", async () => {
      await failWith({ code: "auth/invalid-credential" });
      expect(fixture.nativeElement.textContent).toContain(INVALID);
    });
  });

  describe("the Sign Up link", () => {
    const withParams = (params: { [key: string]: string }) =>
      ((TestBed.inject(ActivatedRoute) as any).snapshot = {
        queryParamMap: convertToParamMap(params),
      });

    it("keeps the plan and from=app when sign-in came from /signup", () => {
      withParams({ next: "signup", from: "app", houseType: "oxford", tier: "pro" });
      expect(component.signUpQueryParams).toEqual({ houseType: "oxford", tier: "pro", from: "app" });
    });

    it("is the same object on every read while the params are unchanged", () => {
      withParams({ next: "signup", tier: "pro" });
      expect(component.signUpQueryParams).toBe(component.signUpQueryParams);
    });

    // The binding on the rendered link, not just the getter.
    it("renders the Sign Up link with the plan and from=app", () => {
      withParams({ next: "signup", from: "app", houseType: "oxford", tier: "pro" });
      fixture.detectChanges();
      const link = Array.from(fixture.nativeElement.querySelectorAll("a") as NodeListOf<HTMLAnchorElement>).find(
        (a) => a.textContent.trim() === "Sign Up",
      );
      expect(link.getAttribute("href")).toBe("/signup?houseType=oxford&tier=pro&from=app");
    });

    it("keeps from=app alone otherwise", () => {
      withParams({ from: "app" });
      expect(component.signUpQueryParams).toEqual({ from: "app" });
    });
  });
});
