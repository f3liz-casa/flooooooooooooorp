export type { DecisionPanelProps } from "./types.ts";
import type { DecisionPanelProps } from "./types.ts";
import { Switch } from "./switch.tsx";
import styles from "./decision.module.css";

/**
 * A choice that is read before it is made. Used where turning something on
 * has consequences a reader would not guess (what is kept, who can see it),
 * and only there: framing everything would teach the eye to skip frames.
 */
export function DecisionPanel(
  { id, facts, label, badge, hint, checked, disabled, onChange, children }:
    DecisionPanelProps,
) {
  return (
    <div className={styles.panel}>
      <ul id={`${id}-facts`} className={styles.facts}>
        {facts.map((fact) => <li key={fact}>{fact}</li>)}
      </ul>
      <div className={styles.decision}>
        <div>
          <p className={styles.label}>
            <span id={`${id}-label`}>{label}</span>
            {badge && <span className={styles.badge}>{badge}</span>}
          </p>
          {hint && <p className={styles.hint}>{hint}</p>}
        </div>
        <Switch
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-facts`}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.currentTarget.checked)}
        />
      </div>
      {children && <div className={styles.after}>{children}</div>}
    </div>
  );
}
