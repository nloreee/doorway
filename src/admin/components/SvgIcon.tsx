import { ICONS, isValidIcon } from "../../shared/icons";

interface SvgIconProps {
  id: string;
  size?: number;
  className?: string;
}

export function SvgIcon({ id, size = 18, className }: SvgIconProps) {
  const icon = isValidIcon(id) ? ICONS[id] : ICONS.server;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      dangerouslySetInnerHTML={{ __html: icon.body }}
    />
  );
}
