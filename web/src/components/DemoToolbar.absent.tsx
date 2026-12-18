/**
 * What the demo toolbar becomes in a deployed build (B7.4).
 *
 * `app/layout.tsx` renders `<DemoToolbar />` unconditionally and the component returned null
 * when the flag was off. That hid it; it did not remove it, and the account switcher, the
 * "make every request fail" switch and the reset button were all still in the shipped
 * JavaScript. `next.config.ts` aliases the module itself when `NEXT_PUBLIC_DEMO_TOOLS=false`,
 * so the layout keeps its one line and the toolbar simply is not in the build.
 */
export function DemoToolbar() {
  return null;
}
