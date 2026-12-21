export function fullName(person: { firstName: string; lastName: string }): string {
  return `${person.firstName} ${person.lastName}`.trim();
}

/** Reference printed on quotes: 42 → P-0042. */
export function planRef(number: number): string {
  return `P-${String(number).padStart(4, "0")}`;
}
