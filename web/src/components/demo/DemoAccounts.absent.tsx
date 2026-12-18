/**
 * What `DemoAccounts` becomes in a deployed build (B7.4).
 *
 * Renders nothing, and contains none of the real component's markup — which is the whole point.
 * The flag already stopped it appearing; this is what stops it being in the file at all.
 *
 * It takes no props, which is safe: JSX passes them regardless and nothing here reads them.
 * The call site keeps the `DEMO_TOOLS_ENABLED` guard it already had, so in this build the
 * component is not rendered at all — this file is what makes that true of the bundle too.
 */
export function DemoAccounts() {
  return null;
}
