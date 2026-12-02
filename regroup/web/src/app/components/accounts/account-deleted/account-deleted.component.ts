import { Component } from '@angular/core';

/**
 * Where /delete-account lands after a deletion (the user is already signed
 * out). Static: it shows no account data, so a direct visit reveals nothing.
 */
@Component({
  selector: 'app-account-deleted',
  templateUrl: './account-deleted.component.html',
  styleUrls: ['../my-account/my-account.component.css'],
})
export class AccountDeletedComponent {}
