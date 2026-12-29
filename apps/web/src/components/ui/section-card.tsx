import * as React from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * A panel with a titled header (eyebrow + title, optional right action) and a
 * padded body. Thin wrapper over Card for the common dashboard layout.
 */
function SectionCard({
  eyebrow,
  title,
  action,
  bodyClassName,
  className,
  children,
  ...props
}: {
  eyebrow?: string;
  title?: React.ReactNode;
  action?: React.ReactNode;
  bodyClassName?: string;
} & React.ComponentProps<typeof Card>) {
  // The header wraps instead of squeezing: a long row of filters used to crush
  // the title onto two lines and run past the card's right edge.
  return (
    <Card className={cn("flex min-w-0 flex-col", className)} {...props}>
      {(title || action) && (
        <div data-slot="card-head" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="min-w-0 max-w-full shrink-0">
            {eyebrow && (
              <p className="whitespace-nowrap text-[0.6875rem] font-medium uppercase tracking-[0.06em] text-content-muted">
                {eyebrow}
              </p>
            )}
            {title && (
              <h3 className="mt-0.5 text-[0.9375rem] font-semibold tracking-[-0.01em] text-content">
                {title}
              </h3>
            )}
          </div>
          {action && <div className="flex min-w-0 max-w-full flex-1 justify-end">{action}</div>}
        </div>
      )}
      <div data-slot="card-body" className={cn("flex-1 px-5 py-5 sm:px-6", bodyClassName)}>{children}</div>
    </Card>
  );
}

export { SectionCard };
