import { Component, OnInit, AfterViewInit, Inject, PLATFORM_ID } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import terms from "./terms";

@Component({
  selector: "terms",
  templateUrl: "./terms.component.html",
  styleUrls: ["./terms.component.css"],
})
export class TermsComponent implements OnInit, AfterViewInit {
  // Bound in the template, so the server render carries the text too.
  readonly termsHtml = terms;

  constructor(@Inject(PLATFORM_ID) private platformId: Object) {}

  ngOnInit(): void {}

  ngAfterViewInit() {
    if (!isPlatformBrowser(this.platformId)) return;
    window.scrollTo(0, 0);
  }
}
