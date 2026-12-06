/**
 * YAML read the way OpenAPI tooling reads it: a document that fails only because text was
 * mis-encoded somewhere is read again with each non-printable character as U+FFFD.
 */
import { parse as parseYaml } from 'seniority/yaml';

/** C0 and C1 controls YAML calls non-printable (tab, line feed, carriage return and NEL are printable). */
const NON_PRINTABLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u0084\u0086-\u009F]/gu;

/**
 * YAML, and if it fails only because text was mis-encoded somewhere (docusign's and sendgrid's
 * descriptions, 2026-11-18 corpus), again with each non-printable character read as U+FFFD: the
 * structure is untouched, and a strict parse of the same file would refuse the whole document.
 */
export const parseYamlLeniently = (text: string): unknown => {
  try {
    return parseYaml(text);
  } catch {
    // ponytail: replaced silently; surface a finding once readDocument has a findings channel. Text with
    // nothing to replace fails again with the same error, which is the refusal.
    return parseYaml(text.replaceAll(NON_PRINTABLE, '�'));
  }
};
