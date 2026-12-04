# REVIEW-R5: commits 3df4b1c (CTA stake) and 315b918 (a11y / useFocusTrap)

Read-only review (nothing was built or run, so the fixes are unverified by tests). Items marked FIXED are in the commit that follows this report.

## Defects

1. **FIXED. `src/components/use-focus-trap.ts:5`: `summary` is not in `FOCUSABLE`.**
   - In the mobile nav drawer the "More (n)" `<summary>` is the last tab stop when the section is collapsed.
   - The trap treats the last link as `last` and wraps from it to the first element, so keyboard users can never reach "More".
   - Scenario: open the drawer, then Tab to the end. Focus goes to the first element and the collapsed items stay unreachable.
   - The "40 Tabs stay inside" e2e test can't catch this, because it only checks that focus stays inside the dialog.
   - Fix: add `summary` to the selector.

2. **FIXED. `use-focus-trap.ts:23`: the trap ignores nested modals.**
   - On the phone order screen, the menu overlay hosts `MenuBrowser`, whose `pick()` opens `ItemDialog` (a Radix dialog portalled outside the overlay).
   - Pressing Escape in that dialog also fires the trap's document listener and closes the whole menu overlay, with the cart half-built.
   - Pressing Tab in that dialog makes the trap see focus outside `root` and yank focus back to the overlay's first control. Radix's own FocusScope then fights it.
   - Fix: return early when `e.target` is inside a `[role=dialog|alertdialog]` that isn't `root`.

3. **FIXED. `src/components/order/order-composer.tsx:44`: the trap's `active` flag ignores whether the overlay is rendered.**
   - The overlay renders only when `menuOpen && open`. If `menuOpen` is true while the order isn't `open`, the effect runs with `ref.current === null` and never re-runs.
   - When the order later becomes open, there is no initial focus, no Tab wrap and no focus restore.
   - Fix: `active = phone && menuOpen && order.status === "open"`. `open` is declared later in the component, so the inline expression is used to avoid a temporal-dead-zone error.

4. **FIXED. `src/lib/quick-actions.ts`: `"All N tables busy"` is wrong.**
   - `free` counts only `status === "free"`.
   - Tables that are `cleaning` or `reserved` are not free but also have no order. A floor with 0 free, 3 cleaning and 2 reserved tables shows "All 5 tables busy", which is false.
   - The message now reads "No free tables (N total)". The unit test and the e2e regex are updated to match.

5. **Not fixed. `StakeLink` (`dashboard-kit.tsx`) fails WCAG 1.4.13 (content on hover or focus).**
   - The tooltip is `pointer-events-none`, so it isn't hoverable.
   - It also can't be dismissed with Escape while the link has focus.
   - Suggested fix: drop `pointer-events-none`, and add a small keydown handler on the wrapper that hides the tooltip on Escape.
   - Touch users never see the stake, because hover doesn't exist there. This looks intentional, so I'd treat it as supplementary.

6. **Not fixed. Weak assertion in `tests/e2e/cta-stake.spec.ts:21`.**
   - `free <= total - busy` always holds, and the "busy" branch checks only the total.
   - A stake that wrongly said "0 free" or "1 of N" would pass.
   - Suggested fix: derive `free` independently from the floor page (count of tables with status Free), or assert equality when no table is cleaning or reserved.
   - The `getByText(/^\d+ \/ \d+$/).first()` locator is also loose and could match an unrelated element.

7. **Not fixed, minor. `use-focus-trap.ts`: the visibility filter uses `offsetParent`.**
   - `offsetParent` is `null` for `position: fixed` elements, so a fixed control inside a trapped overlay would be skipped as the first or last stop.
   - Nothing in the two current overlays is fixed, so this is latent.

## Checked and fine
- **Role leakage:** the stake needs `pos.use` (owner, manager, cashier) or `orders.take`. The dashboard needs `dashboard.view`, which is TILL. `floor.view` is FRONT, a superset of TILL. Every role that sees the dashboard can already see floor data, so nothing leaks. The count uses the same operating outlet as the floor.
- **Duplicate ids:** `StakeLink` renders once per page (`ActionBar` has a single `primary` slot), so `${id}-stake` is unique.
- **`aria-describedby`:** it points at an element that is always rendered, hidden only through `visibility`. Browsers still use it for the accessible description.
- **Hydration:** `StakeLink` is a server component with no client state, so there's no mismatch risk.
- **Effect cleanup in `useFocusTrap`:** the keydown listener is removed and focus is restored on cleanup. A double Escape handler in `nav.tsx` is harmless.
- **`axe` spec (`a11y-pages.spec.ts`):** it collects failures into an array and asserts that array is empty, including the "no detail link found" case, so it can fail.
