import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { DecisionPanel } from "../../../../../../libs/ui/decision.tsx";

/**
 * Only what a reader would guess wrong if it were not said. What they would
 * guess right (private windows are not recorded, page contents are not) is
 * left to the line above the panel: said once, where skimming is fine, so it
 * does not teach the eye that this panel holds nothing new.
 */
const FACTS = ["searchWords", "keeping", "removable", "visible"] as const;

/**
 * The choice to record, in the panel that is read before it is made. The
 * same panel on the journal page (when it opens with the journal off) and on
 * the settings home (until the choice is made once).
 */
export function JournalDecision(
  { id, enabled, running, retentionDays, onChange, children }: {
    id: string;
    enabled: boolean | null;
    running: boolean;
    retentionDays: number;
    onChange: (value: boolean) => void;
    children?: ReactNode;
  },
) {
  const { t } = useTranslation();
  return (
    <DecisionPanel
      id={id}
      facts={FACTS.map((fact) =>
        t(`journal.careful.${fact}`, { count: retentionDays })
      )}
      label={t("journal.enabled")}
      badge={t("journal.beta")}
      hint={journalHint(t, enabled ?? false, running)}
      checked={enabled ?? false}
      disabled={enabled === null}
      onChange={onChange}
    >
      {children}
    </DecisionPanel>
  );
}

/**
 * When the switch takes effect, where a reader would guess wrong: turning it
 * on starts recording only at the next start (windows hook their tabs when
 * they open). Turning it off stops at once, as one would guess: no line.
 */
export function journalHint(
  t: (key: string) => string,
  enabled: boolean,
  running: boolean,
): string | undefined {
  if (enabled && !running) return t("journal.restartToStart");
  if (!enabled) return t("journal.startsNext");
  return undefined;
}
