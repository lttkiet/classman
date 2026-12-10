"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

const inputClasses =
  "flex h-10 w-full rounded-medium border border-input bg-background px-3 py-2 text-sm text-foreground ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { icon?: React.ReactNode }
>(({ className, type, icon, ...props }, ref) => {
  const input = (
    <input
      type={type}
      className={cn(inputClasses, icon && "pl-9", className)}
      ref={ref}
      {...props}
    />
  );

  if (!icon) return input;

  return (
    <div className="relative flex w-full items-center">
      <span className="pointer-events-none absolute left-3 flex items-center text-muted-foreground">
        {icon}
      </span>
      {input}
    </div>
  );
});
Input.displayName = "Input";

export { Input };
