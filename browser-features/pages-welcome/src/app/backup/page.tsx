import Navigation from "../../components/Navigation.tsx";
import { BackupDisclosure } from "../../components/BackupDisclosure.tsx";
import { JournalDisclosure } from "../../components/JournalDisclosure.tsx";

/**
 * What Floorp keeps so that things can come back: the automatic backup
 * (on by default) and the browser journal (off until turned on). A step
 * of its own, before the last one, so these are decided on their own and
 * not passed on the way to "Start using Floorp". No heading of its own: the
 * step's title names both, and each section names itself.
 */
export default function BackupPage() {
  return (
    <div>
      <BackupDisclosure />
      <JournalDisclosure />
      <Navigation />
    </div>
  );
}
