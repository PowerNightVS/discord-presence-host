import * as React from "react";
import { cn } from "@/lib/utils";

type Variant = "default" | "secondary" | "ghost" | "destructive" | "outline";
type Size = "sm" | "md" | "xs";

const variants: Record<Variant, string> = {
  default: "bg-accent text-white hover:bg-accent-hover",
  secondary: "bg-panel-2 text-foreground hover:bg-[#20242c] border border-border",
  outline: "border border-border text-foreground hover:bg-panel-2",
  ghost: "text-muted hover:text-foreground hover:bg-panel-2",
  destructive: "bg-red-600/90 text-white hover:bg-red-600",
};
const sizes: Record<Size, string> = { xs: "h-6 px-2 text-xs", sm: "h-7 px-2.5 text-xs", md: "h-8 px-3 text-sm" };

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = "default", size = "md", type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  );
});
