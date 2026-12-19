import { Injectable } from "@angular/core";
import BaseFirestoreService from "../base-service";
import { AngularFirestore } from "@angular/fire/firestore";
import { FormBuilder, FormControl, Validators } from "@angular/forms";

@Injectable({
  providedIn: "root",
})
export class SubscriptionService extends BaseFirestoreService<any> {
  housePrice: number = 10;
  residentPrice: number = 1;

  constructor(
    protected firestore: AngularFirestore,
    protected formBuilder: FormBuilder
  ) {
    super(firestore, "subscriptions");
  }

  buildForm() {
    return this.formBuilder.group({
      email: new FormControl("", [Validators.required, Validators.email]),
    });
  }

  // Newsletter signups go through the subscribeToNewsletter callable
  // (CloudFunctionService, OD-11); the rules refuse client writes here.
}
