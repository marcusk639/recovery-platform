import { Injectable } from '@angular/core';
import BaseFirestoreService from '../base-service';
import { Contact } from 'src/app/entities/Contact';
import { AngularFirestore } from '@angular/fire/firestore';
import { FormGroup, FormBuilder, FormControl, Validators } from '@angular/forms';

@Injectable({
  providedIn: 'root'
})
export class ContactService extends BaseFirestoreService<Contact> {

  constructor(protected firestore: AngularFirestore, protected formBuilder: FormBuilder) {
    super(firestore, 'contact');
  }

  // The caps match the `contact` rule in mobile/firebase/firestore.rules, which
  // refuses a longer field: without them the submit would fail silently.
  buildForm() {
    return this.formBuilder.group({
      name: new FormControl('', [Validators.required, Validators.maxLength(200)]),
      email: new FormControl('', [Validators.email, Validators.required, Validators.maxLength(254)]),
      message: new FormControl('', [Validators.required, Validators.maxLength(5000)]),
      subject: new FormControl('', [Validators.required, Validators.maxLength(200)])
    });
  }
}
