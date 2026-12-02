import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';
import { ThemeOneComponent } from './themes/theme-one/theme-one.component';
import { ThemeTwoComponent } from './themes/theme-two/theme-two.component';
import { PricingComponent } from './components/inner-pages/pricing/pricing.component';
import { DownloadPageComponent } from './components/inner-pages/download-page/download-page.component';
import { SubscribePageComponent } from './components/inner-pages/subscribe-page/subscribe-page.component';
import { ThankYouComponent } from './components/inner-pages/thank-you/thank-you.component';
import { ComingSoonComponent } from './components/inner-pages/coming-soon/coming-soon.component';
import { ErrorComponent } from './components/inner-pages/error/error.component';
import { LoginComponent } from './components/accounts/login/login.component';
import { SignupComponent } from './components/accounts/signup/signup.component';
import { ResetComponent } from './components/accounts/reset/reset.component';
import { ContactPageComponent } from './components/inner-pages/contact-page/contact-page.component';
import { PrivacyPolicyComponent } from './components/privacypolicy/privacy-policy/privacy-policy.component';
import { TermsComponent } from './components/terms/privacy-policy/terms.component';
import { MyAccountComponent } from './components/accounts/my-account/my-account.component';
import { DeleteAccountComponent } from './components/accounts/delete-account/delete-account.component';
import { AccountDeletedComponent } from './components/accounts/account-deleted/account-deleted.component';
import { AuthGuard } from './guards/auth.guard';
import { AppLinkLandingComponent } from './components/app-link-landing/app-link-landing.component';

// The site template's demo pages (lorem ipsum, sample reviews, a placeholder
// FAQ) go to the home page. Nothing links to them, but they were served.
const templateDemo = (path: string) => ({ path, redirectTo: '', pathMatch: 'full' as const });

export const routes: Routes = [
  { path: '', component: ThemeTwoComponent },
  { path: 'theme-two', component: ThemeTwoComponent },
  templateDemo('theme-three'),
  templateDemo('theme-four'),
  templateDemo('theme-five'),
  templateDemo('theme-six'),
  { path: 'pricing', component: PricingComponent },
  { path: 'download', component: DownloadPageComponent },
  { path: 'subscribe', component: SubscribePageComponent },
  { path: 'thank-you', component: ThankYouComponent },
  { path: 'coming-soon', component: ComingSoonComponent },
  { path: 'error', component: ErrorComponent },
  templateDemo('blog-two-column'),
  templateDemo('blog-three-column'),
  templateDemo('blog-left-sidebar'),
  templateDemo('blog-right-sidebar'),
  templateDemo('blog-details-left-sidebar'),
  templateDemo('blog-details-right-sidebar'),
  { path: 'login', component: LoginComponent },
  { path: 'signup', component: SignupComponent },
  { path: 'reset', component: ResetComponent },
  templateDemo('reviews'),
  templateDemo('faq'),
  { path: 'contact', component: ContactPageComponent },
  { path: 'privacy-policy', component: PrivacyPolicyComponent },
  { path: 'terms', component: TermsComponent },
  // The paths regroup/app-links.json claims for the app. With the app installed
  // and its links verified, the OS opens the app and this page never loads;
  // otherwise it offers "Open in Regroup" and the store links.
  { path: 'invite', component: AppLinkLandingComponent },
  { path: 'checkout-return', component: AppLinkLandingComponent },
  { path: 'app', children: [{ path: '**', component: AppLinkLandingComponent }] },
  { path: 'my-account', component: MyAccountComponent, canActivate: [AuthGuard] },
  // No AuthGuard: the guard needs the users doc, and an account a partial
  // deletion left without it must still be able to retry. The component
  // requires a signed-in, non-anonymous Auth account itself.
  { path: 'delete-account', component: DeleteAccountComponent },
  { path: 'account-deleted', component: AccountDeletedComponent },
  // Store builds before launch P5 open /billing from "Manage Subscription";
  // current builds open /my-account?from=app (mobile services/webBilling.ts).
  // my-account hosts the Stripe billing portal.
  { path: 'billing', redirectTo: 'my-account', pathMatch: 'full' },
  // Catch-all, and it MUST stay last. Without it the router throws "Cannot match
  // any routes" on any unknown URL. Client-side that is a blank page; under SSR
  // the throw escapes the Angular Universal handler, which never responds, so
  // the Cloud Function holds an instance until it times out. Measured in the
  // functions emulator before this route existed: /nonexistent-xyz returned no
  // response at all and logged "Your function timed out after ~60s" — a hang,
  // not the 500 an earlier version of this comment claimed.
  { path: '**', component: ErrorComponent },
];

@NgModule({
  imports: [
    RouterModule.forRoot(routes, {
      initialNavigation: 'enabled',
      scrollPositionRestoration: 'enabled',
    }),
  ],
  exports: [RouterModule],
})
export class AppRoutingModule {}
