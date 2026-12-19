import { Component, OnInit, Inject, PLATFORM_ID } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import { AuthService } from "src/app/services/auth/auth-service.service";
import { FormGroup } from "@angular/forms";
import { ActivatedRoute, Router } from "@angular/router";
import { cachedByParamMap, loginReturnTarget, signupReturnParams } from "src/app/util/signup-return";

@Component({
  selector: "login",
  templateUrl: "./login.component.html",
  styleUrls: ["./login.component.css"],
})
export class LoginComponent implements OnInit {
  formGroup: FormGroup;
  loading: boolean = false;
  error: string = "";

  constructor(
    @Inject(PLATFORM_ID) private platformId: Object,
    private authService: AuthService,
    private router: Router,
    private route: ActivatedRoute,
  ) {}

  ngOnInit(): void {
    this.formGroup = this.authService.buildAuthForm(undefined, false);
  }

  get fromApp() {
    return (
      isPlatformBrowser(this.platformId) && (window as any).launchedFromMobile
    );
  }

  get isMobile() {
    if (!isPlatformBrowser(this.platformId)) return false;
    const win = window as any;
    return typeof win.isMobile === "function" && win.isMobile();
  }

  /** "Sign Up" carries over the plan and from=app, if present. */
  get signUpQueryParams() {
    return this.signUpParams(this.route.snapshot?.queryParamMap);
  }

  private readonly signUpParams = cachedByParamMap(signupReturnParams);

  get valid() {
    return this.formGroup.valid;
  }

  async onSubmit() {
    this.loading = true;
    this.error = "";
    try {
      await this.authService.login(
        this.formGroup.get("email").value,
        this.formGroup.get("password").value,
      );
      const params = this.route.snapshot?.queryParamMap;
      // next=signup (AA-07) or next=delete-account: back where sign-in was asked
      // for. loginReturnTarget is the only allowlist; any other next is ignored.
      const target = loginReturnTarget(params);
      if (target) {
        if (target.queryParams) {
          this.router.navigate(target.commands, { queryParams: target.queryParams });
        } else {
          this.router.navigate(target.commands);
        }
      } else if (params?.get("from") === "app") {
        // Keep ?from=app (opened from the mobile app) so my-account can hand back.
        this.router.navigate(["my-account"], { queryParams: { from: "app" } });
      } else {
        this.router.navigate(["my-account"]);
      }
    } catch (error) {
      this.error = signInErrorMessage(error);
    } finally {
      this.loading = false;
    }
  }
}

// One message for every credential failure, user-disabled included, so the
// page never tells a visitor whether an email has an account (the project
// has email-enumeration protection on: a bad password is auth/invalid-credential).
const CREDENTIAL_CODES = [
  "auth/invalid-credential",
  "auth/invalid-login-credentials",
  "auth/wrong-password",
  "auth/user-not-found",
  "auth/invalid-email",
  "auth/user-disabled",
];

export function signInErrorMessage(error: any): string {
  const code = error && typeof error.code === "string" ? error.code : "";
  if (CREDENTIAL_CODES.includes(code)) {
    return "Email or password is incorrect.";
  }
  if (code === "auth/too-many-requests") {
    return "Too many sign-in attempts. Wait a few minutes, then try again.";
  }
  if (code === "auth/network-request-failed") {
    return "We couldn't reach the server. Check your connection and try again.";
  }
  // The code only: an Auth error can carry the email it was for.
  console.error("Sign-in failed", code || "unknown");
  return "Sign-in failed. Please try again.";
}
