import * as React from "react"

import { cn } from "@/lib/utils"

const SENSITIVE_PLACEHOLDER_RE =
  /•|password|contraseña|mot de passe|senha|كلمة المرور|密码|digit pin|\botp\b|verification code|security pin/i;

const NON_TEXT_INPUT_TYPES = new Set([
  "file",
  "checkbox",
  "radio",
  "range",
  "date",
  "time",
  "datetime-local",
  "month",
  "week",
  "color",
  "hidden",
  "submit",
  "button",
  "reset",
  "image",
]);

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  (
    {
      className,
      type,
      autoCorrect,
      autoComplete,
      autoCapitalize,
      spellCheck,
      placeholder,
      inputMode,
      maxLength,
      ...props
    },
    ref
  ) => {
    const isPinOrOtp =
      (typeof autoComplete === "string" && /one-time-code/i.test(autoComplete)) ||
      (inputMode === "numeric" && typeof maxLength === "number" && maxLength <= 8) ||
      (typeof placeholder === "string" && /digit pin|\botp\b|verification code|security pin/i.test(placeholder));

    const isPasswordLike =
      type === "password" ||
      (typeof autoComplete === "string" && /(password|^off$)/i.test(autoComplete)) ||
      (typeof placeholder === "string" && SENSITIVE_PLACEHOLDER_RE.test(placeholder));

    const isSensitive = isPinOrOtp || isPasswordLike;
    const isNonText = typeof type === "string" && NON_TEXT_INPUT_TYPES.has(type);
    const isIdentifierLike = type === "email" || type === "url";

    const resolvedAutoCorrect = isSensitive
      ? "off"
      : isNonText
        ? autoCorrect
        : autoCorrect ?? (isIdentifierLike ? "off" : "on");

    const resolvedAutoComplete = isSensitive
      ? autoComplete ?? (isPinOrOtp ? "one-time-code" : "off")
      : isNonText
        ? autoComplete
        : autoComplete ?? "on";

    const resolvedAutoCapitalize = isSensitive
      ? "none"
      : isNonText
        ? autoCapitalize
        : autoCapitalize ?? (isIdentifierLike ? "none" : "sentences");

    const resolvedSpellCheck = isSensitive
      ? false
      : isNonText
        ? spellCheck
        : spellCheck ?? (isIdentifierLike ? false : true);

    return (
      <input
        type={type}
        autoCorrect={resolvedAutoCorrect}
        autoComplete={resolvedAutoComplete}
        autoCapitalize={resolvedAutoCapitalize}
        spellCheck={resolvedSpellCheck}
        placeholder={placeholder}
        inputMode={inputMode}
        maxLength={maxLength}
        className={cn(
          "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
