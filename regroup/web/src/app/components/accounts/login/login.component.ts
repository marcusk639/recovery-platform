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
      if (
        error &&
        (error.code === "auth/wrong-password" ||
          error.code === "auth/user-not-found")
      ) {
        this.error = "Username or password is invalid";
      }
    } finally {
      this.loading = false;
    }
  }
}
