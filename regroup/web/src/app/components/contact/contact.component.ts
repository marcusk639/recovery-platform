import { Component, OnInit } from '@angular/core';
import { BaseComponent } from '../base.component';
import { ContactService } from 'src/app/services/contact/contact.service';
import { FormGroup } from '@angular/forms';
import { Contact } from 'src/app/entities/Contact';

@Component({
  selector: 'app-contact',
  templateUrl: './contact.component.html',
  styleUrls: ['./contact.component.css']
})
export class ContactComponent extends BaseComponent implements OnInit {
  formGroup: FormGroup;
  showMessage: boolean = false;
  errorMessage = '';
  sending = false;

  constructor(private contactService: ContactService) {
    super();
  }

  ngOnInit(): void {
    this.formGroup = this.contactService.buildForm();
    this.formGroup.valueChanges.subscribe(() => {
      if (this.showMessage) {
        this.showMessage = false;
      }
    });
  }

  get valid() {
    return this.formGroup.valid;
  }

  async submit() {
    if (!this.formGroup.valid || this.sending) {
      return;
    }
    const contact = trimmedContact(this.formGroup.value);
    if (!contact) {
      this.errorMessage = 'Please fill in every field.';
      return;
    }
    this.sending = true;
    this.errorMessage = '';
    try {
      await this.contactService.create(contact);
      this.formGroup.reset({ name: '', email: '', message: '', subject: '' }, { emitEvent: false });
      this.showMessage = true;
    } catch (error) {
      // The error only: the form holds the visitor's name and email.
      console.error('Contact form submit failed', error);
      this.errorMessage = 'Your message could not be sent. Please try again.';
    } finally {
      this.sending = false;
    }
  }
}

// Validators.required lets whitespace through; a blank field is refused here.
function trimmedContact(value: { [field: string]: string }): Contact | null {
  const field = (name: string) => (value[name] || '').trim();
  const contact = { name: field('name'), email: field('email'), subject: field('subject'), message: field('message') };
  const blank = Object.keys(contact).some((name) => !contact[name]);
  return blank ? null : contact;
}
