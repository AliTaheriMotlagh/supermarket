# Design system

Right-to-left, Persian-first components for every screen of the app. Import from `#ui/index.ts`; the app's stylesheet imports `theme.css` once.

## Tokens

Colours are CSS variables mapped to Tailwind names in `theme.css`, with a light theme, a dark theme (`prefers-color-scheme` or `data-theme="dark"` on `<html>`), and print overrides. Use the names, never raw colours:

- Surfaces: `bg-page`, `bg-surface`, `bg-surface-2/3`; lines `border-line`, `border-line-strong`.
- Text: `text-ink`, `text-ink-2`, `text-ink-3`.
- Brand: `bg-primary` with `text-primary-ink`; `bg-primary-soft` with `text-primary-soft-ink`.
- Status (reserved for state, always with a label or icon): `good`, `warn`, `bad`, `info`, each with `-soft` and `-ink`.
- Charts: `--series-1..3`, `--grid`, `--axis`; validated for colour-blind separation in both themes.

The font is Vazirmatn; numbers in columns use the `num` class (tabular figures).

## Components

| Group   | Components                                                                                                                                                               |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Core    | `Button`, `IconButton`, `Card`, `PageHeader`, `Badge`, `Kbd`, `EmptyState`, `Field`, `TextInput`, `TextArea`, `Select`, `Checkbox`, `Tabs`, `DescriptionList`, `Spinner` |
| Iranian | `Amount` (Rial shown as Toman), `Qty`, `JDate`, `JDateTime`, `MoneyInput`, `QtyInput`, `PercentInput`, `DateInput` (Jalali, with calendar), `DateRange`, `fa`            |
| Data    | `DataTable` (sticky header, footer row, keyboard-openable rows), `Pagination`, `SearchBox`, `Picker` (async combobox)                                                    |
| Overlay | `Dialog` (native modal, named by its title, starts in its first field or the one marked `data-autofocus`), `FeedbackProvider` / `useFeedback` (toasts and confirmations) |
| Charts  | `StatTile`, `ChartCard` (with its table view), `AreaChart`, `ColumnChart`, `BarList`, `Sparkline`                                                                        |
| Print   | `Barcode`                                                                                                                                                                |

## Rules

- Amounts reach components as integer Rial and quantities as thousandths; components convert for display and input.
- Inputs report exactly the value they display.
- Every chart sits in a `ChartCard` with a table view; time runs right to left; one hero figure per view.
- Phones: `DataTable` rows become label/value cards below 640px (`.table-stack` in theme.css); give a column `mobile: 'hide'` to leave it out there, and use string headers so the card can name the value.
- Touch screens (`pointer: coarse`) get 44px buttons and fields with 16px text (no zoom on focus); add `pointer-coarse:` sizes to any new hit target smaller than that.
