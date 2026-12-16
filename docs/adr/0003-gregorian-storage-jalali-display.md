# Dates stored as Gregorian, shown and typed as Jalali, business day in Tehran time

Dates are stored as ISO Gregorian dates and instants as UTC timestamps, so the database sorts, indexes and compares them natively; the interface converts to and from the Jalali calendar at the edges. "Today", a receipt's date and fiscal years are reckoned in Asia/Tehran, whatever the machine's clock zone.

## Considered Options

- **Jalali strings in the database**: readable in raw SQL, but date arithmetic, ranges and PostgreSQL date functions stop working.
