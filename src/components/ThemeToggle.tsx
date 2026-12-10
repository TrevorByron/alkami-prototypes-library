import { Moon, Sun } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useTheme } from "@/lib/theme";

// A header button that switches between light and dark mode.
export function ThemeToggle() {
  const [theme, toggle] = useTheme();
  const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return <Button variant="ghost" size="icon" aria-label={label} title={label} onClick={toggle}>{theme === "dark" ? <Sun /> : <Moon />}</Button>;
}
