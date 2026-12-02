import React from "react";
import {
  Apple,
  BookOpen,
  Briefcase,
  Code,
  Coffee,
  Compass,
  Folder,
  Gamepad2,
  Gift,
  Image,
  type LucideIcon,
  MapPin,
  MessageCircle,
  Newspaper,
  Palette,
  PawPrint,
  ShoppingCart,
  StickyNote,
  UtensilsCrossed,
  Zap,
} from "lucide-react";
import { hostOf, hueOf } from "../format.ts";
import styles from "../journal.module.css";

const WORKSPACE_ICONS: Record<string, LucideIcon> = {
  article: Newspaper,
  book: BookOpen,
  briefcase: Briefcase,
  cart: ShoppingCart,
  chat: MessageCircle,
  chill: Coffee,
  code: Code,
  compass: Compass,
  food: UtensilsCrossed,
  fruit: Apple,
  game: Gamepad2,
  gift: Gift,
  lightning: Zap,
  notes: StickyNote,
  paint: Palette,
  pet: PawPrint,
  photo: Image,
  pin: MapPin,
};

/** The site's icon from the browser's cache, or its first letter. */
export function Favicon({ url, size = 20 }: { url: string; size?: number }) {
  const [failed, setFailed] = React.useState(false);
  const host = hostOf(url);
  if (failed) {
    return (
      <span
        className={styles.letterMark}
        style={{
          width: size,
          height: size,
          fontSize: size * 0.5,
          "--hue": hueOf(host),
        } as React.CSSProperties}
        aria-hidden="true"
      >
        {(host[0] ?? "?").toUpperCase()}
      </span>
    );
  }
  return (
    <img
      className={styles.favicon}
      src={`page-icon:${url}`}
      width={size}
      height={size}
      alt=""
      onError={() => setFailed(true)}
    />
  );
}

/** Up to four site icons, overlapping: what a group of pages is made of. */
export function FaviconStack({ urls }: { urls: string[] }) {
  const hosts = new Map<string, string>();
  for (const u of urls) if (!hosts.has(hostOf(u))) hosts.set(hostOf(u), u);
  return (
    <span className={styles.faviconStack} aria-hidden="true">
      {[...hosts.values()].slice(0, 4).map((u) => (
        <span key={u} className={styles.faviconStackItem}>
          <Favicon url={u} size={18} />
        </span>
      ))}
    </span>
  );
}

export function WorkspaceChip(
  { name, icon, note, count }: {
    name: string;
    icon?: string;
    note?: string;
    count?: string;
  },
) {
  const Icon = (icon && WORKSPACE_ICONS[icon]) || Folder;
  return (
    <span
      className={styles.wsChip}
      style={{ "--hue": hueOf(name) } as React.CSSProperties}
    >
      <Icon size={14} aria-hidden="true" />
      <span className={styles.wsChipName}>{name}</span>
      {count && <span className={styles.wsChipCount}>{count}</span>}
      {note && <span className={styles.wsChipNote}>{note}</span>}
    </span>
  );
}

/** Placeholder rows while a list loads (shown only after 200 ms). */
export function Skeleton({ rows = 2 }: { rows?: number }) {
  const [shown, setShown] = React.useState(false);
  React.useEffect(() => {
    const t = setTimeout(() => setShown(true), 200);
    return () => clearTimeout(t);
  }, []);
  if (!shown) return null;
  return (
    <div className={styles.skeleton} aria-hidden="true">
      {Array.from(
        { length: rows },
        (_, i) => <div key={i} className={styles.skeletonCard} />,
      )}
    </div>
  );
}

/**
 * A soft, pressable button, the kind cozy games use: a thick bottom edge
 * that sinks when pressed. Native <button>, so keyboard and screen readers
 * get the usual behaviour.
 */
export function CozyButton(
  { tone = "plain", size = "md", className = "", ...props }:
    & React.ButtonHTMLAttributes<HTMLButtonElement>
    & { tone?: "rescue" | "recall" | "moment" | "plain"; size?: "md" | "lg" },
) {
  return (
    <button
      type="button"
      className={`${styles.cozy} ${className}`}
      data-tone={tone}
      data-size={size}
      {...props}
    />
  );
}
