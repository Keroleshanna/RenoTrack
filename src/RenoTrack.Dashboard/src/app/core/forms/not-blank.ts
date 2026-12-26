/** The server trims before it checks, so a field holding only spaces is an empty one. */
export function notBlank(control: { value: string }): { required: true } | null {
  return control.value.trim() ? null : { required: true };
}
