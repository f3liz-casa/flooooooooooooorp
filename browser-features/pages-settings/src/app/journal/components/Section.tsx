import type { ReactNode } from "react";
import sections from "@/components/common/settings-sections.module.css";
import styles from "../journal.module.css";

/**
 * A section the way the other settings pages make one: a rule above, the
 * heading and a one-line lead on the left, the content on the right (one
 * column when narrow). The heading alone should say what is here, so a
 * reader running down the headings knows where to stop.
 */
export function Section(
  { id, title, lead, children }: {
    id: string;
    title: string;
    lead?: string;
    children: ReactNode;
  },
) {
  const headingId = `${id}-heading`;
  return (
    <section className={sections.section} aria-labelledby={headingId}>
      <div>
        <h2 id={headingId}>{title}</h2>
        {lead && <p className={sections.description}>{lead}</p>}
      </div>
      <div className={styles.sectionBody}>{children}</div>
    </section>
  );
}
