# Money in integer Rial, quantities in thousandths, shown as Toman

Every amount is an integer number of Rial and every quantity an integer number of thousandths of its unit, in the database, the API and the code; floating point never touches money. Iranians think and type in Toman, so the interface divides by ten only when showing, and multiplies when reading input.

## Considered Options

- **Toman as the stored unit**: matches what people type, but VAT and line shares produce Rial fractions that would need decimals.
- **Decimal types end to end**: exact, but every calculation becomes a library call and JSON carries strings.

## Consequences

Weighed goods (350 g = 350) and whole units (2 pieces = 2000) share one representation; whole-unit products reject fractions. Some documents show a Rial remainder as a Toman fraction (for example «۱۹,۸۱۸٫۲»); summaries round to whole Toman.
