import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Rules excluded from the blocking set, each with a written reason.
 * Intentionally empty: every audited surface currently passes WCAG 2.1 A/AA
 * for critical and serious issues. Add an entry here only with a documented
 * reason and a linked follow-up.
 *
 * The PixiJS canvas renders text outside the DOM; axe cannot inspect those
 * pixels. Keyboard navigation and the textual reading path are covered by the
 * other checks in this suite.
 */
export const A11Y_EXCLUSIONS: Readonly<Record<string, string>> = {};

export interface AuditOptions {
  /** Restrict the scan to a subtree (dialog, legend…). */
  readonly include?: string;
  /** Ignore a decorative or third-party subtree. */
  readonly exclude?: readonly string[];
}

/**
 * Runs axe with the WCAG 2.1 A/AA rule set and fails on critical or serious
 * violations that are not explicitly documented above.
 */
export async function expectNoSeriousViolations(
  page: Page,
  label: string,
  options: AuditOptions = {},
): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags([
    "wcag2a",
    "wcag2aa",
    "wcag21a",
    "wcag21aa",
  ]);
  if (options.include) builder = builder.include(options.include);
  for (const selector of options.exclude ?? []) builder = builder.exclude(selector);

  const results = await builder.analyze();
  const blocking = results.violations.filter(
    (violation) => violation.impact === "critical" || violation.impact === "serious",
  );

  if (blocking.length > 0) {
    await test.info().attach(`axe-${label}.json`, {
      body: JSON.stringify(
        blocking.map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          help: violation.help,
          helpUrl: violation.helpUrl,
          nodes: violation.nodes.map((node) => ({
            target: node.target,
            failureSummary: node.failureSummary,
          })),
        })),
        null,
        2,
      ),
      contentType: "application/json",
    });
  }

  const exclusions = process.env.CODEMAP_A11Y_STRICT === "1" ? {} : A11Y_EXCLUSIONS;
  const excluded = blocking.filter((violation) => violation.id in exclusions);
  for (const violation of excluded) {
    test.info().annotations.push({
      type: "axe-exclusion",
      description:
        `${violation.id} (${violation.impact}, ${violation.nodes.length} nœud(s)) : ` +
        (exclusions[violation.id] ?? ""),
    });
  }

  const unexpected = blocking.filter((violation) => !(violation.id in exclusions));
  const summary = unexpected
    .map(
      (violation) =>
        `[${violation.impact}] ${violation.id}: ${violation.help}\n` +
        violation.nodes.map((node) => "  - " + node.target.join(" ")).join("\n"),
    )
    .join("\n\n");

  expect(unexpected, summary || `Violations axe inattendues pour ${label}`).toEqual([]);
}
