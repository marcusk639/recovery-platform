import { async, ComponentFixture, TestBed } from "@angular/core/testing";
import { NO_ERRORS_SCHEMA } from "@angular/core";
import { FormGroup, FormControl } from "@angular/forms";

import { ContactComponent } from "./contact.component";
import { ContactService } from "src/app/services/contact/contact.service";

describe("ContactComponent", () => {
  let component: ContactComponent;
  let fixture: ComponentFixture<ContactComponent>;

  beforeEach(async(() => {
    TestBed.configureTestingModule({
      declarations: [ContactComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        {
          provide: ContactService,
          useValue: {
            buildForm: () =>
              new FormGroup({
                name: new FormControl(""),
                email: new FormControl(""),
                message: new FormControl(""),
                subject: new FormControl(""),
              }),
            create: () => Promise.resolve(),
          },
        },
      ],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(ContactComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  describe("submit", () => {
    let create: jasmine.Spy;

    function fill(values: { [key: string]: string }) {
      component.formGroup.setValue({
        name: "A",
        email: "a@example.com",
        message: "Hello",
        subject: "Hi",
        ...values,
      });
    }

    beforeEach(() => {
      create = spyOn(TestBed.inject(ContactService), "create");
    });

    it("shows an error and keeps the form when the write is refused", async () => {
      create.and.returnValue(Promise.reject({ code: "permission-denied" }));
      fill({});

      await component.submit();

      expect(component.showMessage).toBe(false);
      expect(component.errorMessage).toBeTruthy();
      expect(component.sending).toBe(false);
      expect(component.formGroup.value.message).toBe("Hello");
    });

    it("sends once when Send is clicked again before the first send finishes", async () => {
      let finish: () => void;
      create.and.returnValue(new Promise<void>((resolve) => (finish = resolve)));
      fill({});

      const first = component.submit();
      const second = component.submit();
      finish();
      await Promise.all([first, second]);

      expect(create).toHaveBeenCalledTimes(1);
      expect(component.showMessage).toBe(true);
      expect(component.sending).toBe(false);
    });

    it("refuses whitespace-only fields without writing", async () => {
      create.and.returnValue(Promise.resolve());
      fill({ message: "   ", subject: " \n" });

      await component.submit();

      expect(create).not.toHaveBeenCalled();
      expect(component.errorMessage).toBeTruthy();
      expect(component.showMessage).toBe(false);
    });

    it("hides an earlier success notice when a later send fails", async () => {
      create.and.returnValues(Promise.resolve(), Promise.reject({ code: "unavailable" }));
      fill({});
      await component.submit();
      expect(component.showMessage).toBe(true);

      fill({});
      await component.submit();

      expect(component.showMessage).toBe(false);
      expect(component.errorMessage).toBeTruthy();
    });

    it("clears an earlier error after a successful send", async () => {
      create.and.returnValues(
        Promise.reject(new Error("unavailable")),
        Promise.resolve()
      );
      fill({});

      await component.submit();
      await component.submit();

      expect(create).toHaveBeenCalledTimes(2);
      expect(component.errorMessage).toBe("");
      expect(component.showMessage).toBe(true);
    });
  });
});
