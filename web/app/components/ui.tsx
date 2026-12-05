import type { ComponentProps, ReactNode } from "react";
import { Link, type LinkProps } from "react-router";
import { Button } from "./ui/button";
import { Alert, AlertDescription } from "./ui/alert";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from "./ui/empty";
export { Button } from "./ui/button";
export function ButtonLink({
  to,
  children,
  className,
  variant,
  size,
  ...props
}: LinkProps & Pick<ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <Button
      render={<Link to={to} {...props} />}
      nativeButton={false}
      role="link"
      variant={variant}
      size={size}
      className={className}
    >
      {children}
    </Button>
  );
}
export function EmptyState({
  title,
  children,
  error = false,
}: {
  title: string;
  children?: ReactNode;
  error?: boolean;
}) {
  return (
    <Empty className="max-w-2xl items-start border-0 px-0 py-12 text-left text-pretty md:py-16">
      <EmptyHeader className="max-w-none items-start">
        <EmptyTitle role="heading" aria-level={2}>
          {title}
        </EmptyTitle>
      </EmptyHeader>
      {error ? (
        <EmptyContent className="items-start">
          <Alert variant="destructive">
            <AlertDescription>{children}</AlertDescription>
          </Alert>
        </EmptyContent>
      ) : (
        <EmptyDescription className="flex flex-col items-start gap-3">
          {children}
        </EmptyDescription>
      )}
    </Empty>
  );
}
export function PageHeading({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="pt-12 pb-10 md:pt-20 md:pb-16 max-w-3xl">
      <h1 className="font-display text-3xl md:text-5xl leading-tight">
        {title}
      </h1>
      {children && (
        <div className="mt-6 text-muted-foreground text-lg leading-relaxed">
          {children}
        </div>
      )}
    </div>
  );
}
export function ErrorMessage({ message }: { message: string | null }) {
  return message ? (
    <Alert variant="destructive">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  ) : null;
}
