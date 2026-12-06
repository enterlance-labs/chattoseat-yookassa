import { IconFidgetSpinnerFilled as LoaderCircle } from "@tabler/icons-react";
import { cn } from "cn";

export function Spinner({
  className,
  ...props
}: React.ComponentProps<typeof LoaderCircle>) {
  return (
    <LoaderCircle
      data-slot="spinner"
      className={cn(
        "size-4 animate-spin motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}
