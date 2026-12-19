/**
 * The disclosure header every court compliance export carries (owner
 * decision 2026-12-08): who it is for, why, and the 42 CFR part 2
 * redisclosure notice.
 */

/**
 * 42 CFR 2.32(a)(1), "Statement 1", verbatim as amended by the 2024 final rule
 * (89 FR 12626, Feb. 16, 2024), from the eCFR (current as of 2026-12-03):
 * https://www.ecfr.gov/current/title-42/chapter-I/subchapter-A/part-2/subpart-C/section-2.32
 * Statement 1 rather than the short Statement 2 because the reader is a court.
 * Change it only against the regulation's current text.
 */
export const PART2_REDISCLOSURE_NOTICE = [
  "This record which has been disclosed to you is protected by Federal confidentiality rules (42 CFR part 2). These rules prohibit you from using or disclosing this record, or testimony that describes the information contained in this record, in any civil, criminal, administrative, or legislative proceedings by any Federal, State, or local authority, against the patient, unless authorized by the consent of the patient, except as provided at 42 CFR 2.12(c)(5) or as authorized by a court in accordance with 42 CFR 2.64 or 2.65. In addition, the Federal rules prohibit you from making any other use or disclosure of this record unless at least one of the following applies:",
  "(i) Further use or disclosure is expressly permitted by the written consent of the individual whose information is being disclosed in this record or as otherwise permitted by 42 CFR part 2.",
  "(ii) You are a covered entity or business associate and have received the record for treatment, payment, or health care operations, or",
  "(iii) You have received the record from a covered entity or business associate as permitted by 45 CFR part 164, subparts A and E.",
  "A general authorization for the release of medical or other information is NOT sufficient to meet the required elements of written consent to further use or redisclose the record (see 42 CFR 2.31).",
].join("\n");

/**
 * The export's fixed scope statement, the same in every export, so it reveals
 * nothing about whether another house holds records on a resident.
 */
export const SCOPE_NOTE = "Only records made by this house are included";

export interface Disclosure {
  recipient: string;
  purpose: string;
}

/** Label/value pairs printed at the top of the CSV and the PDF. */
export const disclosureHeader = (d: Disclosure): Array<[string, string]> => [
  ["Recipient", d.recipient],
  ["Purpose", d.purpose],
  ["Notice", PART2_REDISCLOSURE_NOTICE],
];
